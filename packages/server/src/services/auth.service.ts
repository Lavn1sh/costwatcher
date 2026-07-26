import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { db } from '../db/client';

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_costwatcher_key_do_not_use_in_prod';
const JWT_EXPIRES_IN = '7d';

export interface AuthUser {
  id: string;
  orgId: string;
  role: string;
  name: string;
  email: string;
  teamId?: string; // Only populated for team_lead and team_member
}

export class AuthService {
  static async login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const userRes = await db.query(
      `SELECT u.id, u.org_id, u.email, u.password_hash, u.role, u.name, tm.team_id 
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       WHERE u.email = $1`,
      [email]
    );

    if (userRes.rows.length === 0) {
      throw new Error('Invalid email or password');
    }

    const user = userRes.rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatch) {
      throw new Error('Invalid email or password');
    }

    const authUser: AuthUser = {
      id: user.id,
      orgId: user.org_id,
      role: user.role,
      name: user.name,
      email: user.email,
      teamId: user.team_id || undefined,
    };

    const token = jwt.sign(authUser, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

    return { token, user: authUser };
  }

  static async register(name: string, email: string, password: string, orgName: string): Promise<{ token: string; user: AuthUser }> {
    // Basic registration creates a new org and user as org_admin
    try {
      await db.query('BEGIN');

      const orgSlug = orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      
      const orgRes = await db.query(
        `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`,
        [orgName, orgSlug]
      );
      const orgId = orgRes.rows[0].id;

      const passwordHash = await bcrypt.hash(password, 10);

      const userRes = await db.query(
        `INSERT INTO users (org_id, email, password_hash, role, name)
         VALUES ($1, $2, $3, 'org_owner', $4) RETURNING id, role, name, email`,
        [orgId, email, passwordHash, name]
      );

      await db.query('COMMIT');

      const user = userRes.rows[0];
      const authUser: AuthUser = {
        id: user.id,
        orgId: orgId,
        role: user.role,
        name: user.name,
        email: user.email,
      };

      const token = jwt.sign(authUser, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

      return { token, user: authUser };
    } catch (error: any) {
      await db.query('ROLLBACK');
      if (error.code === '23505') { // unique constraint violation
        throw new Error('Email or Organization name already in use');
      }
      throw error;
    }
  }

  static verifyToken(token: string): AuthUser {
    return jwt.verify(token, JWT_SECRET) as AuthUser;
  }
}
