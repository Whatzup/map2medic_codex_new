import {writeDocument} from '../services/documentStorage.ts';
import {publicProvider} from '../services/responsePolicy.ts';
import {requirePermission} from '../services/adminAuth.ts';
import {matchesFile} from '../services/privateFiles.ts';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';

import { UPLOADS_ROOT, NO_STORE_HEADERS } from '../config.ts';
import { withConnection } from '../db.ts';
import { strParam, strQuery } from '../algorithms.ts';
import { requireProviderSelfOrAdmin, requireRole } from '../middleware/rbac.ts';
import type { AuthRequest } from '../middleware/rbac.ts';
import { HttpError } from '../services/adminAuth.ts';
import * as catalogService from '../services/catalogService.ts';
import * as dispatchService from '../services/dispatchService.ts';
import * as providerCompliance from '../services/providerComplianceService.ts';
import { sendDbUnavailable } from '../utils/httpErrors.ts';

const CREDENTIAL_UPLOAD_DIR = path.resolve(UPLOADS_ROOT, 'credentials');
fs.mkdirSync(CREDENTIAL_UPLOAD_DIR, { recursive: true });
const MAX_CREDENTIAL_BYTES = 5 * 1024 * 1024;
const ALLOWED_CRED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const ALLOWED_CRED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const credUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CREDENTIAL_BYTES },
});

const router = express.Router();

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

function bodyObj(req: Request): Record<string, any> {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

async function handleListServices(_req: Request, res: Response) {
  setNoStore(res);
  try {
    const services = await catalogService.getAllServices();
    return res.json(services);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/services', handleListServices);
router.get('/api/v1/services', handleListServices);

async function handleGetService(req: Request, res: Response) {
  setNoStore(res);
  const serviceId = strParam(req.params.serviceId);
  try {
    const service = await catalogService.getServiceById(serviceId);
    if (!service) {
      return res.status(404).json({ success: false, error: 'Service not found' });
    }
    return res.json(service);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/services/:serviceId', handleGetService);
router.get('/api/v1/services/:serviceId', handleGetService);

router.post('/api/services', requireRole(['admin']), async (req, res) => {
  try {
    const created = await catalogService.insertService(bodyObj(req));
    setNoStore(res);
    return res.status(201).json(created);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.put('/api/services/:serviceId/pricing', requireRole(['admin']), async (req, res) => {
  const serviceId = strParam(req.params.serviceId);
  const payload = bodyObj(req);
  try {
    const updated = await catalogService.updateServiceRate(
      serviceId,
      Number(payload.price || 0),
      payload.baseAmountLabel ? String(payload.baseAmountLabel) : null
    );
    setNoStore(res);
    return res.status(200).json(updated);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.delete('/api/services/:serviceId', requireRole(['admin']), async (req, res) => {
  const serviceId = strParam(req.params.serviceId);
  try {
    const result = await catalogService.deleteService(serviceId);
    setNoStore(res);
    return res.status(200).json(result);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

async function handleListCategories(_req: Request, res: Response) {
  setNoStore(res);
  try {
    const categories = await catalogService.getAllCategories();
    return res.json(categories);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
}

router.get('/api/categories', handleListCategories);
router.get('/api/v1/categories', handleListCategories);

router.get('/api/v1/care-durations', async (_req, res) => {
  setNoStore(res);
  try {
    const durations = await catalogService.getAllCareDurations();
    return res.json(durations);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.get('/api/stats', async (_req, res) => {
  setNoStore(res);
  try {
    const stats = await catalogService.getDatabaseStats();
    return res.json(stats);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.get('/api/providers/best-available', async (_req, res) => {
  try {
    const best = await catalogService.getBestAvailableProvider();
    return res.json(publicProvider(best));
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.get('/api/providers', async (req, res) => {
  setNoStore(res);
  const availableOnly = strQuery(req.query.availableOnly, 'false').toLowerCase() === 'true';
  try {
    const providers = await catalogService.getAllProviders(availableOnly);
    return res.json(providers.map(publicProvider));
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.get('/api/v1/specialists', async (req, res) => {
  setNoStore(res);
  void dispatchService.processExpiredDispatches(3000);
  const rawServiceIds = strQuery(req.query.serviceIds);
  const serviceIds = rawServiceIds
    ? rawServiceIds
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const rawLat = strQuery(req.query.patientLat);
  const rawLng = strQuery(req.query.patientLng);
  const patientLat = rawLat !== '' && Number.isFinite(Number(rawLat)) ? Number(rawLat) : null;
  const patientLng = rawLng !== '' && Number.isFinite(Number(rawLng)) ? Number(rawLng) : null;
  try {
    const specialists = await withConnection(async (conn) => {
      const resolvedLat = patientLat;
      const resolvedLng = patientLng;
      return dispatchService.queryEligibleProvidersInDb(
        conn,
        serviceIds,
        resolvedLat,
        resolvedLng,
        [],
        'choose'
      );
    });
    const providersList = Array.isArray(specialists) ? specialists : [];
    return res.json({ providers: providersList.map(publicProvider), count: providersList.length });
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

function resolveSelfProviderTarget(req: AuthRequest): string {
  if (req.user?.role === 'admin') {
    const queryPid = strQuery(req.query.providerId);
    if (queryPid) return queryPid;
  }
  return req.user?.providerId || req.user?.uid || '';
}

function handleComplianceError(res: Response, err: unknown) {
  if (err instanceof HttpError) {
    setNoStore(res);
    return res.status(err.statusCode).json({
      success: false,
      error: err.message,
      detail: err.message,
    });
  }
  return sendDbUnavailable(res, err);
}

router.get(
  '/api/provider/profile/overview',
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const overview = await providerCompliance.getProviderProfileOverview(targetId);
      return res.json({ success: true, overview });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.get(
  '/api/provider/credentials',
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const result = await providerCompliance.getProviderCredentials(targetId);
      return res.json({ success: true, ...result });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.put(
  '/api/provider/credentials',
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const result = await providerCompliance.upsertProviderCredentials(targetId, bodyObj(req));
      return res.json({ success: true, ...result });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.post(
  '/api/provider/credentials/upload',
  requireRole(['provider', 'admin']),
  (req, res, next) => {
    credUpload.single('file')(req, res, (err: any) => {
      if (err) {
        setNoStore(res);
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ success: false, error: 'File size exceeds 5 MB limit.' });
        }
        return res.status(400).json({ success: false, error: err?.message || 'File upload failed.' });
      }
      return next();
    });
  },
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Please attach a credential file (PDF, JPG, or PNG).' });
      }
      const origName = path.basename(file.originalname || 'credential.pdf');
      const ext = path.extname(origName).toLowerCase();
      if (!ALLOWED_CRED_EXTS.has(ext) || (file.mimetype && !ALLOWED_CRED_MIMES.has(file.mimetype.toLowerCase()))) {
        return res.status(400).json({
          success: false,
          error: 'Invalid file type. Only PDF, JPG, and PNG files are allowed.',
        });
      }
      if (file.buffer.length > MAX_CREDENTIAL_BYTES) {
        return res.status(400).json({ success: false, error: 'File size exceeds 5 MB limit.' });
      }

      const body = bodyObj(req);
      const rawDocType = String(body.doc_type || body.docType || '').trim().toLowerCase();
      if (!['license', 'gov_id', 'police_verification'].includes(rawDocType)) {
        return res.status(400).json({
          success: false,
          error: "doc_type must be 'license', 'gov_id', or 'police_verification'.",
        });
      }

      const targetId = resolveSelfProviderTarget(req);
      if(!matchesFile(file.buffer,ext)) return res.status(400).json({error:'File content does not match its extension'});
      const savedFilename = crypto.randomBytes(24).toString('hex')+ext;
      const targetPath = path.resolve(CREDENTIAL_UPLOAD_DIR, savedFilename);
      if (!targetPath.startsWith(CREDENTIAL_UPLOAD_DIR + path.sep)) {
        return res.status(400).json({ success: false, error: 'Invalid upload file path.' });
      }
      await writeDocument(targetPath,file.buffer);
      const fileUrl = `/uploads/credentials/${savedFilename}`;

      const result = await providerCompliance.recordCredentialDocumentUpload({
        providerOrUserId: targetId,
        docType: rawDocType as providerCompliance.CredentialDocType,
        fileUrl,
        fileName: origName,
      }).catch(async e=>{await fs.promises.unlink(targetPath).catch(()=>{});throw e});
      return res.status(201).json({ success: true, ...result });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.patch(
  '/api/provider/status',
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    const payload = bodyObj(req);
    const nextAvail =
      typeof payload.isAvailable === 'boolean'
        ? payload.isAvailable
        : typeof payload.is_available === 'boolean'
        ? payload.is_available
        : String(payload.status || '').toUpperCase() === 'ONLINE';
    try {
      const targetId = resolveSelfProviderTarget(req);
      const updated = await providerCompliance.setProviderDutyStatus(targetId, nextAvail);
      return res.json(updated);
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.get(
  [
    '/api/provider/bank-account',
    '/api/provider/bank-details',
    '/api/v1/provider/bank-details',
  ],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const bankAccount = await providerCompliance.getProviderBankDetails(targetId);
      return res.json({ success: true, bankAccount });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.put(
  [
    '/api/provider/bank-account',
    '/api/provider/bank-details',
    '/api/v1/provider/bank-details',
  ],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const bankAccount = await providerCompliance.upsertProviderBankDetails(targetId, bodyObj(req));
      return res.json({ success: true, bankAccount });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.get(
  ['/api/provider/availability-settings', '/api/v1/provider/availability-settings'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const settings = await providerCompliance.getProviderAvailabilitySettings(targetId);
      return res.json({ success: true, settings });
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.put(
  ['/api/provider/availability-settings', '/api/v1/provider/availability-settings'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    try {
      const targetId = resolveSelfProviderTarget(req);
      const result = await providerCompliance.updateProviderAvailabilitySettings(targetId, bodyObj(req));
      return res.json(result);
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.patch(
  ['/api/provider/pause-toggle', '/api/v1/provider/pause-toggle'],
  requireRole(['provider', 'admin']),
  async (req: AuthRequest, res) => {
    setNoStore(res);
    const payload = bodyObj(req);
    const rawPause = payload.pauseNewRequests ?? payload.pause_new_requests ?? payload.pause;
    if (typeof rawPause !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: 'pause_new_requests boolean is required.',
      });
    }
    try {
      const targetId = resolveSelfProviderTarget(req);
      const result = await providerCompliance.toggleProviderPauseRequests(targetId, rawPause);
      return res.json(result);
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.patch(
  '/api/providers/:providerId/availability',
  requireRole(['provider', 'admin']),
  requireProviderSelfOrAdmin((req) => strParam(req.params.providerId)),
  async (req, res) => {
    setNoStore(res);
    const providerId = strParam(req.params.providerId);
    const payload = bodyObj(req);
    try {
      const updated = await catalogService.toggleProviderAvailability(
        providerId,
        Boolean(payload.isAvailable)
      );
      return res.json(updated);
    } catch (err) {
      return handleComplianceError(res, err);
    }
  }
);

router.patch('/api/provider-documents/:docId/verify', requirePermission('providers','verify'), async (req, res) => {
  const docId = strParam(req.params.docId);
  const payload = bodyObj(req);
  try {
    const updated = await catalogService.updateDocumentStatus(
      docId,
      String(payload.status || 'verified'),
      payload.rejectionReason ? String(payload.rejectionReason) : null
    );
    return res.json(updated);
  } catch (err) {
    return sendDbUnavailable(res, err);
  }
});

router.patch(
  '/api/providers/:providerId/profile',
  requireRole(['provider', 'admin']),
  requireProviderSelfOrAdmin((req) => strParam(req.params.providerId)),
  async (req, res) => {
    const providerId = strParam(req.params.providerId);
    try {
      const updated = await catalogService.updateProviderProfile(providerId, bodyObj(req));
      return res.json({ success: true, provider: updated });
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

router.patch(
  '/api/provider/skills',
  requireRole(['provider', 'admin']),
  requireProviderSelfOrAdmin((req) => String((req.body && req.body.providerId) || '')),
  async (req, res) => {
    const payload = bodyObj(req);
    try {
      const targetBadges = payload.badges || payload.skills || [];
      const updated = await catalogService.updateProviderProfile(
        String(payload.providerId || ''),
        { badges: targetBadges }
      );
      return res.json({ success: true, provider: updated });
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

router.patch(
  '/api/providers/:providerId/skills',
  requireRole(['provider', 'admin']),
  requireProviderSelfOrAdmin((req) => strParam(req.params.providerId)),
  async (req, res) => {
    const providerId = strParam(req.params.providerId);
    const payload = bodyObj(req);
    try {
      const targetBadges = payload.badges || payload.skills || [];
      const updated = await catalogService.updateProviderProfile(providerId, {
        badges: targetBadges,
      });
      return res.json({ success: true, provider: updated });
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

router.post(
  '/api/providers/:providerId/documents',
  requireRole(['provider', 'admin']),
  requireProviderSelfOrAdmin((req) => strParam(req.params.providerId)),
  async (req, res) => {
    const providerId = strParam(req.params.providerId);
    const payload = bodyObj(req);
    try {
      const doc = await catalogService.addProviderDocument(
        providerId,
        String(payload.docType || 'Medical License'),
        String(payload.fileName || 'Credential_Document.pdf')
      );
      return res.status(201).json({ success: true, document: doc });
    } catch (err) {
      return sendDbUnavailable(res, err);
    }
  }
);

export default router;
