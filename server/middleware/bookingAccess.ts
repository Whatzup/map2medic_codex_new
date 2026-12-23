import type { Response, NextFunction } from 'express';
import type { AuthRequest } from './rbac.ts';
import { queryOne, withConnection } from '../db.ts';
import { bookingScope } from '../services/bookingScope.ts';

export async function bookingAccess(req: AuthRequest, res: Response, next: NextFunction) {
  // Staff overrides must go through the audited /admin handlers.
  const scope = bookingScope(req.user);
  const id = String(req.params.bookingId || req.body?.bookingId || req.body?.booking_id || '');
  const row = await withConnection((c) =>
    queryOne(c, `SELECT id FROM bookings WHERE id=? AND ${scope.sql}`, [id, ...scope.args]),
  );
  if (!row) return res.sendStatus(404);
  next();
}

export function bindProvider(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== 'provider' || !req.user.providerId) return res.sendStatus(403);
  req.body = { ...req.body, providerId: req.user.providerId, provider_id: req.user.providerId };
  next();
}
