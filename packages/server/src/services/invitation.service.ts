import { db } from '../db/client';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { AuthUser } from './auth.service';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_costwatcher_key_do_not_use_in_prod';
const JWT_EXPIRES_IN = '7d';

export class InvitationService {
  static async createInvitation(
    orgId: string, 
    email: string, 
    role: string, 
    teamId?: string
  ) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // 7 days from now

    // Upsert invitation (if user was already invited, replace token)
    const result = await db.query(
      `INSERT INTO invitations (org_id, email, role, team_id, token, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)
       ON CONFLICT (org_id, email) DO UPDATE SET 
         token = EXCLUDED.token,
         role = EXCLUDED.role,
         team_id = EXCLUDED.team_id,
         status = 'pending',
         expires_at = EXCLUDED.expires_at,
         created_at = now()
       RETURNING token`,
      [orgId, email, role, teamId || null, token, expiresAt]
    );

    // In a real app, send an email here
    return result.rows[0].token;
  }

  static async validateToken(token: string) {
    const result = await db.query(
      `SELECT org_id, email, role, team_id, status, expires_at 
       FROM invitations 
       WHERE token = $1`,
      [token]
    );

    if (result.rows.length === 0) {
      throw new Error('Invalid invitation token');
    }

    const invite = result.rows[0];
    if (invite.status !== 'pending') {
      throw new Error('Invitation is no longer valid');
    }
    if (new Date() > new Date(invite.expires_at)) {
      throw new Error('Invitation has expired');
    }

    return invite;
  }

  static async acceptInvitation(token: string, name: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const invite = await this.validateToken(token);

    try {
      await db.query('BEGIN');

      const passwordHash = await bcrypt.hash(password, 10);

      // Create user
      const userRes = await db.query(
        `INSERT INTO users (org_id, email, password_hash, role, name)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [invite.org_id, invite.email, passwordHash, invite.role, name]
      );
      
      const userId = userRes.rows[0].id;

      // Assign to team if specified
      if (invite.team_id) {
        await db.query(
          `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)`,
          [invite.team_id, userId, invite.role === 'team_lead' ? 'lead' : 'member']
        );
      }

      // Mark invite accepted
      await db.query(
        `UPDATE invitations SET status = 'accepted' WHERE token = $1`,
        [token]
      );

      await db.query('COMMIT');

      const authUser: AuthUser = {
        id: userId,
        orgId: invite.org_id,
        role: invite.role,
        name: name,
        email: invite.email,
        teamId: invite.team_id || undefined,
      };

      const jwtToken = jwt.sign(authUser, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
      return { token: jwtToken, user: authUser };
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }
}
