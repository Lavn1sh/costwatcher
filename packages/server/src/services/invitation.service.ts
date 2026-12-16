import { db } from '../db/client';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import * as nodemailer from 'nodemailer';
import { AuthService, AuthSession, AuthUser } from './auth.service';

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

    const inviteToken = result.rows[0].token;

    // Dispatch invitation email automatically when SMTP is configured
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
        const inviteUrl = `${baseUrl}/?invite=${inviteToken}`;
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({
          from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
          to: email,
          subject: '[CostWatcher] You have been invited to join an organization',
          text: `You have been invited to join CostWatcher as ${role}.\n\nAccept your invitation (valid for 7 days):\n${inviteUrl}`,
        });
      } catch (err) {
        console.error('[InvitationService] Failed to send invite email:', err);
      }
    }

    return inviteToken;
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

  static async acceptInvitation(token: string, name: string, password: string): Promise<AuthSession> {
    if (!password || password.length < 8) {
      throw new Error('Password must be at least 8 characters long');
    }
    const invite = await this.validateToken(token);
    const client = await db.getClient();

    try {
      await client.query('BEGIN');

      const passwordHash = await bcrypt.hash(password, 10);

      // Create user (marked verified since they redeemed an emailed invite token)
      const userRes = await client.query(
        `INSERT INTO users (org_id, email, password_hash, role, name, email_verified_at)
         VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
        [invite.org_id, invite.email.trim().toLowerCase(), passwordHash, invite.role, name.trim()]
      );
      
      const userId = userRes.rows[0].id;

      // Assign to team if specified
      if (invite.team_id) {
        await client.query(
          `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)`,
          [invite.team_id, userId, invite.role === 'team_lead' ? 'lead' : 'member']
        );
      }

      // Mark invite accepted
      await client.query(
        `UPDATE invitations SET status = 'accepted' WHERE token = $1`,
        [token]
      );

      await client.query('COMMIT');

      const authUser: AuthUser = {
        id: userId,
        orgId: invite.org_id,
        role: invite.role,
        name: name.trim(),
        email: invite.email.trim().toLowerCase(),
        teamId: invite.team_id || undefined,
        teamIds: invite.team_id ? [invite.team_id] : [],
      };

      const jwtToken = AuthService.signAccessToken(authUser);
      const refreshToken = await AuthService.createRefreshToken(userId);
      return { token: jwtToken, refreshToken, user: authUser };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
