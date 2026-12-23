import { HttpError } from '../services/adminAuth.ts';
import type { AuthRequest } from '../middleware/rbac.ts';
import { bookingAccess, bindProvider } from '../middleware/bookingAccess.ts';
import express from 'express';
import type { Request, Response } from 'express';

import { NO_STORE_HEADERS } from '../config.ts';
import { strParam } from '../algorithms.ts';
import { requireAuth, requireRole } from '../middleware/rbac.ts';
import * as teleconsultService from '../services/teleconsultService.ts';

const router = express.Router();

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

function bodyObj(req: Request): Record<string, any> {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

router.post('/api/teleconsult/sessions', requireAuth(), bookingAccess, async (req, res) => {
  setNoStore(res);
  const payload = bodyObj(req);
  const bookingId = payload.bookingId || payload.booking_id;

  if (!bookingId) {
    return res.status(400).json({ success: false, error: 'bookingId is required' });
  }
  try {
    const session = await teleconsultService.getOrCreateTeleconsultSession(
      String(bookingId),
      (req as AuthRequest).user!,
    );
    return res.json({ success: true, session });
  } catch (err) {
      if (err instanceof HttpError) return res.status(err.statusCode).json({success:false,error:err.message});
    return res.status(503).json({
      success: false,
      error: 'Teleconsultation unavailable',
    });
  }
});

router.get(
  '/api/teleconsult/sessions/booking/:bookingId',
  requireAuth(),
  bookingAccess,
  async (req, res) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const session = await teleconsultService.getTeleconsultSessionByBooking(bookingId);
      return res.json({ success: true, session });
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.statusCode).json({success:false,error:err.message});
      return res.status(503).json({
        success: false,
        error: 'Teleconsultation unavailable',
      });
    }
  },
);

router.patch(
  '/api/teleconsult/sessions/:sessionId/start',
  requireRole(['provider']),
  bindProvider,
  async (req, res) => {
    setNoStore(res);
    const sessionId = strParam(req.params.sessionId);
    try {
      const session = await teleconsultService.startTeleconsultSession(sessionId, (req as AuthRequest).user!.providerId!);
      return res.json({ success: true, session });
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.statusCode).json({success:false,error:err.message});
      return res.status(503).json({
        success: false,
        error: 'Teleconsultation unavailable',
      });
    }
  },
);

router.patch(
  '/api/teleconsult/sessions/:sessionId/complete',
  requireRole(['provider']),
  bindProvider,
  async (req, res) => {
    setNoStore(res);
    const sessionId = strParam(req.params.sessionId);
    const payload = bodyObj(req);
    try {
      const directives =
        payload.clinicalDirectives || payload.clinical_directives || payload.notes || null;
      const prescription = payload.prescriptionNotes || payload.prescription_notes || null;
      const result = await teleconsultService.completeTeleconsultSession(
        sessionId,
        (req as AuthRequest).user!.providerId!, directives, prescription,
      );
      return res.json(result);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.statusCode).json({success:false,error:err.message});
      return res.status(503).json({
        success: false,
        error: 'Teleconsultation unavailable',
      });
    }
  },
);

export default router;
