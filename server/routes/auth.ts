import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';

import { NO_STORE_HEADERS } from '../config.ts';
import { strParam, strQuery } from '../algorithms.ts';
import {
  requireAuth,
  requireUserSelfOrAdmin,
} from '../middleware/rbac.ts';
import {extractRequestToken} from '../middleware/rbac.ts';
import {withConnection as sessionConnection,executeStmt as revoke} from '../db.ts';
import type { AuthRequest } from '../middleware/rbac.ts';
import * as authService from '../services/authService.ts';
import { recordWhatsAppWebhookStatuses } from '../services/whatsappService.ts';
import { attachAuthCookie, clearAuthCookie, signUserToken } from '../utils/authHelpers.ts';
import { sendDbUnavailable } from '../utils/httpErrors.ts';

const router = express.Router();

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: {
    success: false,
    error: 'Too many OTP requests. Please wait 10 minutes before requesting another code.',
  },
});

const authAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  message: {
    success: false,
    error: 'Too many authentication attempts. Please try again in 15 minutes.',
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

function reqMeta(req: Request) {
  return {
    ipAddress: req.ip || 'web-client',
    userAgent: String(req.headers['user-agent'] || 'Map2Medic-Web'),
  };
}

// Public Auth Capabilities (no secrets exposed)
router.get('/api/auth/capabilities', (_req, res) => {
  setNoStore(res);
  return res.json({
    success: true,
    capabilities: authService.getAuthCapabilities(),
  });
});

// Authenticated Current Session Endpoint
router.get('/api/auth/me', requireAuth(), async (req: AuthRequest, res: Response) => {
  try {
    const user = await authService.getCurrentAuthenticatedUser(req.user!.uid);
    if (!user) {
      clearAuthCookie(req, res);
      setNoStore(res);
      return res.status(401).json({ success: false, error: 'Session user no longer exists.' });
    }
    const freshToken = signUserToken({
      uid: String(user.uid || req.user!.uid),
      role: String(user.role || req.user!.role),
      email: user.email || null,
      name: user.name || null,
      providerId: user.provider?.id || req.user!.providerId || null,
      adminRole: req.user!.adminRole || null,
    });
    attachAuthCookie(req, res, freshToken);
    setNoStore(res);
    return res.json({ success: true, user, token: freshToken });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Signup (Patient & Provider ONLY — admin self-assignment blocked)
async function handleSignup(req: Request, res: Response) {
  const payload = bodyObj(req);
  try {
    const result = await authService.signupUser(payload, reqMeta(req));
    setNoStore(res);
    if (result.success && result.token) {
      attachAuthCookie(req, res, String(result.token));
    }
    return res.status(Number(result.httpStatus || 201)).json(result);
  } catch (err) {
    if (err instanceof Error && /^Invalid (date of birth|age)/.test(err.message)) return res.status(400).json({success:false,error:err.message});
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/auth/signup', authAttemptLimiter, handleSignup);
router.post('/api/auth/register', authAttemptLimiter, handleSignup);

// Legacy user sync restricted to verified Firebase ID Token
router.post('/api/users/sync', authAttemptLimiter, async (req, res) => {
  const payload = bodyObj(req);
  if (!payload.idToken) {
    setNoStore(res);
    return res.status(401).json({
      success: false,
      error: 'A verified Firebase idToken is required to sync federated user sessions.',
    });
  }
  try {
    const result = await authService.verifyFirebaseTokenAndSyncUser(
      String(payload.idToken),
      payload.role ? String(payload.role) : null,
      reqMeta(req)
    );
    setNoStore(res);
    if (result.success && result.token) {
      attachAuthCookie(req, res, String(result.token));
    }
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Email or E.164 Mobile Password Login
router.post('/api/auth/login/password', authAttemptLimiter, async (req, res) => {
  const payload = bodyObj(req);
  try {
    const result = await authService.loginWithPassword(
      String(payload.identifier || ''),
      String(payload.password || ''),
      reqMeta(req)
    );
    setNoStore(res);
    if (result.success && result.token) {
      attachAuthCookie(req, res, String(result.token));
    }
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Multi-Channel OTP Request (Email SMTP, Meta WhatsApp Cloud API, Firebase/MSG91 SMS)
async function handleOtpRequest(req: Request, res: Response) {
  const payload = bodyObj(req);
  try {
    const result = await authService.requestOtp(
      String(payload.identifier || ''),
      payload.channel ? String(payload.channel) : undefined
    );
    setNoStore(res);
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.post('/api/auth/otp/request', otpLimiter, handleOtpRequest);
router.post('/api/auth/otp/send', otpLimiter, handleOtpRequest);

// Strict 6-digit OTP Verification (Zero Demo Backdoors)
router.post('/api/auth/otp/verify', authAttemptLimiter, async (req, res) => {
  const payload = bodyObj(req);
  try {
    const result = await authService.verifyOtp(
      String(payload.identifier || ''),
      String(payload.code || ''),
      payload.role ? String(payload.role) : null,
      payload.channel ? String(payload.channel) : null,
      reqMeta(req)
    );
    setNoStore(res);
    if (result.success && result.token) {
      attachAuthCookie(req, res, String(result.token));
    }
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Firebase ID Token Exchange (Google, Apple & Firebase Phone SMS Auth)
router.post('/api/auth/firebase/exchange', authAttemptLimiter, async (req, res) => {
  const payload = bodyObj(req);
  try {
    const result = await authService.verifyFirebaseTokenAndSyncUser(
      String(payload.idToken || ''),
      payload.role ? String(payload.role) : null,
      reqMeta(req)
    );
    setNoStore(res);
    if (result.success && result.token) {
      attachAuthCookie(req, res, String(result.token));
    }
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Forgot & Reset Password (OTP-verified)
router.post('/api/auth/password/forgot', otpLimiter, async (req, res) => {
  const payload = bodyObj(req);
  try {
    const result = await authService.forgotPassword(
      String(payload.identifier || ''),
      payload.channel ? String(payload.channel) : undefined
    );
    setNoStore(res);
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.post('/api/auth/password/reset', authAttemptLimiter, async (req, res) => {
  const payload = bodyObj(req);
  try {
    const result = await authService.resetPasswordWithOtp(
      String(payload.identifier || ''),
      String(payload.code || ''),
      String(payload.newPassword || payload.password || ''),
      payload.channel ? String(payload.channel) : null
    );
    setNoStore(res);
    return res.status(Number(result.httpStatus || 200)).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

// Meta WhatsApp Webhook Verification & Delivery Status Tracking
router.get('/api/auth/whatsapp/webhook', (req: Request, res: Response) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const expectedToken = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();

  if (mode === 'subscribe' && expectedToken && token.length === expectedToken.length) {
    const ok = crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expectedToken));
    if (ok) {
      return res.status(200).send(challenge);
    }
  }
  return res.sendStatus(403);
});

router.post('/api/auth/whatsapp/webhook', async (req: Request, res: Response) => {
  try {
    const statuses = req.body?.entry?.[0]?.changes?.[0]?.value?.statuses;
    if (Array.isArray(statuses)) {
      await recordWhatsAppWebhookStatuses(statuses);
    }
    return res.sendStatus(200);
  } catch {
    return res.sendStatus(200); // Acknowledge Meta webhook safely to avoid retry storms
  }
});

router.post('/api/auth/logout', requireAuth(), async (req: AuthRequest, res: Response) => {
  const enrichedPayload = {userId:req.user!.uid,providerId:req.user!.providerId,...reqMeta(req)};
  try {
    await sessionConnection(c=>revoke(c,'INSERT IGNORE INTO revoked_sessions (digest) VALUES (UNHEX(SHA2(?,256)))',[extractRequestToken(req)]));
    clearAuthCookie(req,res);
    const result = await authService.logoutUser(enrichedPayload);
    clearAuthCookie(req, res);
    setNoStore(res);
    return res.status(200).json(result);
  } catch (err) {
    clearAuthCookie(req, res);
    return sendDbUnavailable(res, err);
  }
});

// Protected Patient Profile & Saved Addresses
async function handleGetPatientProfile(req: AuthRequest, res: Response) {
  const uid =
    req.user?.role === 'admin' && strQuery(req.query.uid)
      ? strQuery(req.query.uid)
      : req.user!.uid;
  const email = req.user?.role === 'admin' ? strQuery(req.query.email) : undefined;
  const phone = req.user?.role === 'admin' ? strQuery(req.query.phone) : undefined;
  try {
    const profile = await authService.getPatientProfile({ email, phone, uid });
    if (!profile) {
      return res.status(404).json({ detail: 'Patient profile not found' });
    }
    return res.json(profile);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/patient/profile', requireAuth(), handleGetPatientProfile);
router.get('/api/users/profile', requireAuth(), handleGetPatientProfile);

async function handleUpdatePatientProfile(req: AuthRequest, res: Response) {
  const payload = bodyObj(req);
  const resolvedTargetUid =
    req.user?.role === 'admin' && (payload.uid || payload.id)
      ? String(payload.uid || payload.id)
      : req.user!.uid;
  try {
    const result = await authService.updatePatientProfile({
      ...payload,
      uid: resolvedTargetUid,
      id: resolvedTargetUid,
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof Error && /^Invalid (date of birth|age)/.test(err.message)) return res.status(400).json({success:false,error:err.message});
    return sendDbUnavailable(res, err);
  }
}

router.put('/api/patient/profile', requireAuth(), handleUpdatePatientProfile);
router.put('/api/users/profile', requireAuth(), handleUpdatePatientProfile);

router.get(
  '/api/users/:uid/addresses',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  async (req, res) => {
    const uid = strParam(req.params.uid);
    try {
      const addrs = await authService.getUserAddresses(uid);
      return res.json(addrs);
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

router.post(
  '/api/users/:uid/addresses',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  async (req, res) => {
    const uid = strParam(req.params.uid);
    const payload = bodyObj(req);
    try {
      const addr = await authService.addUserAddress(uid, payload);
      setNoStore(res);
      return res.status(201).json(addr);
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

async function handleSetPrimaryAddress(req: AuthRequest, res: Response) {
  const uid = strParam(req.params.uid);
  const addressId = strParam(req.params.addressId);
  try {
    const ok = await authService.setDefaultUserAddress(uid, addressId);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Address not found' });
    }
    return res.json({ success: true, isPrimary: true, isDefault: true });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.put(
  '/api/users/:uid/addresses/:addressId/default',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleSetPrimaryAddress
);

router.put(
  '/api/users/:uid/addresses/:addressId/primary',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleSetPrimaryAddress
);

router.patch(
  '/api/users/:uid/addresses/:addressId/primary',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleSetPrimaryAddress
);

router.delete(
  '/api/users/:uid/addresses/:addressId',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  async (req, res) => {
    const uid = strParam(req.params.uid);
    const addressId = strParam(req.params.addressId);
    try {
      const ok = await authService.deleteUserAddress(uid, addressId);
      return res.json({ success: ok });
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

// Protected Patient Family Member Profiles
function resolveTargetFamilyUid(req: AuthRequest): string {
  const paramUid = strParam(req.params.uid);
  if (paramUid) return paramUid;
  const queryUid = strQuery(req.query.uid);
  if (req.user?.role === 'admin' && queryUid) return queryUid;
  return req.user!.uid;
}

async function handleListFamilyMembers(req: AuthRequest, res: Response) {
  const uid = resolveTargetFamilyUid(req);
  try {
    const members = await authService.getFamilyMembers(uid);
    setNoStore(res);
    return res.json({ success: true, familyMembers: members });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

async function handleCreateFamilyMember(req: AuthRequest, res: Response) {
  const uid = resolveTargetFamilyUid(req);
  const payload = bodyObj(req);
  try {
    const member = await authService.createFamilyMember(uid, payload);
    setNoStore(res);
    return res.status(201).json({ success: true, familyMember: member });
  } catch (err) {
    if (err instanceof Error && /required|not found|invalid/i.test(err.message)) {
      setNoStore(res);
      return res.status(400).json({ success: false, error: err.message });
    }
    if ((err as any)?.code === 'FAMILY_RELATIONSHIP_EXISTS') return res.status(409).json({success:false,error:(err as Error).message,code:'FAMILY_RELATIONSHIP_EXISTS'});
    return sendDbUnavailable(res, err);
  }
}

async function handleUpdateFamilyMember(req: AuthRequest, res: Response) {
  const uid = resolveTargetFamilyUid(req);
  const memberId = strParam(req.params.memberId);
  const payload = bodyObj(req);
  try {
    const member = await authService.updateFamilyMember(uid, memberId, payload);
    if (!member) {
      setNoStore(res);
      return res.status(404).json({ success: false, error: 'Family member profile not found' });
    }
    setNoStore(res);
    return res.json({ success: true, familyMember: member });
  } catch (err) {
    if (err instanceof Error && /required|invalid/i.test(err.message)) {
      setNoStore(res);
      return res.status(400).json({ success: false, error: err.message });
    }
    if ((err as any)?.code === 'FAMILY_RELATIONSHIP_EXISTS') return res.status(409).json({success:false,error:(err as Error).message,code:'FAMILY_RELATIONSHIP_EXISTS'});
    return sendDbUnavailable(res, err);
  }
}

async function handleDeleteFamilyMember(req: AuthRequest, res: Response) {
  const uid = resolveTargetFamilyUid(req);
  const memberId = strParam(req.params.memberId);
  try {
    const ok = await authService.deleteFamilyMember(uid, memberId);
    if (!ok) {
      setNoStore(res);
      return res.status(404).json({ success: false, error: 'Family member profile not found' });
    }
    setNoStore(res);
    return res.json({ success: true });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/patient/family-members', requireAuth(), handleListFamilyMembers);
router.post('/api/patient/family-members', requireAuth(), handleCreateFamilyMember);
router.put('/api/patient/family-members/:memberId', requireAuth(), handleUpdateFamilyMember);
router.delete('/api/patient/family-members/:memberId', requireAuth(), handleDeleteFamilyMember);

router.get(
  '/api/users/:uid/family-members',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleListFamilyMembers
);
router.post(
  '/api/users/:uid/family-members',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleCreateFamilyMember
);
router.put(
  '/api/users/:uid/family-members/:memberId',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleUpdateFamilyMember
);
router.delete(
  '/api/users/:uid/family-members/:memberId',
  requireAuth(),
  requireUserSelfOrAdmin((req) => strParam(req.params.uid)),
  handleDeleteFamilyMember
);

export default router;
