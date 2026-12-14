import { describe, it, expect, vi } from 'vitest';
import { requireAuth, requireRole } from '../../src/middleware/auth';
import { AuthService } from '../../src/services/auth.service';
import { parseCookie } from '../../src/routes/auth';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('Auth & RBAC Middleware', () => {
  it('rejects requests without Bearer Authorization header', () => {
    const req: any = { headers: {} };
    const res = createMockRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts valid signed JWT and populates req.user', () => {
    const token = AuthService.signAccessToken({
      id: 'user-1',
      orgId: 'org-1',
      role: 'org_owner',
      name: 'Owner',
      email: 'owner@acme.com',
      teamIds: ['team-1'],
    });
    const req: any = { headers: { authorization: `Bearer ${token}` } };
    const res = createMockRes();
    const next = vi.fn();

    requireAuth(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.user.orgId).toBe('org-1');
    expect(req.user.role).toBe('org_owner');
  });

  it('enforces role checks cleanly with requireRole', () => {
    const guard = requireRole(['org_owner', 'org_admin']);
    const next = vi.fn();

    const deniedRes = createMockRes();
    guard({ user: { role: 'team_member' } } as any, deniedRes, next);
    expect(deniedRes.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();

    const allowedRes = createMockRes();
    guard({ user: { role: 'org_owner' } } as any, allowedRes, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('parses httpOnly cookies safely from Cookie header', () => {
    const req: any = { headers: { cookie: 'theme=dark; cw_refresh=abc123def; other=1' } };
    expect(parseCookie(req, 'cw_refresh')).toBe('abc123def');
    expect(parseCookie(req, 'missing')).toBeNull();
  });
});
