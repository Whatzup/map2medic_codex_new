import {changeSafety,setDuty,dutyRoster} from '../services/safetyOperations.ts';
import {listCases,caseTimeline,updateCase} from '../services/support.ts';
import {jobHealth} from '../services/jobs.ts';
import {operations} from '../services/operations.ts';
import {refund,refundUnlinked,remit} from '../services/finance.ts';
import {gateway} from '../services/razorpay.ts';
import {withTransaction,queryOne} from '../db.ts';
import {writeAdminAuditLog} from '../services/adminAuth.ts';
import {acknowledgeSafety,resolveSafety} from '../services/notificationService.ts';
import {extractRequestToken} from '../middleware/rbac.ts';
import {executeStmt, queryAll, withConnection} from '../db.ts';
import express from 'express';
import rateLimit from 'express-rate-limit';
import type { NextFunction, Request, Response } from 'express';

import { NO_STORE_HEADERS } from '../config.ts';
import { intQuery, strParam, strQuery } from '../algorithms.ts';
import {
  HttpError,
  bootstrapFirstAdmin,
  disable2faForAdmin,
  enable2faForAdmin,
  getBootstrapStatus,
  loginAdminCredentials,
  requestAdminEmailOtp,
  requireAdminAuth,
  requireAdminRole,
  requirePermission,
  setup2faForAdmin,
  verifyAdmin2faChallenge,
  verifyAdminEmailOtp,
} from '../services/adminAuth.ts';
import type { AdminRequest } from '../services/adminAuth.ts';
import * as adminService from '../services/adminService.ts';
import { attachAuthCookie, clearAuthCookie } from '../utils/authHelpers.ts';

const router = express.Router();

const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: {
    success: false,
    error: 'Too many administrator authentication attempts. Please wait 15 minutes.',
  },
});

const adminOtpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: {
    success: false,
    error: 'Too many administrator OTP requests. Please wait 10 minutes.',
  },
});

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

function bodyObj(req: Request): Record<string, any> {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

function asyncHandler(
  fn: (req: AdminRequest, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AdminRequest, res, next)).catch((err) => {
      if (err instanceof HttpError) {
        setNoStore(res);
        return res.status(err.statusCode).json({
          success: false,
          detail: err.message,
          error: err.message,
        });
      }
      return next(err);
    });
  };
}

// ---------------------------------------------------------------------------
// Admin Auth, First-Run Bootstrap, Email OTP & TOTP 2FA
// ---------------------------------------------------------------------------

router.get(
  '/auth/bootstrap-status',
  asyncHandler(async (_req, res) => {
    const status = await getBootstrapStatus();
    setNoStore(res);
    return res.status(200).json(status);
  })
);

router.post(
  '/auth/bootstrap',
  adminAuthLimiter,
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await bootstrapFirstAdmin({
      name: String(payload.name || ''),
      email: String(payload.email || ''),
      password: String(payload.password || ''),
      passcode: payload.passcode ? String(payload.passcode) : null,
      enable2fa: Boolean(payload.enable2fa),
      ipAddress: req.ip || 'unknown',
      userAgent: String(req.headers['user-agent'] || ''),
    });
    if (result.accessToken) {
      attachAuthCookie(req, res, String(result.accessToken));
    }
    setNoStore(res);
    return res.status(201).json(result);
  })
);

router.post(
  '/auth/login',
  adminAuthLimiter,
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await loginAdminCredentials({
      email: String(payload.identifier || payload.username || payload.email || ''),
      password: String(payload.password || ''),
      ipAddress: req.ip || 'unknown',
      userAgent: String(req.headers['user-agent'] || ''),
    });
    if (result.accessToken) {
      attachAuthCookie(req, res, String(result.accessToken));
    }
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/auth/otp/request',
  adminOtpLimiter,
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await requestAdminEmailOtp(String(payload.email || payload.identifier || ''));
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/auth/otp/verify',
  adminAuthLimiter,
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await verifyAdminEmailOtp({
      email: String(payload.email || payload.identifier || ''),
      code: String(payload.code || ''),
      ipAddress: req.ip || 'unknown',
      userAgent: String(req.headers['user-agent'] || ''),
    });
    if (result.accessToken) {
      attachAuthCookie(req, res, String(result.accessToken));
    }
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/auth/2fa/verify',
  adminAuthLimiter,
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await verifyAdmin2faChallenge({
      challengeToken: String(payload.challengeToken || ''),
      code: String(payload.code || ''),
      ipAddress: req.ip || 'unknown',
      userAgent: String(req.headers['user-agent'] || ''),
    });
    if (result.accessToken) {
      attachAuthCookie(req, res, String(result.accessToken));
    }
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post('/auth/logout', requireAdminAuth(), asyncHandler(async (req, res) => {
  setNoStore(res);
  const token = extractRequestToken(req);
  if (token) {
    await withConnection(conn => executeStmt(conn,
      'INSERT IGNORE INTO revoked_sessions (digest) VALUES (UNHEX(SHA2(?,256)))', [token]));
  }
  clearAuthCookie(req, res);
  return res.status(200).json({success:true});
}));

router.get(
  '/auth/me',
  requireAdminAuth(),
  asyncHandler(async (req, res) => {
    const admin = req.admin!;
    setNoStore(res);
    return res.status(200).json({
      uid: admin.uid,
      email: admin.email,
      name: admin.name,
      adminRole: admin.adminRole,
      is2faEnabled: admin.is2faEnabled,
      permissions: Array.from(admin.permissions).sort(),
    });
  })
);

router.post(
  '/auth/2fa/setup',
  requireAdminAuth(),
  asyncHandler(async (req, res) => {
    const result = await setup2faForAdmin(req.admin!);
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/auth/2fa/enable',
  requireAdminAuth(),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await enable2faForAdmin(req.admin!, String(payload.code || ''));
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/auth/2fa/disable',
  requireAdminAuth(),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await disable2faForAdmin(req.admin!, String(payload.code || ''));
    setNoStore(res);
    return res.status(200).json(result);
  })
);

// ---------------------------------------------------------------------------
// Overview Metrics & Operational Queue
// ---------------------------------------------------------------------------

router.get(
  '/overview/metrics',
  requirePermission('overview', 'read'),
  asyncHandler(async (_req, res) => {
    const data = await adminService.getOverviewMetrics();
    setNoStore(res);
    return res.status(200).json(data);
  })
);

// ---------------------------------------------------------------------------
// Provider Verification & Bank/PAN KYC
// ---------------------------------------------------------------------------

router.get(
  '/providers/verification-queue',
  requirePermission('providers', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.listProvidersForVerification({
      statusFilter: strQuery(req.query.status, 'all'),
      search: strQuery(req.query.search, ''),
      page: intQuery(req.query.page, 1, 1, 10000),
      limit: intQuery(req.query.limit, 20, 1, 100),
    });
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.post(
  '/providers/:providerId/verify',
  requirePermission('providers', 'verify'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.verifyProviderAccount({
      admin: req.admin!,
      providerId: strParam(req.params.providerId),
      verificationStatus: String(payload.verificationStatus || payload.status || ''),
      rejectionReason: payload.rejectionReason ? String(payload.rejectionReason) : null,
      licenseExpiresAt: payload.licenseExpiresAt ? String(payload.licenseExpiresAt) : null,
      commissionRatePct:
        payload.commissionRatePct !== undefined && payload.commissionRatePct !== null
          ? Number(payload.commissionRatePct)
          : null,
      notes: payload.notes ? String(payload.notes) : null,
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.patch(
  '/providers/:providerId/documents/:docId',
  requirePermission('providers', 'verify'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.verifyProviderDocumentAdmin({
      admin: req.admin!,
      providerId: strParam(req.params.providerId),
      docId: strParam(req.params.docId),
      status: String(payload.status || ''),
      rejectionReason: payload.rejectionReason ? String(payload.rejectionReason) : null,
      documentExpiryDate: payload.documentExpiryDate ? String(payload.documentExpiryDate) : null,
      reviewNotes: payload.reviewNotes ? String(payload.reviewNotes) : null,
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/providers/:providerId/verify-bank',
  requirePermission('providers', 'verify'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.upsertAndVerifyProviderBank({
      admin: req.admin!,
      providerId: strParam(req.params.providerId),
      accountHolderName: String(payload.accountHolderName || ''),
      accountNumber: payload.accountNumber ? String(payload.accountNumber) : null,
      ifscCode: String(payload.ifscCode || ''),
      upiId: payload.upiId ? String(payload.upiId) : null,
      panNumber: String(payload.panNumber || ''),
      pennyDropStatus: String(payload.pennyDropStatus || 'verified'),
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

// ---------------------------------------------------------------------------
// Live Bookings & Visit Inspector
// ---------------------------------------------------------------------------

router.get(
  '/bookings',
  requirePermission('bookings', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.listAdminBookings({
      bucket: strQuery(req.query.bucket, 'all'),
      search: strQuery(req.query.search, ''),
      page: intQuery(req.query.page, 1, 1, 10000),
      limit: intQuery(req.query.limit, 20, 1, 100),
    });
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.get(
  '/bookings/:bookingId/timeline',
  requirePermission('bookings', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.getAdminBookingTimeline(
      req.admin!,
      strParam(req.params.bookingId)
    );
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.post(
  '/bookings/:bookingId/reassign',
  requirePermission('bookings', 'write'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.reassignBookingProviderAdmin({
      admin: req.admin!,
      bookingId: strParam(req.params.bookingId),
      providerId: payload.providerId ? String(payload.providerId) : null,
      mode: String(payload.mode || 'MANUAL'),
      reason: String(payload.reason || 'Admin operational reassignment'),
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.patch(
  '/bookings/:bookingId/override-status',
  requirePermission('bookings', 'override'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.overrideBookingStatusAdmin({
      admin: req.admin!,
      bookingId: strParam(req.params.bookingId),
      newStatus: String(payload.status || ''),
      reason: String(payload.reason || ''),
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

// ---------------------------------------------------------------------------
// Users & Admin Staff RBAC
// ---------------------------------------------------------------------------

router.get(
  '/users',
  requirePermission('users', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.listAdminUsers({
      roleFilter: strQuery(req.query.role, 'all'),
      statusFilter: strQuery(req.query.status, 'all'),
      search: strQuery(req.query.search, ''),
      page: intQuery(req.query.page, 1, 1, 10000),
      limit: intQuery(req.query.limit, 20, 1, 100),
    });
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.patch(
  '/users/:uid/status',
  requirePermission('users', 'write'),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.updateUserAccountStatus({
      admin: req.admin!,
      targetUid: strParam(req.params.uid),
      accountStatus: String(payload.accountStatus || ''),
      reason: payload.reason ? String(payload.reason) : null,
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.post(
  '/staff',
  requireAdminRole(['super_admin']),
  asyncHandler(async (req, res) => {
    const payload = bodyObj(req);
    const result = await adminService.createOrUpdateAdminStaff({
      admin: req.admin!,
      name: String(payload.name || ''),
      email: String(payload.email || ''),
      adminRole: String(payload.adminRole || ''),
      password: payload.password ? String(payload.password) : null,
    });
    setNoStore(res);
    return res.status(200).json(result);
  })
);

// ---------------------------------------------------------------------------
// Catalog & Pricing
// ---------------------------------------------------------------------------

router.get(
  '/catalog/services',
  requirePermission('catalog', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.listAdminCatalog({
      category: strQuery(req.query.category, 'all'),
      search: strQuery(req.query.search, ''),
      page: intQuery(req.query.page, 1, 1, 10000),
      limit: intQuery(req.query.limit, 50, 1, 100),
    });
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.post(
  '/catalog/services',
  requirePermission('catalog', 'write'),
  asyncHandler(async (req, res) => {
    const result = await adminService.createAdminService(req.admin!, bodyObj(req));
    setNoStore(res);
    return res.status(201).json(result);
  })
);

router.patch(
  '/catalog/services/:serviceId',
  requirePermission('catalog', 'write'),
  asyncHandler(async (req, res) => {
    const result = await adminService.updateAdminService(
      req.admin!,
      strParam(req.params.serviceId),
      bodyObj(req)
    );
    setNoStore(res);
    return res.status(200).json(result);
  })
);

router.delete(
  '/catalog/services/:serviceId',
  requirePermission('catalog', 'write'),
  asyncHandler(async (req, res) => {
    const result = await adminService.deleteAdminService(req.admin!, strParam(req.params.serviceId));
    setNoStore(res);
    return res.status(200).json(result);
  })
);

// ---------------------------------------------------------------------------
// Audit Logs
// ---------------------------------------------------------------------------

router.get(
  '/audit-logs',
  requirePermission('audit_logs', 'read'),
  asyncHandler(async (req, res) => {
    const data = await adminService.listAdminAuditLogs({
      targetType: strQuery(req.query.targetType, 'all'),
      actionFilter: strQuery(req.query.action, ''),
      search: strQuery(req.query.search, ''),
      page: intQuery(req.query.page, 1, 1, 10000),
      limit: intQuery(req.query.limit, 30, 1, 100),
    });
    setNoStore(res);
    return res.status(200).json(data);
  })
);

router.get('/safety/roster',requirePermission('bookings','write'),asyncHandler(async(_req,res)=>{setNoStore(res);return res.json({items:await dutyRoster()});}));
router.post('/safety/roster',requireAdminRole(['super_admin']),asyncHandler(async(req,res)=>res.json(await setDuty(req.admin!,bodyObj(req)))));
router.patch('/safety/escalations/:id',requirePermission('bookings','write'),asyncHandler(async(req,res)=>res.json(await changeSafety(Number(req.params.id),req.admin!,bodyObj(req)))));
router.get('/support/cases',requirePermission('bookings','write'),asyncHandler(async(_req,res)=>{setNoStore(res);return res.json({items:await listCases(null)});}));
router.get('/support/cases/:id',requirePermission('bookings','write'),asyncHandler(async(req,res)=>{setNoStore(res);return res.json(await caseTimeline(String(req.params.id),null));}));
router.patch('/support/cases/:id',requirePermission('bookings','write'),asyncHandler(async(req,res)=>res.json(await updateCase(String(req.params.id),req.admin!.uid,bodyObj(req)))));
router.get('/operations/jobs',requireAdminRole(['super_admin']),asyncHandler(async(_req,res)=>{setNoStore(res);return res.json({items:await jobHealth()});}));
router.get('/operations',requireAdminRole(['super_admin']),asyncHandler(async(_req,res)=>{
  setNoStore(res);
  return res.json(await operations());
}));
router.post('/payments/refunds',requirePermission('payouts','approve'),asyncHandler(async(req,res)=>{
  setNoStore(res);
  const body=bodyObj(req);
  return res.json(await (body.receipt?refundUnlinked(body as any,req.admin!):refund(body as any,req.admin!)));
}));
router.post('/payments/remittances',requirePermission('payouts','approve'),asyncHandler(async(req,res)=>{
  setNoStore(res);
  return res.json(await remit(req.body ?? {},req.admin!));
}));
router.get('/payments/checkout-refunds',requirePermission('payouts','approve'),asyncHandler(async(req,res)=>{
  setNoStore(res);
  const after=String(req.query.after??'');
  if(after&&!/^[a-zA-Z0-9_-]{1,40}$/.test(after))throw new HttpError(400,'Invalid cursor');
  const rows=await withConnection(c=>queryAll(c,'SELECT * FROM checkout_refunds WHERE reference_id>? ORDER BY reference_id LIMIT 101',[after]));
  return res.json({items:rows.slice(0,100),nextCursor:rows.length>100?rows[99].reference_id:null});
}));
router.get('/payments/actions',requirePermission('payouts','approve'),asyncHandler(async(req,res)=>{
  setNoStore(res);
  const after=String(req.query.after??'');
  if(after&&!/^[a-zA-Z0-9_-]{1,64}$/.test(after)) throw new HttpError(400,'Invalid cursor');
  const rows=await withConnection(c=>queryAll(c,`SELECT reference_id,booking_id,kind,amount_paise,state,
    gateway_ref,reason,created_at FROM finance_actions WHERE reference_id>? ORDER BY reference_id LIMIT 101`,[after]));
  return res.json({items:rows.slice(0,100).map(row=>({...row,amount_paise:Number(row.amount_paise)})),
    nextCursor:rows.length>100?rows[99].reference_id:null});
}));
router.get(
  '/payments/reconciliation' ,
  requirePermission('payouts', 'approve'),
  asyncHandler(async (req, res) => {
    setNoStore(res);
    const after=String(req.query.after ?? '');
    if(after && !/^[a-zA-Z0-9_-]{1,36}$/.test(after)) throw new HttpError(400,'Invalid cursor');
    const items = await withConnection(conn => queryAll(conn, `
      SELECT c.receipt,c.gateway_order,c.payment_id,c.amount_paise,c.booking_id,c.created_at,
        CASE WHEN c.payment_id IS NULL THEN 'uncertain_order'
             WHEN b.id IS NULL THEN 'unlinked_capture'
             WHEN b.payment_status = 'refund_pending' THEN 'refund_pending'
             ELSE 'unassigned_visit' END AS reason
      FROM checkout_intents c LEFT JOIN bookings b ON b.id = CONVERT(c.booking_id USING utf8mb4) COLLATE utf8mb4_unicode_ci
      WHERE c.package_id IS NULL AND c.receipt>? AND ((c.gateway_order IS NULL AND c.created_at < NOW()-INTERVAL 1 MINUTE)
        OR (c.payment_id IS NOT NULL AND
        (b.id IS NULL OR b.payment_status = 'refund_pending'
         OR (b.payment_status = 'paid' AND b.status = 'no_provider_available'))))
      ORDER BY c.receipt LIMIT 101`, [after]));
    return res.json({items: items.slice(0,100), hasMore: items.length > 100,
      nextCursor:items.length>100?items[99].receipt:null});
  })
);

// Recover a lost order response without making another charge or trusting submitted amounts.
router.post('/payments/reconcile-order',requirePermission('payouts','approve'),asyncHandler(async(req,res)=>{
  const {receipt,orderId}=bodyObj(req);
  if(typeof receipt!=='string'||!/^[a-f0-9-]{36}$/.test(receipt)||typeof orderId!=='string'||!/^order_\w{1,80}$/.test(orderId))
    throw new HttpError(400,'Invalid order reference');
  const verified=await gateway('orders/'+orderId);
  if(verified.id!==orderId||verified.receipt!==receipt||verified.currency!=='INR')
    throw new HttpError(409,'Gateway did not confirm this receipt');
  await withTransaction(async c=>{
    const row=await queryOne(c,'SELECT * FROM checkout_intents WHERE receipt=? FOR UPDATE',[receipt]);
    if(Number(row?.is_mock))throw new HttpError(409,'Mock checkouts cannot be reconciled against a real gateway');
    if(!row||Number(row.amount_paise)!==verified.amount||row.booking_id||row.payment_id||
      (row.gateway_order && row.gateway_order!==orderId)) throw new HttpError(409,'Order mismatch');
    if(row.gateway_order===orderId) return;
    await executeStmt(c,'UPDATE checkout_intents SET gateway_order=? WHERE receipt=?',[orderId,receipt]);
    await executeStmt(c,"UPDATE checkout_reservations SET state='READY' WHERE receipt=?",[receipt]);
    await writeAdminAuditLog(c,{admin:req.admin!,action:'ORDER_RECONCILED',targetType:'checkout',
      targetId:receipt,beforeState:{gatewayOrder:null},afterState:{gatewayOrder:orderId},reason:'Gateway receipt verified'});
  });
  return res.json({success:true});
}));

router.get('/safety/escalations', requirePermission('bookings','write'), asyncHandler(async (req,res)=>{
  setNoStore(res);
  const items=await withConnection(c=>queryAll(c,`SELECT e.id,e.booking_id,e.provider_id,e.severity,
    e.escalation_type,e.status,e.assigned_admin_or_doctor,e.created_at,e.latitude,e.longitude,d.notified_at,d.attempts
    FROM visit_escalations e LEFT JOIN safety_delivery d ON d.escalation_id=e.id
    WHERE e.status IN ('OPEN','ACKNOWLEDGED') ORDER BY FIELD(e.severity,'CRITICAL','URGENT','ROUTINE'),e.id`,[]));
  return res.json({items:items.map(item=>({...item,canResolve:req.admin!.adminRole==='super_admin' ||
    item.assigned_admin_or_doctor===req.admin!.uid}))});
}));
router.post('/safety/escalations/:id/resolve', requirePermission('bookings','write'), asyncHandler(async (req,res)=>{
  const id=Number(req.params.id);
  if (!Number.isSafeInteger(id)||id<1) throw new HttpError(400,'Invalid escalation');
  await resolveSafety(id,req.admin!.uid,req.admin!.adminRole==='super_admin',bodyObj(req).note);
  return res.json({success:true});
}));
router.post('/safety/escalations/:id/acknowledge', requirePermission('bookings','write'), asyncHandler(async (req,res)=>{
  const id=Number(req.params.id);
  if (!Number.isSafeInteger(id)||id<1) throw new HttpError(400,'Invalid escalation');
  await acknowledgeSafety(id,req.admin!.uid,req.admin!.adminRole==='super_admin');
  return res.json({success:true});
}));

router.patch('/providers/:providerId/skills/:skillId/review',requirePermission('providers','verify'),
  asyncHandler(async (req,res)=>{
    const {verified,proficiency,reason}=bodyObj(req);
    if(typeof verified!=='boolean'||!['junior','experienced','specialist'].includes(proficiency)||
      typeof reason!=='string'||!reason.trim()) throw new HttpError(400,'Review decision, proficiency and reason required');
    const ids=[strParam(req.params.providerId),strParam(req.params.skillId)];
    await withTransaction(async conn=>{
      const skill=await queryOne(conn,'SELECT * FROM provider_skills WHERE provider_id=? AND skill_id=? FOR UPDATE',ids);
      if(!skill) throw new HttpError(404,'Skill request unavailable');
      await executeStmt(conn,`UPDATE provider_skills SET is_verified=?,proficiency_level=?,verified_at=IF(?,NOW(),NULL)
        WHERE provider_id=? AND skill_id=?`,[verified,proficiency,verified,...ids]);
      await writeAdminAuditLog(conn,{admin:req.admin!,action:'SKILL_REVIEW',targetType:'provider',targetId:ids[0],
        beforeState:skill,afterState:{skillId:ids[1],verified,proficiency},reason});
    });
    return res.json({success:true});
  }));
export default router;
