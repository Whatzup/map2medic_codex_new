import {promoteQueuedFollowupInConn} from './bookingService.ts';
import crypto from 'crypto';
import {
  executeStmt,
  num,
  queryAll,
  queryOne,
  safeIsoUtc,
  safeJsonParse,
  withConnection,
  withTransaction,
} from '../db.ts';
import type { DbRow } from '../db.ts';
import { emitRealtimeEvent } from '../realtime.ts';
import {
  ADMIN_ROLES,
  HttpError,
  getJwtSecret,
  hashPassword,
  writeAdminAuditLog,
} from './adminAuth.ts';
import type { AdminPrincipal } from './adminAuth.ts';
import { ensureAdminSchema } from './adminSchema.ts';
import { extractDoctorAndNotes, extractFileUrlAndName } from './catalogService.ts';
import { dispatchNextProviderForVisitInDb } from './dispatchService.ts';

const VALID_PROVIDER_VERIFICATION_STATUSES = new Set([
  'unverified',
  'pending_review',
  'under_review',
  'approved',
  'rejected',
  'suspended',
]);
const VALID_USER_ACCOUNT_STATUSES = new Set(['active', 'suspended', 'deactivated']);
const ADMIN_ROLE_SET = new Set<string>(ADMIN_ROLES);

function fernetEncrypt(plaintext: string): string {
  const key = crypto.createHash('sha256').update(getJwtSecret(), 'utf8').digest();
  const signingKey = key.subarray(0, 16);
  const encryptionKey = key.subarray(16, 32);

  const version = Buffer.from([0x80]);
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000)), 0);
  const iv = crypto.randomBytes(16);

  const cipher = crypto.createCipheriv('aes-128-cbc', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  const body = Buffer.concat([version, timestamp, iv, ciphertext]);
  const hmac = crypto.createHmac('sha256', signingKey).update(body).digest();
  return Buffer.concat([body, hmac])
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function maskAccountNumber(raw: string): string {
  const clean = (raw || '').replace(/\s+/g, '');
  if (clean.length <= 4) return `XXXX${clean}`;
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function pagination(page: number, limit: number, total: number) {
  const totalPages = total > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
  return { page, limit, total, totalPages };
}

export async function getOverviewMetrics(): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    const [
      activeRow,
      stuckRow,
      kycRow,
      docsRow,
      gmvRow,
      usersRow,
      feedbackRow,
      stuckBookings,
      pendingProviders,
    ] = await Promise.all([
      queryOne(
        conn,
        `SELECT COUNT(*) AS cnt FROM bookings WHERE LOWER(status) NOT IN ('completed', 'cancelled');`
      ),
      queryOne(
        conn,
        `SELECT COUNT(*) AS cnt FROM bookings
         WHERE LOWER(status) IN ('requested','searching','assigning','awaiting_provider_approval','reassigning','provider_cancelled','no_provider_available','pending');`
      ),
      queryOne(
        conn,
        `SELECT COUNT(*) AS cnt FROM providers
         WHERE COALESCE(verification_status, 'pending_review') IN ('unverified','pending_review','under_review');`
      ),
      queryOne(conn, `SELECT COUNT(*) AS cnt FROM provider_documents WHERE status = 'pending_review';`),
      queryOne(
        conn,
        `SELECT
           COALESCE(SUM(CASE WHEN LOWER(status) <> 'cancelled' THEN total_amount ELSE 0 END), 0) AS total_gmv,
           COALESCE(SUM(CASE WHEN DATE(created_at) = CURDATE() AND LOWER(status) <> 'cancelled' THEN total_amount ELSE 0 END), 0) AS today_gmv,
           COUNT(*) AS total_bookings
         FROM bookings;`
      ),
      queryOne(
        conn,
        `SELECT
           SUM(CASE WHEN role = 'patient' THEN 1 ELSE 0 END) AS patient_count,
           SUM(CASE WHEN role = 'provider' THEN 1 ELSE 0 END) AS provider_count
         FROM users;`
      ),
      queryOne(conn, 'SELECT COUNT(*) AS low_ratings FROM visit_reviews WHERE rating <= 2;'),
      queryAll(
        conn,
        `SELECT id, patient_name, service_name, status, assignment_mode, total_amount, created_at, delivery_address
         FROM bookings
         WHERE LOWER(status) IN ('requested','searching','assigning','awaiting_provider_approval','reassigning','provider_cancelled','no_provider_available','pending')
         ORDER BY created_at ASC
         LIMIT 6;`
      ),
      queryAll(
        conn,
        `SELECT p.id, p.title, p.verification_status, p.created_at, u.name, u.email,
                (SELECT COUNT(*) FROM provider_documents pd WHERE pd.provider_id = p.id AND pd.status = 'pending_review') AS pending_docs
         FROM providers p
         JOIN users u ON p.user_id = u.uid
         WHERE COALESCE(p.verification_status, 'pending_review') IN ('unverified','pending_review','under_review')
            OR EXISTS (SELECT 1 FROM provider_documents pd2 WHERE pd2.provider_id = p.id AND pd2.status = 'pending_review')
         ORDER BY p.created_at DESC
         LIMIT 6;`
      ),
    ]);

    return {
      kpis: {
        activeVisits: Number(activeRow?.cnt || 0),
        needsAttentionVisits: Number(stuckRow?.cnt || 0),
        pendingProviderKyc: Number(kycRow?.cnt || 0),
        pendingDocuments: Number(docsRow?.cnt || 0),
        todayGmvInr: num(gmvRow?.today_gmv),
        totalGmvInr: num(gmvRow?.total_gmv),
        totalBookings: Number(gmvRow?.total_bookings || 0),
        totalPatients: Number(usersRow?.patient_count || 0),
        totalProviders: Number(usersRow?.provider_count || 0),
        lowRatingAlerts: Number(feedbackRow?.low_ratings || 0),
      },
      actionQueue: {
        stuckBookings: stuckBookings.map((r) => ({
          id: r.id,
          patientName: r.patient_name || 'Patient',
          serviceName: r.service_name || 'Home Care Visit',
          status: r.status,
          assignmentMode: r.assignment_mode || 'AUTO',
          totalAmount: num(r.total_amount),
          deliveryAddress: r.delivery_address || '',
          createdAt: safeIsoUtc(r.created_at),
        })),
        pendingProviders: pendingProviders.map((r) => ({
          id: r.id,
          name: r.name || 'Clinician',
          email: r.email || '',
          title: r.title || '',
          verificationStatus: r.verification_status || 'pending_review',
          pendingDocs: Number(r.pending_docs || 0),
          createdAt: safeIsoUtc(r.created_at),
        })),
      },
    };
  });
}

export async function listProvidersForVerification(opts: {
  statusFilter?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { statusFilter = 'all', search = '', page = 1, limit = 20 } = opts;
  const clauses: string[] = [];
  const params: unknown[] = [];

  const normStatus = (statusFilter || 'all').trim().toLowerCase();
  if (normStatus && normStatus !== 'all') {
    if (normStatus === 'queue') {
      clauses.push(
        "COALESCE(p.verification_status, 'pending_review') IN ('unverified','pending_review','under_review')"
      );
    } else if (VALID_PROVIDER_VERIFICATION_STATUSES.has(normStatus)) {
      clauses.push("COALESCE(p.verification_status, 'pending_review') = ?");
      params.push(normStatus);
    }
  }

  const cleanSearch = (search || '').trim();
  if (cleanSearch) {
    const like = `%${cleanSearch}%`;
    clauses.push(
      '(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR p.id LIKE ? OR p.title LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  return withConnection(async (conn) => {
    const countRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS cnt FROM providers p JOIN users u ON p.user_id = u.uid ${whereSql};`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    const rows = await queryAll(
      conn,
      `SELECT p.id, p.user_id, p.title, p.avatar, p.experience_years, p.is_available,
              p.current_location_name, p.hourly_rate, p.bio, p.average_rating, p.total_reviews,
              p.verification_status, p.verified_by, p.verified_at, p.rejection_reason,
              p.license_expires_at, p.commission_rate_pct, p.cash_credit_limit_paise, p.created_at,
              u.name, u.email, u.phone, u.account_status,
              pp.profession, pp.licence_number, pp.issuing_body, pp.qualifications
       FROM providers p
       JOIN users u ON p.user_id = u.uid
       LEFT JOIN provider_profiles pp ON pp.user_id = p.user_id
       ${whereSql}
       ORDER BY
         CASE COALESCE(p.verification_status, 'pending_review')
           WHEN 'pending_review' THEN 0
           WHEN 'under_review' THEN 1
           WHEN 'unverified' THEN 2
           WHEN 'rejected' THEN 3
           WHEN 'suspended' THEN 4
           ELSE 5
         END ASC,
         p.created_at DESC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    const provIds = rows.map((r) => String(r.id));
    const docsByProv: Record<string, Record<string, any>[]> = {};
    const bankByProv: Record<string, Record<string, any>> = {};
    const logsByProv: Record<string, Record<string, any>[]> = {};
    const skillsByProv: Record<string, Record<string, any>[]> = {};

    if (provIds.length) {
      const ph = provIds.map(() => '?').join(', ');
      const [docRows, bankRows, skillRows, logRows] = await Promise.all([
        queryAll(
          conn,
          `SELECT id, provider_id, doc_type, file_name, uploaded_at, status,
                  rejection_reason, expiry_date, document_expiry_date, reviewed_by, reviewed_at, review_notes
           FROM provider_documents
           WHERE provider_id IN (${ph})
           ORDER BY uploaded_at DESC;`,
          provIds
        ),
        queryAll(
          conn,
          `SELECT id, provider_id, account_holder_name, account_number_masked,
                  ifsc_code, upi_id, pan_number, penny_drop_status, verified_by, verified_at, created_at
           FROM provider_bank_accounts
           WHERE provider_id IN (${ph});`,
          provIds
        ),
        queryAll(
          conn,
          `SELECT ps.provider_id, ps.skill_id, ps.proficiency_level, ps.is_verified, cs.skill_name
           FROM provider_skills ps
           JOIN clinical_skills cs ON ps.skill_id = cs.id
           WHERE ps.provider_id IN (${ph});`,
          provIds
        ),
        queryAll(
          conn,
          `SELECT pvl.id, pvl.provider_id, pvl.document_id, pvl.previous_status, pvl.new_status,
                  pvl.actor_user_id, pvl.notes, pvl.created_at, u.name AS actor_name
           FROM provider_verification_logs pvl
           LEFT JOIN users u ON pvl.actor_user_id = u.uid
           WHERE pvl.provider_id IN (${ph})
           ORDER BY pvl.created_at DESC
           LIMIT 60;`,
          provIds
        ),
      ]);

      for (const d of docRows) {
        const pid = String(d.provider_id);
        if (!docsByProv[pid]) docsByProv[pid] = [];
        docsByProv[pid].push({
          id: d.id,
          docType: d.doc_type,
          fileName: d.file_name,
          uploadedAt: safeIsoUtc(d.uploaded_at),
          status: d.status || 'pending_review',
          rejectionReason: d.rejection_reason ?? null,
          documentExpiryDate: safeIsoUtc(d.document_expiry_date || d.expiry_date),
          reviewedBy: d.reviewed_by ?? null,
          reviewedAt: safeIsoUtc(d.reviewed_at),
          reviewNotes: d.review_notes ?? null,
        });
      }
      for (const b of bankRows) {
        bankByProv[String(b.provider_id)] = {
          id: b.id,
          accountHolderName: b.account_holder_name,
          accountNumberMasked: b.account_number_masked,
          ifscCode: b.ifsc_code,
          upiId: b.upi_id || '',
          panNumber: b.pan_number,
          pennyDropStatus: b.penny_drop_status || 'pending',
          verifiedBy: b.verified_by ?? null,
          verifiedAt: safeIsoUtc(b.verified_at),
        };
      }
      for (const s of skillRows) {
        const pid = String(s.provider_id);
        if (!skillsByProv[pid]) skillsByProv[pid] = [];
        skillsByProv[pid].push({
          skillId: s.skill_id,
          skillName: s.skill_name,
          proficiencyLevel: s.proficiency_level || 'experienced',
          isVerified: Boolean(s.is_verified),
        });
      }
      for (const l of logRows) {
        const pid = String(l.provider_id);
        if (!logsByProv[pid]) logsByProv[pid] = [];
        logsByProv[pid].push({
          id: l.id,
          documentId: l.document_id ?? null,
          previousStatus: l.previous_status ?? null,
          newStatus: l.new_status ?? null,
          actorUserId: l.actor_user_id ?? null,
          actorName: l.actor_name || 'Admin',
          notes: l.notes ?? null,
          createdAt: safeIsoUtc(l.created_at),
        });
      }
    }

    const items = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name || 'Clinician',
      email: r.email || '',
      phone: r.phone || '',
      title: r.title || '',
      avatar: r.avatar || '',
      experienceYears: Number.parseInt(String(r.experience_years || 1), 10) || 1,
      isAvailable: Boolean(r.is_available),
      currentLocationName: r.current_location_name || '',
      hourlyRate: Number.parseInt(String(r.hourly_rate || 0), 10) || 0,
      bio: r.bio || '',
      averageRating:
        r.average_rating !== null && r.average_rating !== undefined ? num(r.average_rating) : null,
      totalReviews: Number.parseInt(String(r.total_reviews || 0), 10) || 0,
      accountStatus: r.account_status || 'active',
      verificationStatus: r.verification_status || 'pending_review',
      verifiedBy: r.verified_by ?? null,
      verifiedAt: safeIsoUtc(r.verified_at),
      rejectionReason: r.rejection_reason ?? null,
      licenseExpiresAt: safeIsoUtc(r.license_expires_at),
      commissionRatePct: num(r.commission_rate_pct, 15.0),
      cashCreditLimitInr:
        Math.round((Number.parseInt(String(r.cash_credit_limit_paise || 500000), 10) / 100) * 100) /
        100,
      profession: r.profession || 'nurse',
      licenceNumber: r.licence_number || '',
      issuingBody: r.issuing_body || '',
      qualifications: r.qualifications || '',
      documents: docsByProv[r.id] || [],
      bankAccount: bankByProv[r.id] ?? null,
      skills: skillsByProv[r.id] || [],
      verificationLogs: logsByProv[r.id] || [],
      createdAt: safeIsoUtc(r.created_at),
    }));

    return { items, ...pagination(page, limit, total) };
  });
}

function parseYyyyMmDd(raw: string | null | undefined, fieldLabel: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new HttpError(400, `${fieldLabel} must be YYYY-MM-DD format.`);
  }
  const d = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== trimmed) {
    throw new HttpError(400, `${fieldLabel} must be YYYY-MM-DD format.`);
  }
  return trimmed;
}

export async function verifyProviderAccount(opts: {
  admin: AdminPrincipal;
  providerId: string;
  verificationStatus: string;
  rejectionReason?: string | null;
  licenseExpiresAt?: string | null;
  commissionRatePct?: number | null;
  notes?: string | null;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    admin,
    providerId,
    verificationStatus,
    rejectionReason = null,
    licenseExpiresAt = null,
    commissionRatePct = null,
    notes = null,
  } = opts;
  const nextStatus = (verificationStatus || '').trim().toLowerCase();
  if (!VALID_PROVIDER_VERIFICATION_STATUSES.has(nextStatus)) {
    throw new HttpError(400, 'Invalid verificationStatus.');
  }
  if (['rejected', 'suspended'].includes(nextStatus) && !(rejectionReason || notes || '').trim()) {
    throw new HttpError(400, 'A rejection or suspension reason is required.');
  }
  const parsedExpiry = parseYyyyMmDd(licenseExpiresAt, 'licenseExpiresAt');

  await withTransaction(async (conn) => {
    const prov = await queryOne(
      conn,
      'SELECT id, user_id, verification_status, is_available, license_expires_at, commission_rate_pct FROM providers WHERE id = ? LIMIT 1 FOR UPDATE;',
      [providerId]
    );
    if (!prov) throw new HttpError(404, 'Provider not found.');

    const prevStatus = String(prov.verification_status || 'pending_review');
    const reasonVal = (rejectionReason || notes || '').trim() || null;
    const isAvail = ['rejected', 'suspended'].includes(nextStatus)
      ? 0
      : prov.is_available;

    const credRow = await queryOne(
      conn,
      'SELECT id, registration_number, expiry_date FROM provider_credentials WHERE provider_id = ? LIMIT 1;',
      [providerId]
    );
    const effectiveExpiry = parsedExpiry || (credRow?.expiry_date ? String(credRow.expiry_date).slice(0, 10) : prov.license_expires_at ? String(prov.license_expires_at).slice(0, 10) : null);
    const todayStr = new Date().toISOString().slice(0, 10);
    const isExpired = Boolean(effectiveExpiry && effectiveExpiry < todayStr);
    const hasReg = Boolean(String(credRow?.registration_number || '').trim());
    const nextDispatchEligible =
      nextStatus === 'approved' && !isExpired && hasReg ? 1 : 0;

    await executeStmt(
      conn,
      `UPDATE providers
       SET verification_status = ?,
           verified_by = ?,
           verified_at = CASE WHEN ? = 'approved' THEN NOW() ELSE verified_at END,
           rejection_reason = ?,
           license_expires_at = COALESCE(?, license_expires_at),
           commission_rate_pct = COALESCE(?, commission_rate_pct),
           is_dispatch_eligible = ?,
           is_available = ?
       WHERE id = ?;`,
      [
        nextStatus,
        admin.uid,
        nextStatus,
        ['rejected', 'suspended', 'under_review'].includes(nextStatus) ? reasonVal : null,
        parsedExpiry,
        commissionRatePct,
        nextDispatchEligible,
        nextDispatchEligible ? (nextStatus === 'approved' ? 1 : isAvail) : 0,
        providerId,
      ]
    );

    if (credRow) {
      let nextCredStatus = 'PENDING_REVIEW';
      if (nextStatus === 'rejected' || nextStatus === 'suspended') {
        nextCredStatus = 'REJECTED';
      } else if (nextStatus === 'approved') {
        if (isExpired) {
          nextCredStatus = 'EXPIRED';
        } else if (effectiveExpiry) {
          const diffDays = Math.floor(
            (Date.parse(`${effectiveExpiry}T00:00:00Z`) - Date.parse(`${todayStr}T00:00:00Z`)) /
              86400000
          );
          nextCredStatus = diffDays >= 0 && diffDays <= 30 ? 'EXPIRING_SOON' : 'VERIFIED';
        } else {
          nextCredStatus = 'VERIFIED';
        }
      }
      await executeStmt(
        conn,
        `UPDATE provider_credentials
         SET verification_status = ?,
             admin_remarks = ?,
             expiry_date = COALESCE(?, expiry_date),
             verified_at = CASE WHEN ? IN ('VERIFIED', 'EXPIRING_SOON') THEN NOW() ELSE verified_at END
         WHERE provider_id = ?;`,
        [
          nextCredStatus,
          ['rejected', 'suspended', 'under_review'].includes(nextStatus) ? reasonVal : null,
          parsedExpiry,
          nextCredStatus,
          providerId,
        ]
      );
    }

    const logId = `pvl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    await executeStmt(
      conn,
      `INSERT INTO provider_verification_logs
         (id, provider_id, previous_status, new_status, actor_user_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW());`,
      [logId, providerId, prevStatus, nextStatus, admin.uid, reasonVal || `Status set to ${nextStatus}`]
    );

    await writeAdminAuditLog(conn, {
      admin,
      action: `PROVIDER_${nextStatus.toUpperCase()}`,
      targetType: 'provider',
      targetId: providerId,
      beforeState: {
        verification_status: prevStatus,
        is_available: Boolean(prov.is_available),
      },
      afterState: {
        verification_status: nextStatus,
        is_available: Boolean(isAvail),
        license_expires_at: parsedExpiry || safeIsoUtc(prov.license_expires_at),
      },
      reason: reasonVal,
    });
  });

  return {
    success: true,
    providerId,
    verificationStatus: nextStatus,
    verifiedBy: admin.uid,
  };
}

export async function verifyProviderDocumentAdmin(opts: {
  admin: AdminPrincipal;
  providerId: string;
  docId: string;
  status: string;
  rejectionReason?: string | null;
  documentExpiryDate?: string | null;
  reviewNotes?: string | null;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    admin,
    providerId,
    docId,
    status,
    rejectionReason = null,
    documentExpiryDate = null,
    reviewNotes = null,
  } = opts;

  const normStatus = (status || '').trim().toLowerCase();
  if (!['verified', 'rejected', 'pending_review'].includes(normStatus)) {
    throw new HttpError(
      400,
      'Invalid document status. Expected verified, rejected, or pending_review.'
    );
  }
  if (normStatus === 'rejected' && !(rejectionReason || reviewNotes || '').trim()) {
    throw new HttpError(400, 'Rejection reason is required when rejecting a document.');
  }
  const parsedExpiry = parseYyyyMmDd(documentExpiryDate, 'documentExpiryDate');

  await withTransaction(async (conn) => {
    const doc = await queryOne(
      conn,
      'SELECT id, provider_id, doc_type, status, rejection_reason FROM provider_documents WHERE id = ? AND provider_id = ? LIMIT 1 FOR UPDATE;',
      [docId, providerId]
    );
    if (!doc) throw new HttpError(404, 'Provider document not found.');

    const prevStatus = String(doc.status || 'pending_review');
    const reasonVal = (rejectionReason || '').trim() || null;
    const notesVal = (reviewNotes || reasonVal || '').trim() || null;

    await executeStmt(
      conn,
      `UPDATE provider_documents
       SET status = ?,
           rejection_reason = ?,
           document_expiry_date = COALESCE(?, document_expiry_date),
           expiry_date = COALESCE(?, expiry_date),
           reviewed_by = ?,
           reviewed_at = NOW(),
           review_notes = ?
       WHERE id = ?;`,
      [
        normStatus,
        normStatus === 'rejected' ? reasonVal : null,
        parsedExpiry,
        parsedExpiry,
        admin.uid,
        notesVal,
        docId,
      ]
    );

    const logId = `pvl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    await executeStmt(
      conn,
      `INSERT INTO provider_verification_logs
         (id, provider_id, document_id, previous_status, new_status, actor_user_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW());`,
      [logId, providerId, docId, prevStatus, normStatus, admin.uid, notesVal]
    );

    await writeAdminAuditLog(conn, {
      admin,
      action: `PROVIDER_DOC_${normStatus.toUpperCase()}`,
      targetType: 'provider_document',
      targetId: docId,
      beforeState: {
        status: prevStatus,
        provider_id: providerId,
        doc_type: doc.doc_type,
      },
      afterState: {
        status: normStatus,
        document_expiry_date: parsedExpiry,
      },
      reason: notesVal,
    });
  });

  return { success: true, documentId: docId, providerId, status: normStatus };
}

export async function upsertAndVerifyProviderBank(opts: {
  admin: AdminPrincipal;
  providerId: string;
  accountHolderName: string;
  accountNumber?: string | null;
  ifscCode: string;
  upiId?: string | null;
  panNumber: string;
  pennyDropStatus?: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    admin,
    providerId,
    accountHolderName,
    accountNumber = null,
    ifscCode,
    upiId = null,
    panNumber,
    pennyDropStatus = 'verified',
  } = opts;

  const holder = (accountHolderName || '').trim();
  const ifsc = (ifscCode || '').trim().toUpperCase();
  const pan = (panNumber || '').trim().toUpperCase();
  const pdStatus = (pennyDropStatus || 'pending').trim().toLowerCase();

  if (!holder || !ifsc || !pan) {
    throw new HttpError(400, 'Account holder name, IFSC code, and PAN number are required.');
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    throw new HttpError(400, 'Invalid IFSC code format (expected 11 chars like HDFC0001234).');
  }
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    throw new HttpError(400, 'Invalid PAN format (expected 10 chars like ABCDE1234F).');
  }
  if (!['pending', 'verified', 'failed'].includes(pdStatus)) {
    throw new HttpError(400, 'Invalid pennyDropStatus.');
  }

  return withTransaction(async (conn) => {
    const prov = await queryOne(conn, 'SELECT id FROM providers WHERE id = ? LIMIT 1;', [
      providerId,
    ]);
    if (!prov) throw new HttpError(404, 'Provider not found.');

    const existing = await queryOne(
      conn,
      'SELECT * FROM provider_bank_accounts WHERE provider_id = ? LIMIT 1 FOR UPDATE;',
      [providerId]
    );

    let masked: string;
    let encrypted: string | null;
    if (accountNumber && accountNumber.trim()) {
      const cleanAcct = accountNumber.trim().replace(/\s+/g, '');
      if (cleanAcct.length < 6) {
        throw new HttpError(400, 'Bank account number is too short.');
      }
      masked = maskAccountNumber(cleanAcct);
      encrypted = fernetEncrypt(cleanAcct);
    } else if (existing) {
      masked = String(existing.account_number_masked);
      encrypted = existing.account_number_encrypted ?? null;
    } else {
      throw new HttpError(400, 'Bank account number is required for initial KYC.');
    }

    const bankId = existing
      ? String(existing.id)
      : `bnk-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const cleanUpi = (upiId || '').trim() || null;

    if (existing) {
      await executeStmt(
        conn,
        `UPDATE provider_bank_accounts
         SET account_holder_name = ?,
             account_number_masked = ?,
             account_number_encrypted = ?,
             ifsc_code = ?,
             upi_id = ?,
             pan_number = ?,
             penny_drop_status = ?,
             verified_by = CASE WHEN ? = 'verified' THEN ? ELSE verified_by END,
             verified_at = CASE WHEN ? = 'verified' THEN NOW() ELSE verified_at END
         WHERE id = ?;`,
        [
          holder,
          masked,
          encrypted,
          ifsc,
          cleanUpi,
          pan,
          pdStatus,
          pdStatus,
          admin.uid,
          pdStatus,
          bankId,
        ]
      );
    } else {
      await executeStmt(
        conn,
        `INSERT INTO provider_bank_accounts
           (id, provider_id, account_holder_name, account_number_masked, account_number_encrypted,
            ifsc_code, upi_id, pan_number, penny_drop_status, verified_by, verified_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW());`,
        [
          bankId,
          providerId,
          holder,
          masked,
          encrypted,
          ifsc,
          cleanUpi,
          pan,
          pdStatus,
          pdStatus === 'verified' ? admin.uid : null,
          pdStatus === 'verified'
            ? new Date().toISOString().slice(0, 19).replace('T', ' ')
            : null,
        ]
      );
    }

    await writeAdminAuditLog(conn, {
      admin,
      action: 'PROVIDER_BANK_KYC_UPDATED',
      targetType: 'provider_bank_account',
      targetId: providerId,
      beforeState: existing
        ? {
            ifsc_code: existing.ifsc_code,
            pan_number: existing.pan_number,
            penny_drop_status: existing.penny_drop_status,
          }
        : null,
      afterState: {
        account_holder_name: holder,
        account_number_masked: masked,
        ifsc_code: ifsc,
        pan_number: pan,
        penny_drop_status: pdStatus,
      },
    });

    return {
      success: true,
      bankAccount: {
        id: bankId,
        providerId,
        accountHolderName: holder,
        accountNumberMasked: masked,
        ifscCode: ifsc,
        upiId: (upiId || '').trim(),
        panNumber: pan,
        pennyDropStatus: pdStatus,
      },
    };
  });
}

export * from './adminBookingsService.ts';
export * from './adminAccountsService.ts';
export * from './adminCatalogService.ts';
