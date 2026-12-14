import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { db } from '../db/client';

const DEV_FALLBACK_JWT_SECRET = 'super_secret_costwatcher_key_do_not_use_in_prod';

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === DEV_FALLBACK_JWT_SECRET || secret === 'super_secret_jwt_key_change_in_production') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: JWT_SECRET must be set to a strong secret in production.');
    }
    return secret || DEV_FALLBACK_JWT_SECRET;
  }
  return secret;
}

const JWT_ACCESS_EXPIRY = (process.env.JWT_ACCESS_EXPIRY || '15m') as jwt.SignOptions['expiresIn'];
const REFRESH_TOKEN_TTL_DAYS = 7;

export interface AuthUser {
  id: string;
  orgId: string;
  role: string;
  name: string;
  email: string;
  teamId?: string;
  teamIds?: string[];
}

export interface AuthSession {
  token: string;
  refreshToken: string;
  user: AuthUser;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export class AuthService {
  static signAccessToken(user: AuthUser): string {
    return jwt.sign(user, getJwtSecret(), { expiresIn: JWT_ACCESS_EXPIRY });
  }

  static async createRefreshToken(userId: string): Promise<string> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt]
    );
    return rawToken;
  }

  static async getUserProfile(userId: string): Promise<AuthUser | null> {
    const userRes = await db.query(
      `SELECT u.id, u.org_id, u.email, u.role, u.name,
              COALESCE(array_agg(tm.team_id) FILTER (WHERE tm.team_id IS NOT NULL), '{}') as team_ids
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       WHERE u.id = $1
       GROUP BY u.id`,
      [userId]
    );

    if (userRes.rows.length === 0) return null;
    const row = userRes.rows[0];
    const teamIds: string[] = Array.isArray(row.team_ids) ? row.team_ids : [];

    return {
      id: row.id,
      orgId: row.org_id,
      role: row.role,
      name: row.name,
      email: row.email,
      teamId: teamIds[0] || undefined,
      teamIds,
    };
  }

  static async login(email: string, password: string): Promise<AuthSession> {
    const userRes = await db.query(
      `SELECT u.id, u.org_id, u.email, u.password_hash, u.role, u.name,
              COALESCE(array_agg(tm.team_id) FILTER (WHERE tm.team_id IS NOT NULL), '{}') as team_ids
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       WHERE u.email = $1
       GROUP BY u.id`,
      [email.trim().toLowerCase()]
    );

    if (userRes.rows.length === 0) {
      throw new Error('Invalid email or password');
    }

    const user = userRes.rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatch) {
      throw new Error('Invalid email or password');
    }

    const teamIds: string[] = Array.isArray(user.team_ids) ? user.team_ids : [];
    const authUser: AuthUser = {
      id: user.id,
      orgId: user.org_id,
      role: user.role,
      name: user.name,
      email: user.email,
      teamId: teamIds[0] || undefined,
      teamIds,
    };

    const token = this.signAccessToken(authUser);
    const refreshToken = await this.createRefreshToken(user.id);

    return { token, refreshToken, user: authUser };
  }

  static async register(name: string, email: string, password: string, orgName: string): Promise<AuthSession> {
    if (password.length < 8) {
      throw new Error('Password must be at least 8 characters long');
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const orgSlug = orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!orgSlug) {
        throw new Error('Organization name must contain alphanumeric characters');
      }

      const orgRes = await client.query(
        `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`,
        [orgName.trim(), orgSlug]
      );
      const orgId = orgRes.rows[0].id;

      const passwordHash = await bcrypt.hash(password, 10);

      const userRes = await client.query(
        `INSERT INTO users (org_id, email, password_hash, role, name)
         VALUES ($1, $2, $3, 'org_owner', $4) RETURNING id, role, name, email`,
        [orgId, email.trim().toLowerCase(), passwordHash, name.trim()]
      );
      const user = userRes.rows[0];

      // Auto-create a default "General" team so new orgs can immediately generate proxy API keys
      const teamRes = await client.query(
        `INSERT INTO teams (org_id, name, slug) VALUES ($1, 'General', 'general') RETURNING id`,
        [orgId]
      );
      const defaultTeamId = teamRes.rows[0].id;

      await client.query(
        `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'lead')`,
        [defaultTeamId, user.id]
      );

      // Issue initial refresh token inside the transaction
      const rawRefreshToken = crypto.randomBytes(32).toString('hex');
      const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
      await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
        [user.id, hashToken(rawRefreshToken), refreshExpiresAt]
      );

      await client.query('COMMIT');

      const authUser: AuthUser = {
        id: user.id,
        orgId: orgId,
        role: user.role,
        name: user.name,
        email: user.email,
        teamId: defaultTeamId,
        teamIds: [defaultTeamId],
      };

      const token = this.signAccessToken(authUser);
      return { token, refreshToken: rawRefreshToken, user: authUser };
    } catch (error: any) {
      await client.query('ROLLBACK');
      if (error.code === '23505') {
        throw new Error('Email or Organization name already in use');
      }
      throw error;
    } finally {
      client.release();
    }
  }

  static async refreshSession(rawRefreshToken: string): Promise<AuthSession> {
    const tokenHash = hashToken(rawRefreshToken);
    const client = await db.getClient();

    try {
      await client.query('BEGIN');

      const tokenRes = await client.query(
        `SELECT id, user_id, expires_at, revoked_at
         FROM refresh_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (tokenRes.rows.length === 0) {
        await client.query('ROLLBACK');
        throw new Error('Invalid refresh token');
      }

      const record = tokenRes.rows[0];

      // Reuse detection: if an already-revoked token is replayed, revoke all sessions for that user
      if (record.revoked_at) {
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [record.user_id]
        );
        await client.query('COMMIT');
        throw new Error('Refresh token reuse detected. Please log in again.');
      }

      if (new Date() > new Date(record.expires_at)) {
        await client.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1`, [record.id]);
        await client.query('COMMIT');
        throw new Error('Refresh token expired');
      }

      // Revoke old token and mint rotated replacement
      await client.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1`, [record.id]);

      const newRawRefreshToken = crypto.randomBytes(32).toString('hex');
      const newExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
      await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
        [record.user_id, hashToken(newRawRefreshToken), newExpiresAt]
      );

      await client.query('COMMIT');

      const authUser = await this.getUserProfile(record.user_id);
      if (!authUser) {
        throw new Error('User not found');
      }

      const accessToken = this.signAccessToken(authUser);
      return { token: accessToken, refreshToken: newRawRefreshToken, user: authUser };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  static async revokeRefreshToken(rawRefreshToken: string): Promise<void> {
    const tokenHash = hashToken(rawRefreshToken);
    await db.query(
      `UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash]
    );
  }

  static async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long');
    }

    const userRes = await db.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (userRes.rows.length === 0) {
      throw new Error('User not found');
    }

    const valid = await bcrypt.compare(currentPassword, userRes.rows[0].password_hash);
    if (!valid) {
      throw new Error('Current password is incorrect');
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, userId]);
    // Revoke all existing refresh sessions after a password change
    await db.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId]
    );
  }

  static verifyToken(token: string): AuthUser {
    return jwt.verify(token, getJwtSecret()) as AuthUser;
  }
}
