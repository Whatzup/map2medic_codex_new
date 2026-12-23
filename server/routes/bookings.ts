import {visitPrescriptions,visitPrescriptionFile} from '../services/visitPrescriptions.ts';
import {purchasePackage,listPackages,redeemPackage} from '../services/packages.ts';
import {openCase,listCases,caseTimeline} from '../services/support.ts';
import {rateLimit} from 'express-rate-limit';
const visitLimiter = rateLimit({windowMs: 600000, limit: 8,
  keyGenerator: (req: AuthRequest) => String(req.user?.providerId) + '/' + req.params.bookingId,
  message: {success:false,error:'Too many verification attempts. Try again later.'}
});
import {bookingAccess,bindProvider} from '../middleware/bookingAccess.ts';
import * as checkout from '../services/checkout.ts';
import {CheckoutError} from '../services/invoice.ts';
import {PayuUnavailableError} from '../services/payu.ts';
import express from 'express';
import type { Request, Response } from 'express';

import { NO_STORE_HEADERS } from '../config.ts';
import { intQuery, strParam, strQuery } from '../algorithms.ts';
import { requireAuth, requireRole } from '../middleware/rbac.ts';
import type { AuthRequest } from '../middleware/rbac.ts';
import { HttpError } from '../services/adminAuth.ts';
import * as bookingService from '../services/bookingService.ts';
import { BookingDispatchError } from '../services/bookingService.ts';
import * as catalogService from '../services/catalogService.ts';
import * as dispatchService from '../services/dispatchService.ts';
import * as providerEarningsService from '../services/providerEarningsService.ts';
import * as visitSafetyService from '../services/visitSafetyService.ts';
import { sendDbUnavailable } from '../utils/httpErrors.ts';

const router = express.Router();

function handleSafetyError(res: Response, err: unknown) {
  setNoStore(res);
  if (err instanceof HttpError) {
    return res.status(err.statusCode).json({
      success: false,
      error: err.message,
      detail: err.message,
    });
  }
  return sendDbUnavailable(res, err);
}

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

function bodyObj(req: Request): Record<string, any> {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

async function handleListVisits(req: AuthRequest, res: Response) {
  setNoStore(res);
  const providerId = req.user?.role === 'provider' ? req.user.providerId : strQuery(req.query.providerId) || null;
  if (req.user?.role === 'provider' && !providerId) return res.sendStatus(403);
  const status = strQuery(req.query.status, 'all').trim().toLowerCase() || 'all';
  if (!['all', 'active', 'completed', 'cancelled'].includes(status)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid status filter. Allowed: active, completed, cancelled, all.',
    });
  }
  const search = strQuery(req.query.search) || null;
  const limit = intQuery(req.query.limit, 50, 1, 100);
  const offset = intQuery(req.query.offset, 0, 0, 100000);

  try {
    const result = await bookingService.getVisits({
      providerId,
      statusFilter: status,
      search,
      limit,
      offset,
    });
    return res.json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/visits', requireRole(['provider', 'admin']), handleListVisits);
router.get('/api/v1/visits', requireRole(['provider', 'admin']), handleListVisits);

async function handleGetVisit(req: AuthRequest, res: Response) {
  setNoStore(res);
  const visitId = strParam(req.params.visitId);
  const providerId = req.user?.role === 'provider' ? req.user.providerId : strQuery(req.query.providerId) || null;
  if (req.user?.role === 'provider' && !providerId) return res.sendStatus(403);
  try {
    const visit = await bookingService.getVisitDetails(visitId, providerId);
    if (!visit) {
      return res.status(404).json({ error: 'Visit not found' });
    }
    return res.json({ success: true, visit });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/visits/:visitId', requireRole(['provider', 'admin']), handleGetVisit);
router.get('/api/v1/visits/:visitId', requireRole(['provider', 'admin']), handleGetVisit);

async function handleListBookings(req: AuthRequest, res: Response) {
  setNoStore(res);
  const isActive =
    strQuery(req.query.activeOnly, 'false').toLowerCase() === 'true' ||
    strQuery(req.query.active, 'false').toLowerCase() === 'true';
  const limit = intQuery(req.query.limit, 60, 1, 200);
  const redactPii = req.user?.role === 'provider';
  try {
    const rows = await bookingService.getAllBookings(req.user, isActive, limit, redactPii);
    return res.json(rows);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/bookings', requireAuth(), handleListBookings);
router.get('/api/v1/bookings', requireAuth(), handleListBookings);

router.get('/api/bookings/active', requireAuth(), async (req: AuthRequest, res: Response) => {
  setNoStore(res);
  const limit = intQuery(req.query.limit, 60, 1, 200);
  const redactPii = req.user?.role === 'provider';
  try {
    const rows = await bookingService.getAllBookings(req.user, true, limit, redactPii);
    return res.json(rows);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

async function handleGetBooking(req: AuthRequest, res: Response) {
  setNoStore(res);
  const bookingId = strParam(req.params.bookingId);
  const redactPii = req.user?.role === 'provider';
  try {
    const booking = await bookingService.getVisibleBooking(bookingId, req.user);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found' });
    }
    return res.json(booking);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/bookings/:bookingId', requireAuth(), handleGetBooking);
router.get('/api/v1/bookings/:bookingId', requireAuth(), handleGetBooking);

async function handleCreateBooking(req: AuthRequest, res: Response) {
  const rawPayload = bodyObj(req);
  const enforcedPatientId =
    req.user?.role === 'patient'
      ? req.user.uid
      : rawPayload.patientId || rawPayload.patient_id || req.user?.uid || null;
  const payload: Record<string, any> = {
    ...rawPayload,
    requestKey:req.get('Idempotency-Key') || rawPayload.requestKey || rawPayload.id,
    ...(enforcedPatientId ? { patientId: enforcedPatientId, patient_id: enforcedPatientId } : {}),
  };
  try {
    const newBooking = await bookingService.createBooking(payload);
    setNoStore(res);
    return res.status(201).json(newBooking);
  } catch (err) {
    if (err instanceof CheckoutError) return res.status(err.status).json({success:false,error:err.message});
    if (err instanceof BookingDispatchError) {
      setNoStore(res);
      return res.status(err.statusCode).json({
        success: false,
        error: err.message,
        ...(err.detail || {}),
      });
    }
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/bookings', requireRole(['patient', 'admin']), handleCreateBooking);
router.get(['/api/bookings/:bookingId/prescriptions','/api/v1/bookings/:bookingId/prescriptions'],requireAuth(),async(req:AuthRequest,res)=>{
 setNoStore(res);
 try{return res.json(await visitPrescriptions(String(req.params.bookingId),req.user!));}
 catch(error){return handleSafetyError(res,error);}
});
router.get(['/api/bookings/:bookingId/prescriptions/:rxId/file','/api/v1/bookings/:bookingId/prescriptions/:rxId/file'],requireAuth(),async(req:AuthRequest,res)=>{
 setNoStore(res);
 try{
  const file=await visitPrescriptionFile(String(req.params.bookingId),String(req.params.rxId),req.user!);
  res.set({'Content-Type':file.type,'Content-Disposition':'inline','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});
  return res.send(file.bytes);
 }catch(error){if(error instanceof HttpError)return res.status(error.statusCode).json({error:error.message});return res.status(503).json({error:'Unable to read the prescription file. Please retry.'});}
});

router.post('/api/v1/bookings', requireRole(['patient', 'admin']), handleCreateBooking);

function payment(action: (req:AuthRequest)=>Promise<unknown>, status=200) {
  return async (req:AuthRequest,res:Response) => {
    setNoStore(res);
    try { return res.status(status).json(await action(req)); }
    catch(e) {
      if(e instanceof HttpError)return res.status(e.statusCode).json({success:false,error:e.message});
      if(e instanceof BookingDispatchError) return res.status(e.statusCode).json({success:false,error:e.message,...e.detail});
      if(e instanceof CheckoutError) return res.status(e.status).json({success:false,error:e.message,...(e instanceof PayuUnavailableError?{code:e.code}:{})});
      return res.status(502).json({success:false,error:'Unable to confirm payment. Check payment status before retrying.'});
    }
  };
}
router.get('/api/packages',requireRole(['patient']),payment(req=>listPackages(req.user!.uid)));
router.post('/api/packages/purchase',requireRole(['patient']),payment(req=>purchasePackage(req.user!.uid,String(bodyObj(req).receipt)),201));
router.post('/api/packages/:id/redeem',requireRole(['patient']),payment(req=>redeemPackage(req.user!.uid,String(req.params.id),bodyObj(req)),201));
router.get('/api/support/cases',requireRole(['patient','provider']),payment(async req=>({items:await listCases(req.user!.uid)})));
router.post('/api/support/cases',requireRole(['patient','provider']),payment(req=>openCase(req.user!.uid,bodyObj(req)),201));
router.get('/api/support/cases/:caseId',requireRole(['patient','provider']),payment(req=>caseTimeline(String(req.params.caseId),req.user!.uid)));
router.get(['/api/checkout/drafts','/api/v1/checkout/drafts'],requireRole(['patient']),
  payment(req=>checkout.savedCheckouts(req.user!.uid)));
router.post(['/api/checkout/resume','/api/v1/checkout/resume'],requireRole(['patient']),
  payment(async req=>{
    const draft=await checkout.bookingFromSavedCheckout(req.user!.uid,bodyObj(req).receipt);
    if(draft.payload) return bookingService.createBooking(draft.payload);
    const booking=await bookingService.getVisibleBooking(draft.bookingId!,req.user);
    if(!booking) throw new CheckoutError(404,'Booking unavailable');
    return booking;
  }));
router.post(['/api/checkout/pending','/api/v1/checkout/pending'],requireRole(['patient']),
  payment(req=>checkout.pendingCheckout(req.user!.uid,bodyObj(req))));
router.post(['/api/payments/create-order','/api/v1/payments/create-order'],requireRole(['patient']),
  payment(req=>checkout.order(req.user!.uid,bodyObj(req)),201));
router.post(['/api/payments/verify','/api/v1/payments/verify'],requireRole(['patient']),
  payment(req=>checkout.verify(req.user!.uid,bodyObj(req))));
router.post(['/api/payments/webhook','/api/v1/payments/webhook'],
  payment(req=>checkout.webhook(req.body,req.get('x-razorpay-signature')||'')));

async function handleUpdateBookingStatus(req: AuthRequest, res: Response) {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  const statusVal = String(payload.status || '');
  const notesOrVitals =
    payload.vitalsRecorded !== undefined && payload.vitalsRecorded !== null
      ? payload.vitalsRecorded
      : payload.notes ?? null;

  try {
    const updated = await bookingService.updateBookingStatus(
      bookingId,
      statusVal,
      notesOrVitals,
      payload.progressChecklist ?? null,
      req.user?.providerId
    );
    setNoStore(res);
    return res.status(200).json(updated);
  } catch (err) {
    if (err instanceof CheckoutError) return res.status(err.status).json({success:false,error:err.message});
    if(err instanceof HttpError)return res.status(err.statusCode).json({success:false,error:err.message,code:(err as any).code||'CLINICAL_WRITE_REJECTED',field:(err as any).field});
    if (err instanceof BookingDispatchError) {
      setNoStore(res);
      return res.status(err.statusCode).json({
        success: false,
        error: err.message,
        ...(err.detail || {}),
      });
    }
    return sendDbUnavailable(res, err);
  }
}

async function visitVitals(req:AuthRequest,res:Response){
 setNoStore(res);
 const id=String(req.params.bookingId);
 try{
  if(!req.user?.providerId)throw new HttpError(403,'Your account does not have an active provider profile');
  if(req.method==='PUT')await catalogService.recordVitals({...bodyObj(req),bookingId:id,booking_id:id,providerId:req.user!.providerId});
  const booking=await bookingService.getVisibleBooking(id,req.user);
  if(!booking)throw new HttpError(404,'Visit not found or no longer assigned to you');
  if(!booking.checkinOtpVerifiedAt&&booking.status!=='completed')throw new HttpError(403,'Verify the Check-in OTP before opening the clinical chart or vitals');
  return res.status(200).json({success:true,booking,vitals:booking.vitalsRecorded?[booking.vitalsRecorded]:[]});
 }catch(error){
  if(error instanceof HttpError||error instanceof BookingDispatchError)return res.status(error.statusCode).json({success:false,error:error.message,code:(error as any).code||'VISIT_VITALS_REJECTED',...((error as any).field?{field:(error as any).field}:{})});
  if(error instanceof catalogService.NotFoundError)return res.status(404).json({success:false,error:error.message,code:'VISIT_NOT_FOUND'});
  return sendDbUnavailable(res,error);
 }
}
router.get(['/api/bookings/:bookingId/vitals','/api/v1/bookings/:bookingId/vitals'],requireRole(['provider']),visitVitals);
router.put(['/api/bookings/:bookingId/vitals','/api/v1/bookings/:bookingId/vitals'],requireRole(['provider']),visitVitals);

router.patch('/api/bookings/:bookingId/status', requireRole(['provider', 'admin']), bookingAccess, handleUpdateBookingStatus);
router.put('/api/v1/bookings/:bookingId/status', requireRole(['provider', 'admin']), bookingAccess, handleUpdateBookingStatus);

async function handleAcceptBooking(req: Request, res: Response) {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  try {
    const result = await dispatchService.respondToVisitOfferInDb(
      null,
      bookingId,
      'ACCEPT',
      payload.providerId ? String(payload.providerId) : null
    );
    setNoStore(res);
    if (!result.success) {
      return res.status(Number(result.httpStatus || 409)).json(result);
    }
    return res.status(200).json(result.booking);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/bookings/:bookingId/accept', requireRole(['provider', 'admin']), bindProvider, handleAcceptBooking);
router.post('/api/bookings/:bookingId/approve', requireRole(['provider', 'admin']), bindProvider, handleAcceptBooking);

router.post('/api/bookings/:bookingId/decline', requireRole(['provider', 'admin']), bindProvider, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  try {
    const result = await dispatchService.respondToVisitOfferInDb(
      null,
      bookingId,
      'DECLINE',
      payload.providerId ? String(payload.providerId) : null
    );
    setNoStore(res);
    if (!result.success) {
      return res.status(Number(result.httpStatus || 409)).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/provider-cancel', requireRole(['provider']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  try {
    const updated = await bookingService.providerCancelBooking(
      bookingId, (req as AuthRequest).user!,
      payload.reason ? String(payload.reason) : null
    );
    return res.json({ success: true, booking: updated });
  } catch (err) {
    if (err instanceof BookingDispatchError) return res.status(err.statusCode).json({error:err.message});
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/enroute', requireRole(['provider', 'admin']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  const eta = payload.etaMinutes;
  if(eta!==undefined&&(typeof eta!=='number'||!Number.isFinite(eta)||eta<0))return res.status(400).json({error:'ETA must be a non-negative number'});
  const etaInt = eta===undefined?null:Math.trunc(eta);
  try {
    const updated = await bookingService.setBookingEnroute(bookingId, etaInt, (req as AuthRequest).user?.providerId);
    return res.json(updated);
  } catch (err) {
    if (err instanceof BookingDispatchError) return res.status(err.statusCode).json({error:err.message});
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/arrived', requireRole(['provider', 'admin']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  try {
    const updated = await bookingService.setBookingArrived(bookingId, (req as AuthRequest).user?.providerId);
    return res.json(updated);
  } catch (err) {
    if (err instanceof BookingDispatchError) return res.status(err.statusCode).json({error:err.message});
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/start-service', requireRole(['provider']), bookingAccess, visitLimiter, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  const otp = payload.otp;
  if (!otp) {
    return res.status(400).json({ error: '4-digit OTP is required to start service' });
  }
  try {
    const result = await bookingService.verifyOtpAndStartService(bookingId, String(otp), (req as AuthRequest).user?.providerId);
    if (!result.success) {
      return res.status(403).json(result);
    }
    return res.json(result);
  } catch (err) {
    if (err instanceof BookingDispatchError) return res.status(err.statusCode).json({error:err.message});
    return sendDbUnavailable(res, err);
  }
});

router.patch('/api/bookings/:bookingId/items/:itemId', requireRole(['provider', 'admin']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const itemId = strParam(req.params.itemId);
  const payload = bodyObj(req);
  const statusVal = payload.status;
  if (!statusVal) {
    return res.status(400).json({ error: 'Status is required' });
  }
  try {
    const updated = await bookingService.updateBookingItemStatus(
      bookingId,
      itemId,
      String(statusVal), (req as AuthRequest).user?.providerId
    );
    return res.json(updated);
  } catch (err) {
    if (err instanceof BookingDispatchError) return res.status(err.statusCode).json({error:err.message});
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/verify-checkout-otp', requireRole(['provider']), bookingAccess, visitLimiter, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  const otp = payload.otp;
  if (!otp) {
    setNoStore(res);
    return res.status(400).json({ success: false, error: '4-digit Check-Out OTP is required' });
  }
  try {
    const result = await bookingService.verifyCheckoutOtpAndComplete(
      bookingId,
      String(otp),
      payload.notes ? String(payload.notes) : null, (req as AuthRequest).user?.providerId
    );
    setNoStore(res);
    if (!result.success) {
      return res.status(Number(result.httpStatus || 403)).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/complete-provider', requireRole(['provider', 'admin']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  try {
    const updated = await bookingService.completeBookingByProvider(
      bookingId,
      payload.notes ? String(payload.notes) : null
    );
    setNoStore(res);
    return res.status(200).json(updated);
  } catch (err) {
    if (err instanceof CheckoutError) return res.status(err.status).json({success:false,error:err.message});
    if (err instanceof BookingDispatchError) {
      setNoStore(res);
      return res.status(err.statusCode).json({
        success: false,
        error: err.message,
        ...(err.detail || {}),
      });
    }
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/bookings/:bookingId/complete-patient', requireRole(['patient', 'admin']), bookingAccess, async (req, res) => {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  try {
    const updated = await bookingService.completeBookingByPatient(
      bookingId,
      payload.notes ? String(payload.notes) : null
    );
    setNoStore(res);
    return res.status(200).json(updated);
  } catch (err) {
    if (err instanceof CheckoutError) return res.status(err.status).json({success:false,error:err.message});
    if (err instanceof BookingDispatchError) {
      setNoStore(res);
      return res.status(err.statusCode).json({
        success: false,
        error: err.message,
        ...(err.detail || {}),
      });
    }
    return sendDbUnavailable(res, err);
  }
});

async function handleCancelBooking(req: AuthRequest, res: Response) {
  const payload = bodyObj(req);
  const resolvedId = strParam(req.params.bookingId) || String(payload.visit_id || payload.bookingId || '');
  if (req.user?.role !== 'patient') return res.sendStatus(403);
  const patientId = req.user.uid;
  const reason = payload.reason || null;
  if (!resolvedId) {
    setNoStore(res);
    return res.status(400).json({ success: false, error: 'visit_id / bookingId is required.' });
  }
  try {
    const result = await bookingService.cancelBookingInDb(
      resolvedId,
      patientId,
      reason ? String(reason) : null
    );
    setNoStore(res);
    if (!result.success) {
      return res.status(Number(result.httpStatus || 400)).json({
        success: false,
        error: result.error || 'Could not cancel booking.',
        status: result.currentStatus,
        currentStatus: result.currentStatus,
        booking: result.booking,
      });
    }
    return res.status(200).json({
      success: true,
      status: 'cancelled',
      booking: result.booking,
    });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/bookings/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);
router.patch('/api/bookings/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);
router.post('/api/v1/bookings/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);
router.patch('/api/v1/bookings/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);
router.post('/api/visits/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);
router.patch('/api/visits/:bookingId/cancel', requireRole(['patient']), bookingAccess, handleCancelBooking);

async function handleSubmitVisitReview(req: AuthRequest, res: Response) {
  const bookingId = strParam(req.params.bookingId);
  const payload = bodyObj(req);
  const requesterId = req.user?.uid || (req.headers['x-user-id'] ? String(req.headers['x-user-id']) : null);
  try {
    const result = await catalogService.submitVisitReview(bookingId, payload, requesterId);
    setNoStore(res);
    if (!result.success) {
      return res.status(Number(result.httpStatus || 400)).json({
        success: false,
        error: result.error || 'Failed to submit visit review.',
      });
    }
    return res.status(201).json({
      success: true,
      review: result.review,
      providerStats: result.providerStats,
      booking: result.booking,
    });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/bookings/:bookingId/review', requireRole(['patient', 'admin']), bookingAccess, handleSubmitVisitReview);
router.post('/api/v1/bookings/:bookingId/review', requireRole(['patient', 'admin']), bookingAccess, handleSubmitVisitReview);

// ==========================================
// PHASE 3: BRIEFING, STERILE KIT, ADD-ONS, ESCALATION & SOS
// ==========================================

router.get(
  ['/api/provider/visits/:bookingId/briefing', '/api/v1/provider/visits/:bookingId/briefing'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.getProviderVisitBriefing(
        bookingId,
        req.user!.uid,
        req.user!.role
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.patch(
  [
    '/api/provider/visits/:bookingId/kit-checklist/:itemKey',
    '/api/v1/provider/visits/:bookingId/kit-checklist/:itemKey',
  ],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    const itemKey = strParam(req.params.itemKey);
    const payload = bodyObj(req);
    const explicitConfirmed =
      typeof payload.isConfirmed === 'boolean'
        ? payload.isConfirmed
        : typeof payload.is_confirmed === 'boolean'
        ? payload.is_confirmed
        : undefined;
    try {
      const result = await visitSafetyService.toggleKitChecklistItem(
        bookingId,
        itemKey,
        req.user!.uid,
        req.user!.role,
        explicitConfirmed
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/addons/catalog', '/api/v1/provider/addons/catalog'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strQuery(req.query.bookingId) || null;
    try {
      const result = await visitSafetyService.getAddonCatalog(bookingId);
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.post(
  ['/api/provider/visits/:bookingId/addons', '/api/v1/provider/visits/:bookingId/addons'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.requestBookingAddon(
        bookingId,
        req.user!.uid,
        req.user!.role,
        bodyObj(req)
      );
      return res.status(201).json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/visits/:bookingId/addons', '/api/v1/provider/visits/:bookingId/addons'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.getBookingAddons(
        bookingId,
        req.user!.uid,
        req.user!.role
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/patient/bookings/:bookingId/addons', '/api/v1/patient/bookings/:bookingId/addons'],
  requireRole(['patient', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.getBookingAddons(
        bookingId,
        req.user!.uid,
        req.user!.role
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.post(
  [
    '/api/patient/bookings/:bookingId/addons/:addonId/respond',
    '/api/v1/patient/bookings/:bookingId/addons/:addonId/respond',
  ],
  requireRole(['patient', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    const addonId = Number.parseInt(strParam(req.params.addonId), 10);
    if (!Number.isFinite(addonId) || addonId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid numeric addonId is required.' });
    }
    const payload = bodyObj(req);
    const decision = String(payload.decision || payload.status || '');
    try {
      const result = await visitSafetyService.respondToBookingAddon(
        bookingId,
        addonId,
        req.user!.uid,
        req.user!.role,
        decision
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.post(
  [
    '/api/provider/visits/:bookingId/escalate-doctor',
    '/api/v1/provider/visits/:bookingId/escalate-doctor',
  ],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.escalateVisitToDoctor(
        bookingId,
        req.user!.uid,
        req.user!.role,
        bodyObj(req)
      );
      return res.status(201).json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.post(
  ['/api/provider/visits/:bookingId/sos', '/api/v1/provider/visits/:bookingId/sos'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.triggerLoneWorkerSos(
        bookingId,
        req.user!.uid,
        req.user!.role,
        bodyObj(req)
      );
      return res.status(201).json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/visits/:bookingId/escalations', '/api/v1/provider/visits/:bookingId/escalations'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await visitSafetyService.getVisitEscalations(
        bookingId,
        req.user!.uid,
        req.user!.role
      );
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

function resolveProviderTargetForEarnings(req: AuthRequest): string {
  if (req.user?.role === 'admin') {
    const qp = strQuery(req.query.providerId);
    if (qp) return qp;
  }
  return req.user?.providerId || req.user?.uid || '';
}

router.get(
  ['/api/provider/visits', '/api/v1/provider/visits'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const status = strQuery(req.query.status, 'active');
    const limit = intQuery(req.query.limit, 20, 1, 100);
    const offset = intQuery(req.query.offset, 0, 0, 100000);
    const search = strQuery(req.query.search) || undefined;
    try {
      const targetId = resolveProviderTargetForEarnings(req);
      const result = await providerEarningsService.getProviderVisitsPaginated(targetId, {
        status,
        limit,
        offset,
        search,
      });
      return res.json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/visits/:bookingId/audit', '/api/v1/provider/visits/:bookingId/audit'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const bookingId = strParam(req.params.bookingId);
    try {
      const result = await providerEarningsService.getProviderVisitAudit(
        bookingId,
        req.user!.uid,
        req.user!.role
      );
      return res.json({ success: true, audit: result });
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/earnings/summary', '/api/v1/provider/earnings/summary'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const range = strQuery(req.query.range, '7d');
    try {
      const targetId = resolveProviderTargetForEarnings(req);
      const summary = await providerEarningsService.getProviderEarningsSummary(targetId, range);
      return res.json(summary);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.get(
  ['/api/provider/earnings/ledger', '/api/v1/provider/earnings/ledger'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    const limit = intQuery(req.query.limit, 30, 1, 100);
    const offset = intQuery(req.query.offset, 0, 0, 100000);
    const filter = strQuery(req.query.filter, 'all');
    try {
      const targetId = resolveProviderTargetForEarnings(req);
      const ledger = await providerEarningsService.getProviderEarningsLedger(targetId, {
        limit,
        offset,
        filter,
      });
      return res.json(ledger);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

router.post(
  ['/api/provider/earnings/payout-request', '/api/v1/provider/earnings/payout-request'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res: Response) => {
    setNoStore(res);
    try {
      const targetId = resolveProviderTargetForEarnings(req);
      const result = await providerEarningsService.requestProviderPayout(targetId, bodyObj(req));
      return res.status(201).json(result);
    } catch (err) {
      return handleSafetyError(res, err);
    }
  }
);

export default router;
