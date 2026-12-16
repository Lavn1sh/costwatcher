import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { db } from '../db/client';
import { getDeploymentMode } from '../config/runtime';
import { AuthService, AuthSession, AuthUser } from './auth.service';

export interface OidcProviderInfo {
  id: 'oidc';
  name: string;
}

interface DiscoveryDoc {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}

interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  displayName: string;
  autoProvision: boolean;
}

let cachedDiscovery: { issuer: string; doc: DiscoveryDoc; expiresAt: number } | null = null;

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getOidcConfig(env: NodeJS.ProcessEnv = process.env): OidcConfig | null {
  const issuerUrl = env.OIDC_ISSUER_URL?.trim().replace(/\/+$/, '');
  const clientId = env.OIDC_CLIENT_ID?.trim();
  const clientSecret = env.OIDC_CLIENT_SECRET?.trim();
  if (!issuerUrl || !clientId || !clientSecret) {
    return null;
  }

  const baseFrontend = (env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const callbackUrl = env.OIDC_CALLBACK_URL?.trim() || `${baseFrontend}/api/v1/auth/oidc/callback`;
  const displayName = env.OIDC_DISPLAY_NAME?.trim() || 'SSO';
  const autoProvision = env.OIDC_AUTO_PROVISION?.trim().toLowerCase() === 'true';

  return {
    issuerUrl,
    clientId,
    clientSecret,
    callbackUrl,
    displayName,
    autoProvision,
  };
}

export function isOidcConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getOidcConfig(env) !== null;
}

export function getOidcPublicProviders(env: NodeJS.ProcessEnv = process.env): OidcProviderInfo[] {
  const cfg = getOidcConfig(env);
  return cfg ? [{ id: 'oidc', name: cfg.displayName }] : [];
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export class OidcService {
  static async discover(cfg: OidcConfig): Promise<DiscoveryDoc> {
    if (cachedDiscovery && cachedDiscovery.issuer === cfg.issuerUrl && Date.now() < cachedDiscovery.expiresAt) {
      return cachedDiscovery.doc;
    }

    const res = await fetch(`${cfg.issuerUrl}/.well-known/openid-configuration`);
    if (!res.ok) {
      throw new Error(`OIDC discovery failed with HTTP ${res.status}`);
    }
    const doc = (await res.json()) as DiscoveryDoc;
    if (!doc.authorization_endpoint || !doc.token_endpoint) {
      throw new Error('OIDC discovery document is missing required endpoints');
    }

    cachedDiscovery = { issuer: cfg.issuerUrl, doc, expiresAt: Date.now() + 10 * 60 * 1000 };
    return doc;
  }

  static async buildAuthorizationUrl(): Promise<{ url: string; state: string; codeVerifier: string }> {
    const cfg = getOidcConfig();
    if (!cfg) {
      throw new Error('OIDC SSO is not configured on this instance');
    }

    const doc = await this.discover(cfg);
    const state = base64Url(crypto.randomBytes(24));
    const { verifier, challenge } = generatePkcePair();

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cfg.clientId,
      redirect_uri: cfg.callbackUrl,
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    return {
      url: `${doc.authorization_endpoint}?${params.toString()}`,
      state,
      codeVerifier: verifier,
    };
  }

  static async exchangeCodeForIdentity(
    code: string,
    codeVerifier: string
  ): Promise<{ email: string; name: string }> {
    const cfg = getOidcConfig();
    if (!cfg) {
      throw new Error('OIDC SSO is not configured on this instance');
    }

    const doc = await this.discover(cfg);
    const tokenRes = await fetch(doc.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: cfg.callbackUrl,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code_verifier: codeVerifier,
      }).toString(),
    });

    if (!tokenRes.ok) {
      throw new Error(`OIDC token exchange failed (HTTP ${tokenRes.status})`);
    }
    const tokens = (await tokenRes.json()) as { access_token?: string; id_token?: string };

    if (doc.userinfo_endpoint && tokens.access_token) {
      const userRes = await fetch(doc.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!userRes.ok) {
        throw new Error(`OIDC userinfo request failed (HTTP ${userRes.status})`);
      }
      const profile = (await userRes.json()) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
        preferred_username?: string;
      };
      if (!profile.email) {
        throw new Error('OIDC provider did not return an email address');
      }
      if (profile.email_verified === false) {
        throw new Error('OIDC account email is not verified');
      }
      return {
        email: profile.email.trim().toLowerCase(),
        name: (profile.name || profile.preferred_username || profile.email.split('@')[0]).trim(),
      };
    }

    throw new Error('OIDC provider does not expose a userinfo endpoint');
  }

  static async findOrProvisionUser(email: string, name: string): Promise<AuthSession> {
    const normalizedEmail = email.trim().toLowerCase();
    const existingRes = await db.query(
      `SELECT u.id, u.org_id, u.email, u.role, u.name,
              COALESCE(array_agg(tm.team_id) FILTER (WHERE tm.team_id IS NOT NULL), '{}') as team_ids
       FROM users u
       LEFT JOIN team_members tm ON u.id = tm.user_id
       WHERE u.email = $1
       GROUP BY u.id`,
      [normalizedEmail]
    );

    if (existingRes.rows.length > 0) {
      const row = existingRes.rows[0];
      const teamIds: string[] = Array.isArray(row.team_ids) ? row.team_ids : [];
      const authUser: AuthUser = {
        id: row.id,
        orgId: row.org_id,
        role: row.role,
        name: row.name,
        email: row.email,
        teamId: teamIds[0] || undefined,
        teamIds,
      };
      const token = AuthService.signAccessToken(authUser);
      const refreshToken = await AuthService.createRefreshToken(row.id);
      return { token, refreshToken, user: authUser };
    }

    const cfg = getOidcConfig();
    if (!cfg?.autoProvision || getDeploymentMode() !== 'self_hosted') {
      throw new Error(`No CostWatcher account found for ${normalizedEmail}. Ask an administrator for an invite.`);
    }

    // Auto-provision into the single self-hosted organization when exactly one org exists
    const orgsRes = await db.query('SELECT id FROM organizations ORDER BY created_at ASC LIMIT 2');
    if (orgsRes.rows.length !== 1) {
      throw new Error(
        orgsRes.rows.length === 0
          ? 'Complete initial organization setup before signing in via SSO.'
          : 'Auto-provisioning via SSO requires a single-organization instance. Ask an admin for an invite.'
      );
    }

    const orgId = orgsRes.rows[0].id;
    const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);

    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      const userRes = await client.query(
        `INSERT INTO users (org_id, email, password_hash, role, name, email_verified_at)
         VALUES ($1, $2, $3, 'team_member', $4, now())
         RETURNING id, org_id, email, role, name`,
        [orgId, normalizedEmail, randomPasswordHash, name.trim() || normalizedEmail.split('@')[0]]
      );
      const created = userRes.rows[0];

      // Assign to default 'general' team if present
      const defaultTeamRes = await client.query(
        `SELECT id FROM teams WHERE org_id = $1 AND slug = 'general' LIMIT 1`,
        [orgId]
      );
      const teamIds: string[] = [];
      if (defaultTeamRes.rows.length > 0) {
        const teamId = defaultTeamRes.rows[0].id;
        await client.query(
          `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'member')`,
          [teamId, created.id]
        );
        teamIds.push(teamId);
      }

      await client.query('COMMIT');

      const authUser: AuthUser = {
        id: created.id,
        orgId: created.org_id,
        role: created.role,
        name: created.name,
        email: created.email,
        teamId: teamIds[0] || undefined,
        teamIds,
      };
      const token = AuthService.signAccessToken(authUser);
      const refreshToken = await AuthService.createRefreshToken(created.id);
      return { token, refreshToken, user: authUser };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
