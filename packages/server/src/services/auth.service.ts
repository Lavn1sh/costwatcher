import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import * as nodemailer from 'nodemailer';
import { db } from '../db/client';
import {
  DeploymentMode,
  SignupMode,
  getDeploymentMode,
  getSignupMode,
  isEmailVerificationRequired,
  getTurnstileConfig,
  isSuperAdminEmail,
} from '../config/runtime';
import { OidcProviderInfo, getOidcPublicProviders } from './oidc.service';

export class SignupDisabledError extends Error {
  statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'SignupDisabledError';
  }
}

export interface PublicAuthConfig {
  deploymentMode: DeploymentMode;
  signupMode: SignupMode;
  signupAllowed: boolean;
  needsInitialSetup: boolean;
  ssoProviders: OidcProviderInfo[];
  emailVerificationRequired: boolean;
  turnstileSiteKey: string | null;
}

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
  emailVerified?: boolean;
  isSuperAdmin?: boolean;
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
  static async getPublicAuthConfig(): Promise<PublicAuthConfig> {
    const deploymentMode = getDeploymentMode();
    const signupMode = getSignupMode();

    const countRes = await db.query('SELECT COUNT(*)::int AS cnt FROM organizations');
    const orgCount = Number(countRes.rows[0]?.cnt || 0);
    const needsInitialSetup = orgCount === 0;
    const signupAllowed =
      signupMode === 'open' || (signupMode === 'first_org_only' && needsInitialSetup);

    const turnstile = getTurnstileConfig();

    return {
      deploymentMode,
      signupMode,
      signupAllowed,
      needsInitialSetup,
      ssoProviders: getOidcPublicProviders(),
      emailVerificationRequired: isEmailVerificationRequired(),
      turnstileSiteKey: turnstile.enabled ? turnstile.siteKey : null,
    };
  }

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
      `SELECT u.id, u.org_id, u.email, u.role, u.name, u.email_verified_at,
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
      emailVerified: Boolean(row.email_verified_at),
      isSuperAdmin: isSuperAdminEmail(row.email),
      teamId: teamIds[0] || undefined,
      teamIds,
    };
  }

  static async login(email: string, password: string): Promise<AuthSession> {
    const userRes = await db.query(
      `SELECT u.id, u.org_id, u.email, u.password_hash, u.role, u.name, u.email_verified_at,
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
      emailVerified: Boolean(user.email_verified_at),
      isSuperAdmin: isSuperAdminEmail(user.email),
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

    const signupMode = getSignupMode();
    if (signupMode === 'closed') {
      throw new SignupDisabledError('Public registration is disabled. Ask an administrator for an invite link.');
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      if (signupMode === 'first_org_only') {
        // Serialize first-org check so concurrent requests cannot race past the single-org lock
        await client.query('SELECT pg_advisory_xact_lock(7042071)');
        const countRes = await client.query('SELECT COUNT(*)::int AS cnt FROM organizations');
        if (Number(countRes.rows[0]?.cnt || 0) > 0) {
          throw new SignupDisabledError(
            'Initial organization setup is already complete. Ask an administrator for an invite link.'
          );
        }
      }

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

      const requireVerification = isEmailVerificationRequired();
      const userRes = await client.query(
        `INSERT INTO users (org_id, email, password_hash, role, name, email_verified_at)
         VALUES ($1, $2, $3, 'org_owner', $4, $5) RETURNING id, role, name, email, email_verified_at`,
        [orgId, email.trim().toLowerCase(), passwordHash, name.trim(), requireVerification ? null : new Date()]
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

      let verificationToken: string | null = null;
      if (requireVerification) {
        verificationToken = crypto.randomBytes(32).toString('hex');
        const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await client.query(
          `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
          [user.id, hashToken(verificationToken), verifyExpiresAt]
        );
      }

      await client.query('COMMIT');

      if (verificationToken) {
        this.deliverVerificationEmail(user.email, user.name, verificationToken).catch((err) =>
          console.error('[AuthService] Failed to send verification email:', err)
        );
      }

      const authUser: AuthUser = {
        id: user.id,
        orgId: orgId,
        role: user.role,
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.email_verified_at),
        isSuperAdmin: isSuperAdminEmail(user.email),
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

  static async requestPasswordReset(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const userRes = await db.query('SELECT id, name, email FROM users WHERE email = $1', [normalizedEmail]);
    if (userRes.rows.length === 0) {
      // Silently succeed to prevent account enumeration
      return;
    }

    const user = userRes.rows[0];
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt]
    );

    const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const resetLink = `${baseUrl}/?reset=${rawToken}`;

    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      await transporter.sendMail({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
        to: user.email,
        subject: '[CostWatcher] Password Reset Request',
        text: `Hi ${user.name},\n\nUse the link below to reset your CostWatcher password (valid for 1 hour):\n${resetLink}\n\nIf you did not request this, you can safely ignore this email.`,
      });
    } else if (process.env.NODE_ENV !== 'production') {
      console.log(`[AuthService] Password reset link for ${user.email}: ${resetLink}`);
    }
  }

  static async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long');
    }

    const tokenHash = hashToken(rawToken);
    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const res = await client.query(
        `SELECT id, user_id, expires_at, used_at
         FROM password_reset_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (res.rows.length === 0) {
        await client.query('ROLLBACK');
        throw new Error('Invalid or expired password reset token');
      }

      const record = res.rows[0];
      if (record.used_at || new Date() > new Date(record.expires_at)) {
        await client.query('ROLLBACK');
        throw new Error('Invalid or expired password reset token');
      }

      const nextHash = await bcrypt.hash(newPassword, 10);
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [nextHash, record.user_id]);
      await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [record.id]);
      await client.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
        [record.user_id]
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  private static async deliverVerificationEmail(email: string, name: string, rawToken: string): Promise<void> {
    const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const verifyLink = `${baseUrl}/?verify_email=${rawToken}`;

    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      await transporter.sendMail({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
        to: email,
        subject: '[CostWatcher] Verify your email address',
        text: `Hi ${name},\n\nClick the link below to verify your email address (valid for 24 hours):\n${verifyLink}\n\nIf you did not create a CostWatcher account, you can ignore this email.`,
      });
    } else if (process.env.NODE_ENV !== 'production') {
      console.log(`[AuthService] Email verification link for ${email}: ${verifyLink}`);
    }
  }

  static async resendVerificationEmail(userId: string): Promise<void> {
    const userRes = await db.query(
      'SELECT id, name, email, email_verified_at FROM users WHERE id = $1',
      [userId]
    );
    if (userRes.rows.length === 0) {
      throw new Error('User not found');
    }
    const user = userRes.rows[0];
    if (user.email_verified_at) {
      return; // Already verified
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.query(
      `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, hashToken(rawToken), expiresAt]
    );

    await this.deliverVerificationEmail(user.email, user.name, rawToken);
  }

  static async verifyEmail(rawToken: string): Promise<string> {
    const tokenHash = hashToken(rawToken);
    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `SELECT id, user_id, expires_at, used_at
         FROM email_verification_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash]
      );

      if (res.rows.length === 0) {
        await client.query('ROLLBACK');
        throw new Error('Invalid or expired verification token');
      }

      const record = res.rows[0];
      if (record.used_at || new Date() > new Date(record.expires_at)) {
        await client.query('ROLLBACK');
        throw new Error('Invalid or expired verification token');
      }

      await client.query(
        'UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1',
        [record.user_id]
      );
      await client.query('UPDATE email_verification_tokens SET used_at = now() WHERE id = $1', [record.id]);
      await client.query('COMMIT');
      return record.user_id;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  static verifyToken(token: string): AuthUser {
    return jwt.verify(token, getJwtSecret()) as AuthUser;
  }
}
