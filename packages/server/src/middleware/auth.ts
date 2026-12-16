import { Request, Response, NextFunction } from 'express';
import { AuthService, AuthUser } from '../services/auth.service';
import { isEmailVerificationRequired } from '../config/runtime';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid token' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const user = AuthService.verifyToken(token);
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Unauthorized: Token expired or invalid' });
  }
};

export const requireRole = (roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: Insufficient role permissions' });
    }

    next();
  };
};

/**
 * Blocks sensitive outbound/key actions when `REQUIRE_EMAIL_VERIFICATION` is active
 * (default in `cloud` mode) and the user has not verified their email address.
 */
export const requireVerifiedEmail = (req: Request, res: Response, next: NextFunction) => {
  if (!isEmailVerificationRequired()) {
    return next();
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.user.emailVerified === false) {
    return res.status(403).json({
      error: 'Please verify your email address before performing this action.',
    });
  }
  next();
};
