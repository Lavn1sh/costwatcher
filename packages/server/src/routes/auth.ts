import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { AuthService, SignupDisabledError } from '../services/auth.service';
import { AuditService } from '../services/audit.service';
import { OidcService, isOidcConfigured } from '../services/oidc.service';
import { requireAuth } from '../middleware/auth';
import { verifyTurnstileToken } from '../utils/turnstile';

const router = Router();

export const REFRESH_COOKIE_NAME = 'cw_refresh';
const OIDC_TX_COOKIE_NAME = 'cw_oidc_tx';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const OIDC_TX_MAX_AGE_MS = 10 * 60 * 1000;

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters long').max(200),
  orgName: z.string().trim().min(1, 'Organization name is required').max(120),
  turnstileToken: z.string().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'currentPassword is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long').max(200),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  turnstileToken: z.string().optional(),
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(1, 'Verification token is required'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(1, 'token is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long').max(200),
});

export function parseCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}

// Public runtime auth capabilities for the login/onboarding UI
router.get('/config', async (_req, res) => {
  try {
    const config = await AuthService.getPublicAuthConfig();
    res.json({ data: config });
  } catch (err) {
    console.error('Auth config error:', err);
    res.status(500).json({ error: 'Failed to load auth configuration' });
  }
});

// Optional OIDC / SSO Login Redirect
router.get('/oidc/login', async (_req, res) => {
  if (!isOidcConfigured()) {
    return res.status(404).json({ error: 'OIDC SSO is not configured' });
  }
  try {
    const { url, state, codeVerifier } = await OidcService.buildAuthorizationUrl();
    const txPayload = Buffer.from(JSON.stringify({ state, codeVerifier })).toString('base64url');
    res.cookie(OIDC_TX_COOKIE_NAME, txPayload, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/v1/auth/oidc',
      maxAge: OIDC_TX_MAX_AGE_MS,
    });
    res.redirect(302, url);
  } catch (err: any) {
    console.error('OIDC login error:', err);
    res.redirect(`/?auth_error=${encodeURIComponent(err?.message || 'SSO login failed')}`);
  }
});

// Optional OIDC / SSO Callback
router.get('/oidc/callback', async (req, res) => {
  const clearTx = () =>
    res.clearCookie(OIDC_TX_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/v1/auth/oidc',
    });

  try {
    const { code, state, error: idpError, error_description } = req.query as Record<string, string>;
    if (idpError) {
      clearTx();
      return res.redirect(`/?auth_error=${encodeURIComponent(error_description || idpError)}`);
    }

    const rawTx = parseCookie(req, OIDC_TX_COOKIE_NAME);
    clearTx();
    if (!rawTx || !code || !state) {
      return res.redirect(`/?auth_error=${encodeURIComponent('Invalid or expired SSO login session')}`);
    }

    const tx = JSON.parse(Buffer.from(rawTx, 'base64url').toString('utf8')) as {
      state?: string;
      codeVerifier?: string;
    };
    if (!tx.state || !tx.codeVerifier || tx.state !== state) {
      return res.redirect(`/?auth_error=${encodeURIComponent('SSO state verification failed')}`);
    }

    const identity = await OidcService.exchangeCodeForIdentity(code, tx.codeVerifier);
    const session = await OidcService.findOrProvisionUser(identity.email, identity.name);
    setRefreshCookie(res, session.refreshToken);
    res.redirect(302, '/');
  } catch (err: any) {
    clearTx();
    console.error('OIDC callback error:', err);
    res.redirect(`/?auth_error=${encodeURIComponent(err?.message || 'SSO authentication failed')}`);
  }
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email and password are required' });
    }

    const session = await AuthService.login(parsed.data.email, parsed.data.password);
    setRefreshCookie(res, session.refreshToken);
    res.json({ data: { token: session.token, user: session.user } });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(401).json({ error: error.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Missing required fields' });
    }

    const botCheck = await verifyTurnstileToken(parsed.data.turnstileToken, req.ip);
    if (!botCheck.ok) {
      return res.status(400).json({ error: botCheck.error || 'Bot verification failed' });
    }

    const { name, email, password, orgName } = parsed.data;
    const session = await AuthService.register(name, email, password, orgName);
    setRefreshCookie(res, session.refreshToken);
    res.status(201).json({ data: { token: session.token, user: session.user } });
  } catch (error: any) {
    if (error instanceof SignupDisabledError || error?.statusCode === 403) {
      return res.status(403).json({ error: error.message });
    }
    console.error('Registration error:', error);
    res.status(400).json({ error: error.message });
  }
});

router.post('/refresh', async (req, res) => {
  try {
    const rawRefreshToken = parseCookie(req, REFRESH_COOKIE_NAME);
    if (!rawRefreshToken) {
      return res.status(401).json({ error: 'Missing refresh session' });
    }

    const session = await AuthService.refreshSession(rawRefreshToken);
    setRefreshCookie(res, session.refreshToken);
    res.json({ data: { token: session.token, user: session.user } });
  } catch (error: any) {
    clearRefreshCookie(res);
    res.status(401).json({ error: error.message || 'Session expired' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const rawRefreshToken = parseCookie(req, REFRESH_COOKIE_NAME);
    if (rawRefreshToken) {
      await AuthService.revokeRefreshToken(rawRefreshToken);
    }
  } catch (err) {
    console.error('Logout error:', err);
  } finally {
    clearRefreshCookie(res);
  }
  res.json({ data: { message: 'Logged out' } });
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const freshUser = await AuthService.getUserProfile(req.user!.id);
    if (!freshUser) {
      return res.status(401).json({ error: 'User no longer exists' });
    }
    res.json({ data: { user: freshUser } });
  } catch (err) {
    console.error('Error fetching profile:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'currentPassword and newPassword are required' });
    }

    await AuthService.changePassword(req.user!.id, parsed.data.currentPassword, parsed.data.newPassword);

    // Mint a fresh session cookie for the current device after revoking all old sessions
    const freshRefreshToken = await AuthService.createRefreshToken(req.user!.id);
    setRefreshCookie(res, freshRefreshToken);

    await AuditService.log(req.user!.orgId, req.user!.id, 'password_changed', 'user', req.user!.id, {});

    res.json({ data: { message: 'Password updated successfully' } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to change password' });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Email is required' });
    }
    const botCheck = await verifyTurnstileToken(parsed.data.turnstileToken, req.ip);
    if (!botCheck.ok) {
      return res.status(400).json({ error: botCheck.error || 'Bot verification failed' });
    }
    await AuthService.requestPasswordReset(parsed.data.email);
    res.json({ data: { message: 'If an account with that email exists, a reset link has been sent.' } });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to process password reset request' });
  }
});

router.post('/verify-email', async (req, res) => {
  try {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'token is required' });
    }
    await AuthService.verifyEmail(parsed.data.token);
    res.json({ data: { message: 'Email verified successfully.' } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Invalid or expired verification token' });
  }
});

router.post('/resend-verification', requireAuth, async (req, res) => {
  try {
    await AuthService.resendVerificationEmail(req.user!.id);
    res.json({ data: { message: 'Verification email sent.' } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to resend verification email' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'token and newPassword are required' });
    }
    await AuthService.resetPassword(parsed.data.token, parsed.data.newPassword);
    clearRefreshCookie(res);
    res.json({ data: { message: 'Password has been reset. You can now log in.' } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to reset password' });
  }
});

export default router;
