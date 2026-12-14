import { Router, Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import { AuditService } from '../services/audit.service';
import { requireAuth } from '../middleware/auth';

const router = Router();

export const REFRESH_COOKIE_NAME = 'cw_refresh';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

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

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const session = await AuthService.login(email, password);
    setRefreshCookie(res, session.refreshToken);
    res.json({ data: { token: session.token, user: session.user } });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(401).json({ error: error.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, orgName } = req.body;
    if (!name || !email || !password || !orgName) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const session = await AuthService.register(name, email, password, orgName);
    setRefreshCookie(res, session.refreshToken);
    res.status(201).json({ data: { token: session.token, user: session.user } });
  } catch (error: any) {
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
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'currentPassword and newPassword are required' });
    }

    await AuthService.changePassword(req.user!.id, currentPassword, newPassword);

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
    const { email } = req.body;
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Email is required' });
    }
    await AuthService.requestPasswordReset(email);
    res.json({ data: { message: 'If an account with that email exists, a reset link has been sent.' } });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to process password reset request' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: 'token and newPassword are required' });
    }
    await AuthService.resetPassword(token, newPassword);
    clearRefreshCookie(res);
    res.json({ data: { message: 'Password has been reset. You can now log in.' } });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to reset password' });
  }
});

export default router;
