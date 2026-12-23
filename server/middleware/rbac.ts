import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { NO_STORE_HEADERS, isAllowedOrigin } from '../config.ts';
import { queryOne, withConnection } from '../db.ts';
import { getAdminJwtSecret } from '../services/adminAuth.ts';
import { clearAuthCookie, verifyUserToken } from '../utils/authHelpers.ts';

export interface AuthUser {
  uid: string;
  role: 'patient' | 'provider' | 'admin';
  email?: string | null;
  name?: string | null;
  providerId?: string | null;
  adminRole?: string | null;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

export function extractRequestToken(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies?.m2m_token) return String(cookies.m2m_token).trim();
  if (cookies?.m2m_admin_token) return String(cookies.m2m_admin_token).trim();
  return '';
}

function decodeAnyAccessToken(token: string): AuthUser | null {
  if (!token) return null;

  const userPayload = verifyUserToken(token);
  if (userPayload) {
    return {
      uid: userPayload.sub,
      role: userPayload.role,
      email: userPayload.email || null,
      name: userPayload.name || null,
      providerId: userPayload.providerId || null,
      adminRole: userPayload.adminRole || null,
    };
  }

  // Fallback: verify Admin Console JWT signed by adminAuth.ts
  try {
    const adminPayload = jwt.verify(token, getAdminJwtSecret(), {
      algorithms: ['HS256'],
    }) as Record<string, any>;
    if (adminPayload?.sub && adminPayload?.type === 'admin_access') {
      return {
        uid: String(adminPayload.sub),
        role: 'admin',
        email: adminPayload.email ? String(adminPayload.email) : null,
        name: adminPayload.name ? String(adminPayload.name) : null,
        adminRole: adminPayload.adminRole ? String(adminPayload.adminRole) : 'super_admin',
      };
    }
  } catch {
    // Ignore invalid admin token
  }

  return null;
}

export async function sessionActor(token:string) {
  const decoded=decodeAnyAccessToken(token);
  return decoded ? resolveVerifiedActiveUser(decoded,token) : null;
}

async function resolveVerifiedActiveUser(decoded: AuthUser,token:string): Promise<AuthUser | null> {
  return withConnection(async (conn) => {
    const row = await queryOne(
      conn,
      `SELECT u.uid, u.email, u.name, u.role, u.admin_role, u.account_status, p.id AS provider_id
       FROM users u
       LEFT JOIN providers p ON p.user_id = u.uid
       WHERE u.uid = ? AND NOT EXISTS (SELECT 1 FROM revoked_sessions WHERE digest=UNHEX(SHA2(?,256)))
       LIMIT 1;`,
      [decoded.uid,token]
    );
    if (!row) return null;
    const status = String(row.account_status || 'active').toLowerCase();
    if (status === 'suspended' || status === 'deactivated') {
      return null;
    }
    const rawRole = String(row.role || decoded.role).toLowerCase();
    const role: 'patient' | 'provider' | 'admin' =
      rawRole === 'admin'
        ? 'admin'
        : rawRole === 'provider' || rawRole === 'service_provider'
        ? 'provider'
        : 'patient';

    return {
      uid: String(row.uid),
      role,
      email: row.email ? String(row.email) : decoded.email || null,
      name: row.name ? String(row.name) : decoded.name || null,
      providerId: row.provider_id ? String(row.provider_id) : null,
      adminRole: row.admin_role ? String(row.admin_role) : decoded.adminRole || null,
    };
  });
}

export function optionalAuth() {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    const token = extractRequestToken(req);
    if (token) {
      const decoded = decodeAnyAccessToken(token);
      if (decoded) {
        try {
          const verified = await resolveVerifiedActiveUser(decoded,token);
          if (verified) req.user = verified;
        } catch {
          // Non-blocking for optionalAuth
        }
      }
    }
    next();
  };
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function hasBearerHeader(req: Request): boolean {
  const authHeader = String(req.headers.authorization || '').trim();
  return authHeader.toLowerCase().startsWith('bearer ') && authHeader.slice(7).trim().length > 0;
}

function isCookieMutationOriginAllowed(req: Request): boolean {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return true;
  if (hasBearerHeader(req)) return true;
  const origin = req.headers.origin;
  return !origin || isAllowedOrigin(origin) || origin === `${req.protocol}://${req.get('host')}`;
}

export function requireAuth() {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = extractRequestToken(req);
    if (!token) {
      setNoStore(res);
      return res.status(401).json({ success: false, message: 'Authentication required.', error: 'Authentication required.' });
    }
    if (!isCookieMutationOriginAllowed(req)) {
      setNoStore(res);
      return res.status(403).json({ success: false, message: 'Cross-site request blocked.', error: 'Cross-site request blocked.' });
    }
    const decoded = decodeAnyAccessToken(token);
    if (!decoded) {
      const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
      if (cookies?.m2m_token) {
        clearAuthCookie(req, res);
      }
      if (!cookies?.m2m_token && cookies?.m2m_admin_token) {
        res.clearCookie('m2m_admin_token', { path: '/' });
      }
      setNoStore(res);
      return res.status(401).json({ success: false, message: 'Invalid or expired session.', error: 'Invalid or expired session.' });
    }
    try {
      const verified = await resolveVerifiedActiveUser(decoded,token);
      if (!verified) {
        const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
        if (cookies?.m2m_token) {
          clearAuthCookie(req, res);
        }
        setNoStore(res);
        return res.status(401).json({ success: false, message: 'Account unavailable or suspended.', error: 'Account unavailable or suspended.' });
      }
      req.user = verified;
      return next();
    } catch (err) {
      setNoStore(res);
      return res.status(503).json({
        success: false,
        error: 'Database Connection Error / Service Unavailable',
        detail: 'Authentication service unavailable',
      });
    }
  };
}

export function requireRole(allowedRoles: Array<'patient' | 'provider' | 'admin'>) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      // Allow chaining requireRole directly without repeating requireAuth
      let authPassed = false;
      await requireAuth()(req, res, () => {
        authPassed = true;
      });
      if (!authPassed) return;
    }

    if (!req.user || !allowedRoles.includes(req.user.role)) {
      setNoStore(res);
      return res.status(403).json({
        success: false,
        message: 'Access denied for your account role.',
        error: 'Access denied for your account role.',
      });
    }
    return next();
  };
}

export function requireUserSelfOrAdmin(targetUidSelector: (req: AuthRequest) => string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      setNoStore(res);
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (req.user.role === 'admin') return next();

    const targetUid = String(targetUidSelector(req) || '').trim();
    if (!targetUid || targetUid === req.user.uid) return next();

    setNoStore(res);
    return res.status(403).json({
      success: false,
      error: 'You do not have permission to access or modify another user account.',
    });
  };
}

export function requireProviderSelfOrAdmin(targetProviderIdSelector: (req: AuthRequest) => string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      setNoStore(res);
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    if (req.user.role === 'admin') return next();
    if (req.user.role !== 'provider') {
      setNoStore(res);
      return res.status(403).json({ success: false, error: 'Provider role required.' });
    }
    const targetId = String(targetProviderIdSelector(req) || '').trim();
    if (!targetId || targetId === req.user.providerId || targetId === req.user.uid) {
      return next();
    }
    setNoStore(res);
    return res.status(403).json({
      success: false,
      error: 'You can only manage your own provider profile.',
    });
  };
}
