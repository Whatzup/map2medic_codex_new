import crypto from 'crypto';
import { ACTIVE_PROVIDER_BOOKING_STATUSES } from '../config.ts';
import { base36Now } from '../algorithms.ts';
import {
  executeStmt,
  num,
  queryAll,
  queryOne,
  safeIsoUtc,
  withConnection,
  withTransaction,
} from '../db.ts';
import type { DbConnection, DbRow } from '../db.ts';
import { HttpError } from './adminAuth.ts';
import { ensureAdminSchema } from './adminSchema.ts';

export type CredentialVerificationStatus =
  | 'UNVERIFIED'
  | 'PENDING_REVIEW'
  | 'VERIFIED'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'REJECTED';

export type GovernmentIdType = 'AADHAAR' | 'PAN' | 'PASSPORT' | 'DRIVING_LICENSE';

export type PoliceVerificationStatus = 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export type CredentialDocType = 'license' | 'gov_id' | 'police_verification';

export interface ComplianceSummary {
  providerId: string;
  verificationStatus: CredentialVerificationStatus;
  isDispatchEligible: boolean;
  isAvailable: boolean;
  hasActiveBooking: boolean;
  activeBookingId: string | null;
  daysToExpiry: number | null;
  expiryDate: string | null;
  warning: string | null;
  blockReason: string | null;
}

const VALID_GOV_ID_TYPES = new Set<GovernmentIdType>([
  'AADHAAR',
  'PAN',
  'PASSPORT',
  'DRIVING_LICENSE',
]);

const ACTIVE_STATUS_SQL = ACTIVE_PROVIDER_BOOKING_STATUSES.map((s) => `'${s}'`).join(', ');

function fernetEncryptAccount(plaintext: string): string {
  const secret = (process.env.ADMIN_JWT_SECRET || process.env.SECRET_KEY || 'map2medic-dev-secret').trim();
  const key = crypto.createHash('sha256').update(secret, 'utf8').digest();
  const signingKey = key.subarray(0, 16);
  const encKey = key.subarray(16, 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-cbc', encKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const version = Buffer.from([0x80]);
  const ts = Buffer.alloc(8);
  ts.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000)));
  const payload = Buffer.concat([version, ts, iv, encrypted]);
  const hmac = crypto.createHmac('sha256', signingKey).update(payload).digest();
  return Buffer.concat([payload, hmac]).toString('base64url');
}

function maskAccountNumber(raw: string): string {
  const clean = String(raw || '').replace(/\s+/g, '');
  if (clean.length <= 4) return `XXXX${clean}`;
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function parseYyyyMmDdOptional(raw: unknown, fieldLabel: string): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const match = s.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new HttpError(400, `${fieldLabel} must be in YYYY-MM-DD format.`);
  }
  const dt = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}`) {
    throw new HttpError(400, `${fieldLabel} is not a valid calendar date.`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function formatDateOnly(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const iso = safeIsoUtc(val);
  return iso ? iso.slice(0, 10) : null;
}

export async function resolveProviderRow(
  conn: DbConnection,
  providerOrUserId: string
): Promise<DbRow | null> {
  const clean = String(providerOrUserId || '').trim();
  if (!clean) return null;
  return queryOne(
    conn,
    `SELECT p.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone, u.account_status
     FROM providers p
     JOIN users u ON p.user_id = u.uid
     WHERE p.id = ? OR p.user_id = ?
     LIMIT 1;`,
    [clean, clean]
  );
}

function formatCredentialsDto(row: DbRow, compliance: ComplianceSummary) {
  return {
    id: row.id ?? null,
    providerId: compliance.providerId,
    qualificationTitle: row.qualification_title || '',
    councilName: row.council_name || '',
    registrationNumber: row.registration_number || '',
    governmentIdType: row.government_id_type || 'AADHAAR',
    governmentIdMasked: row.government_id_masked || '',
    policeVerificationStatus: (row.police_verification_status || 'NOT_SUBMITTED') as PoliceVerificationStatus,
    licenseDocUrl: row.license_doc_url || null,
    govIdDocUrl: row.gov_id_doc_url || null,
    policeDocUrl: row.police_doc_url || null,
    issueDate: formatDateOnly(row.issue_date),
    expiryDate: formatDateOnly(row.expiry_date),
    verificationStatus: compliance.verificationStatus,
    adminRemarks: row.admin_remarks || null,
    verifiedAt: safeIsoUtc(row.verified_at),
    updatedAt: safeIsoUtc(row.updated_at),
    daysToExpiry: compliance.daysToExpiry,
    isDispatchEligible: compliance.isDispatchEligible,
    warning: compliance.warning,
    blockReason: compliance.blockReason,
  };
}

export async function evaluateProviderComplianceInConn(
  conn: DbConnection,
  providerOrUserId: string
): Promise<{
  provider: DbRow;
  credRow: DbRow;
  compliance: ComplianceSummary;
}> {
  const prov = await resolveProviderRow(conn, providerOrUserId);
  if (!prov) {
    throw new HttpError(404, 'Provider profile not found.');
  }
  const providerId = String(prov.id);

  let credRow = await queryOne(
    conn,
    `SELECT pc.*,
            DATEDIFF(pc.expiry_date, CURDATE()) AS days_to_expiry
     FROM provider_credentials pc
     WHERE pc.provider_id = ?
     LIMIT 1;`,
    [providerId]
  );

  if (!credRow) {
    const pp = await queryOne(
      conn,
      `SELECT profession, licence_number, issuing_body, qualifications, credential_doc_url
       FROM provider_profiles
       WHERE user_id = ?
       LIMIT 1;`,
      [prov.user_id]
    );
    const seedReg = String(pp?.licence_number || '').trim() || null;
    const seedCouncil = String(pp?.issuing_body || '').trim() || null;
    const seedQual = String(pp?.qualifications || prov.title || '').trim() || null;
    const seedExp = formatDateOnly(prov.license_expires_at);
    const provStatus = String(prov.verification_status || 'pending_review').toLowerCase();
    let initialStatus: CredentialVerificationStatus = 'UNVERIFIED';
    if (provStatus === 'rejected' || provStatus === 'suspended') {
      initialStatus = 'REJECTED';
    } else if (provStatus === 'approved' && seedReg) {
      initialStatus = 'VERIFIED';
    } else if (seedReg) {
      initialStatus = 'PENDING_REVIEW';
    }

    await executeStmt(
      conn,
      `INSERT IGNORE INTO provider_credentials (
         provider_id, qualification_title, council_name, registration_number,
         license_doc_url, expiry_date, verification_status, verified_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        providerId,
        seedQual,
        seedCouncil,
        seedReg,
        pp?.credential_doc_url || null,
        seedExp,
        initialStatus,
        initialStatus === 'VERIFIED' ? prov.verified_at || new Date() : null,
      ]
    );
    credRow = await queryOne(
      conn,
      `SELECT pc.*,
              DATEDIFF(pc.expiry_date, CURDATE()) AS days_to_expiry
       FROM provider_credentials pc
       WHERE pc.provider_id = ?
       LIMIT 1;`,
      [providerId]
    );
  }

  const activeBookingRow = await queryOne(
    conn,
    `SELECT id, status
     FROM bookings
     WHERE provider_id = ?
       AND LOWER(status) IN (${ACTIVE_STATUS_SQL})
     ORDER BY created_at DESC
     LIMIT 1;`,
    [providerId]
  );
  const hasActiveBooking = Boolean(activeBookingRow?.id);
  const activeBookingId = activeBookingRow?.id ? String(activeBookingRow.id) : null;

  const rawDays = credRow?.days_to_expiry;
  const daysToExpiry =
    rawDays !== null && rawDays !== undefined && Number.isFinite(Number(rawDays))
      ? Number(rawDays)
      : null;

  const regNumber = String(credRow?.registration_number || '').trim();
  const provStatusLower = String(prov.verification_status || 'pending_review').toLowerCase();
  const accountStatusLower = String(prov.account_status || 'active').toLowerCase();
  let credStatus = String(credRow?.verification_status || 'UNVERIFIED').toUpperCase() as CredentialVerificationStatus;

  // Evaluate date-driven transitions
  if (daysToExpiry !== null && daysToExpiry < 0) {
    credStatus = 'EXPIRED';
  } else if (daysToExpiry !== null && daysToExpiry >= 0 && daysToExpiry <= 30) {
    if (credStatus === 'VERIFIED' || (provStatusLower === 'approved' && credStatus === 'EXPIRED')) {
      credStatus = 'EXPIRING_SOON';
    }
  } else if (daysToExpiry === null || daysToExpiry > 30) {
    if ((credStatus === 'EXPIRING_SOON' || credStatus === 'EXPIRED') && provStatusLower === 'approved' && regNumber) {
      credStatus = 'VERIFIED';
    }
  }

  if (credRow && credStatus !== String(credRow.verification_status || '').toUpperCase()) {
    await executeStmt(
      conn,
      'UPDATE provider_credentials SET verification_status = ? WHERE provider_id = ?;',
      [credStatus, providerId]
    );
    credRow.verification_status = credStatus;
  }

  const isAccountBlocked =
    accountStatusLower !== 'active' ||
    provStatusLower === 'rejected' ||
    provStatusLower === 'suspended';

  const isDispatchEligible =
    !isAccountBlocked &&
    Boolean(regNumber) &&
    (credStatus === 'VERIFIED' || credStatus === 'EXPIRING_SOON') &&
    (daysToExpiry === null || daysToExpiry >= 0);

  let nextAvailable = Boolean(prov.is_available);
  const prevEligible = Boolean(prov.is_dispatch_eligible);

  if (credStatus === 'EXPIRED' && !hasActiveBooking && nextAvailable) {
    nextAvailable = false;
  }
  if (!isDispatchEligible && !hasActiveBooking && nextAvailable) {
    nextAvailable = false;
  }

  if (prevEligible !== isDispatchEligible || Boolean(prov.is_available) !== nextAvailable) {
    await executeStmt(
      conn,
      'UPDATE providers SET is_dispatch_eligible = ?, is_available = ? WHERE id = ?;',
      [isDispatchEligible ? 1 : 0, nextAvailable ? 1 : 0, providerId]
    );
    if (!nextAvailable) {
      await executeStmt(
        conn,
        `UPDATE provider_live_locations
         SET duty_status = 'offline'
         WHERE provider_id = ?
           AND (duty_status IS NULL OR duty_status IN ('offline', 'online_idle'));`,
        [providerId]
      );
    }
  }

  let warning: string | null = null;
  let blockReason: string | null = null;

  if (credStatus === 'EXPIRED') {
    blockReason =
      'Your professional registration has expired. Please update your renewed license and expiry date for admin verification before going online.';
    warning = blockReason;
  } else if (credStatus === 'REJECTED') {
    blockReason = credRow?.admin_remarks
      ? `Credentials rejected: ${credRow.admin_remarks}`
      : 'Your credentials were rejected. Please review admin remarks and resubmit valid registration details.';
    warning = blockReason;
  } else if (credStatus === 'PENDING_REVIEW') {
    blockReason =
      'Credential verification is pending admin review. Live dispatch will unlock once your registration is approved.';
    warning = blockReason;
  } else if (!regNumber || credStatus === 'UNVERIFIED') {
    blockReason =
      'Credential verification pending or incomplete. Please submit your council registration details and documents before going online.';
    warning = blockReason;
  } else if (credStatus === 'EXPIRING_SOON' && daysToExpiry !== null) {
    warning =
      daysToExpiry === 0
        ? 'Your professional license expires today. Renew promptly to avoid dispatch suspension.'
        : `Your professional license expires in ${daysToExpiry} day${daysToExpiry === 1 ? '' : 's'}. Renew soon to stay dispatch eligible.`;
  }

  if (!isDispatchEligible && !blockReason) {
    blockReason =
      'Your account is currently not eligible for live dispatch. Please verify your credentials in My Profile.';
  }

  return {
    provider: { ...prov, is_dispatch_eligible: isDispatchEligible ? 1 : 0, is_available: nextAvailable ? 1 : 0 },
    credRow: credRow || { provider_id: providerId, verification_status: credStatus },
    compliance: {
      providerId,
      verificationStatus: credStatus,
      isDispatchEligible,
      isAvailable: nextAvailable,
      hasActiveBooking,
      activeBookingId,
      daysToExpiry,
      expiryDate: formatDateOnly(credRow?.expiry_date),
      warning,
      blockReason,
    },
  };
}

export async function evaluateProviderCompliance(providerOrUserId: string): Promise<ComplianceSummary> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { compliance } = await evaluateProviderComplianceInConn(conn, providerOrUserId);
    return compliance;
  });
}

export async function getProviderProfileOverview(providerOrUserId: string): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { provider, credRow, compliance } = await evaluateProviderComplianceInConn(
      conn,
      providerOrUserId
    );
    const providerId = compliance.providerId;

    const [badgeRow, skillRow, statsRow, reviewRow, bankRow, schedRow, shiftRow] = await Promise.all([
      queryOne(
        conn,
        'SELECT COUNT(*) AS cnt FROM provider_badges WHERE provider_id = ?;',
        [providerId]
      ),
      queryOne(
        conn,
        'SELECT COUNT(*) AS cnt FROM provider_skills WHERE provider_id = ?;',
        [providerId]
      ),
      queryOne(
        conn,
        `SELECT COUNT(*) AS completed_cnt,
                COALESCE(SUM(total_amount - COALESCE(platform_fee, 0)), 0) AS net_earned
         FROM bookings
         WHERE provider_id = ? AND LOWER(status) = 'completed';`,
        [providerId]
      ),
      queryOne(
        conn,
        `SELECT COALESCE(
                  (SELECT ROUND(AVG(vr.rating), 2) FROM visit_reviews vr WHERE vr.provider_id = ?),
                  ?,
                  (SELECT ROUND(AVG(r.rating), 2) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = ?)
                ) AS avg_rating,
                GREATEST(
                  COALESCE(?, 0),
                  (SELECT COUNT(*) FROM visit_reviews vr WHERE vr.provider_id = ?),
                  (SELECT COUNT(*) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = ?)
                ) AS review_count;`,
        [
          providerId,
          provider.average_rating ?? null,
          providerId,
          provider.total_reviews ?? 0,
          providerId,
          providerId,
        ]
      ),
      queryOne(
        conn,
        `SELECT id, account_holder_name, bank_name, account_number_masked, ifsc_code, upi_id,
                pan_number, pan_number_masked, penny_drop_status, verification_status, verified_at, created_at
         FROM provider_bank_accounts
         WHERE provider_id = ?
         LIMIT 1;`,
        [providerId]
      ),
      queryOne(
        conn,
        'SELECT COUNT(*) AS cnt FROM provider_schedules WHERE provider_id = ? AND is_active = 1;',
        [providerId]
      ),
      queryOne(
        conn,
        `SELECT COUNT(*) AS total_cnt,
                SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_cnt
         FROM provider_shifts
         WHERE provider_id = ?;`,
        [providerId]
      ),
    ]);

    const activeServicesCount = Math.max(
      Number(badgeRow?.cnt || 0),
      Number(skillRow?.cnt || 0)
    );
    const yearsExperience = Number(provider.years_experience || provider.experience_years || 0);
    const totalShiftsRows = Number(shiftRow?.total_cnt || 0);
    const schedulesCount =
      totalShiftsRows > 0 ? Number(shiftRow?.active_cnt || 0) : Number(schedRow?.cnt || 0);

    const bankVerStatus = bankRow
      ? bankRow.penny_drop_status === 'verified'
        ? 'VERIFIED'
        : bankRow.penny_drop_status === 'failed'
        ? 'REJECTED'
        : bankRow.verification_status || 'PENDING_REVIEW'
      : 'NOT_ADDED';
    const overviewPanMasked =
      bankRow?.pan_number_masked ||
      (bankRow?.pan_number && String(bankRow.pan_number).length === 10
        ? `XXXXX${String(bankRow.pan_number).slice(5)}`
        : bankRow?.pan_number || null);

    return {
      providerId,
      userId: provider.user_id,
      name: provider.user_name || 'Care Specialist',
      title: provider.title || 'Registered Nurse (RN)',
      email: provider.user_email || '',
      phone: provider.user_phone || '',
      bio: provider.bio || '',
      hourlyRate: num(provider.hourly_rate),
      rating:
        reviewRow?.avg_rating !== null && reviewRow?.avg_rating !== undefined
          ? num(reviewRow.avg_rating)
          : null,
      reviewCount: Number(reviewRow?.review_count || 0),
      yearsExperience,
      experienceYears: yearsExperience,
      profilePhotoUrl: provider.profile_photo_url || provider.avatar || null,
      avatar: provider.avatar || provider.profile_photo_url || '',
      currentLocationName: provider.current_location_name || 'Metro District',
      serviceRadiusKm:
        provider.service_radius_km !== null && provider.service_radius_km !== undefined
          ? num(provider.service_radius_km, 8.0)
          : 8.0,
      pauseNewRequests: Boolean(provider.pause_new_requests),
      acceptQueuedVisits:
        provider.accept_queued_visits === null || provider.accept_queued_visits === undefined
          ? true
          : Boolean(provider.accept_queued_visits),
      baseLatitude:
        provider.base_latitude !== null && provider.base_latitude !== undefined
          ? num(provider.base_latitude)
          : null,
      baseLongitude:
        provider.base_longitude !== null && provider.base_longitude !== undefined
          ? num(provider.base_longitude)
          : null,
      baseLocalityLabel: provider.base_locality_label || provider.current_location_name || '',
      isAvailable: compliance.isAvailable,
      isDispatchEligible: compliance.isDispatchEligible,
      verificationStatus: compliance.verificationStatus,
      credentialVerificationStatus: compliance.verificationStatus,
      daysToExpiry: compliance.daysToExpiry,
      expiryDate: compliance.expiryDate,
      complianceWarning: compliance.warning,
      blockReason: compliance.blockReason,
      adminRemarks: credRow?.admin_remarks || provider.rejection_reason || null,
      hasActiveBooking: compliance.hasActiveBooking,
      activeBookingId: compliance.activeBookingId,
      activeServicesCount,
      completedVisits: Number(statsRow?.completed_cnt || 0),
      totalEarningsMonth: num(statsRow?.net_earned),
      schedulesCount,
      bankLinked: Boolean(bankRow?.id),
      bankAccount: bankRow
        ? {
            id: bankRow.id,
            accountHolderName: bankRow.account_holder_name,
            bankName: bankRow.bank_name || '',
            accountNumberMasked: bankRow.account_number_masked || null,
            ifscCode: bankRow.ifsc_code || null,
            upiId: bankRow.upi_id || '',
            panNumberMasked: overviewPanMasked,
            pennyDropStatus: bankRow.penny_drop_status || 'pending',
            verificationStatus: bankVerStatus,
            verifiedAt: safeIsoUtc(bankRow.verified_at),
          }
        : null,
      credentials: formatCredentialsDto(credRow, compliance),
    };
  });
}

export async function getProviderCredentials(providerOrUserId: string): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { credRow, compliance } = await evaluateProviderComplianceInConn(conn, providerOrUserId);
    const docRows = await queryAll(
      conn,
      `SELECT id, doc_type, file_name, uploaded_at, status, rejection_reason,
              COALESCE(document_expiry_date, expiry_date) AS expiry_date, review_notes
       FROM provider_documents
       WHERE provider_id = ?
       ORDER BY uploaded_at DESC;`,
      [compliance.providerId]
    );
    return {
      credentials: formatCredentialsDto(credRow, compliance),
      compliance,
      documents: docRows.map((d) => ({
        id: d.id,
        docType: d.doc_type,
        fileName: d.file_name,
        uploadedAt: safeIsoUtc(d.uploaded_at),
        status: d.status || 'pending_review',
        rejectionReason: d.rejection_reason || null,
        expiryDate: formatDateOnly(d.expiry_date),
        reviewNotes: d.review_notes || null,
      })),
    };
  });
}

export async function upsertProviderCredentials(
  providerOrUserId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();

  const qualificationTitle = String(
    payload.qualification_title ?? payload.qualificationTitle ?? ''
  ).trim();
  const councilName = String(payload.council_name ?? payload.councilName ?? '').trim();
  const registrationNumber = String(
    payload.registration_number ?? payload.registrationNumber ?? ''
  ).trim();
  const rawGovType = String(
    payload.government_id_type ?? payload.governmentIdType ?? 'AADHAAR'
  )
    .trim()
    .toUpperCase() as GovernmentIdType;
  const governmentIdMasked = String(
    payload.government_id_masked ?? payload.governmentIdMasked ?? ''
  ).trim();
  const issueDate = parseYyyyMmDdOptional(
    payload.issue_date ?? payload.issueDate,
    'Issue date'
  );
  const expiryDate = parseYyyyMmDdOptional(
    payload.expiry_date ?? payload.expiryDate,
    'Expiry date'
  );

  if (!qualificationTitle) {
    throw new HttpError(400, 'Qualification title is required.');
  }
  if (!councilName) {
    throw new HttpError(400, 'Medical / Nursing Council name is required.');
  }
  if (!registrationNumber) {
    throw new HttpError(400, 'Registration / License number is required.');
  }
  if (!VALID_GOV_ID_TYPES.has(rawGovType)) {
    throw new HttpError(
      400,
      'government_id_type must be AADHAAR, PAN, PASSPORT, or DRIVING_LICENSE.'
    );
  }
  if (issueDate && expiryDate && expiryDate < issueDate) {
    throw new HttpError(400, 'Expiry date cannot be earlier than issue date.');
  }

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) {
      throw new HttpError(404, 'Provider profile not found.');
    }
    const providerId = String(prov.id);

    const dupReg = await queryOne(
      conn,
      `SELECT provider_id FROM provider_credentials
       WHERE registration_number = ? AND provider_id <> ?
       LIMIT 1;`,
      [registrationNumber, providerId]
    );
    if (dupReg) {
      throw new HttpError(409, 'This registration number is already linked to another provider account.');
    }

    const existing = await queryOne(
      conn,
      'SELECT * FROM provider_credentials WHERE provider_id = ? LIMIT 1 FOR UPDATE;',
      [providerId]
    );

    const sensitiveChanged =
      !existing ||
      String(existing.qualification_title || '') !== qualificationTitle ||
      String(existing.council_name || '') !== councilName ||
      String(existing.registration_number || '') !== registrationNumber ||
      String(existing.government_id_type || '') !== rawGovType ||
      String(existing.government_id_masked || '') !== governmentIdMasked ||
      formatDateOnly(existing.issue_date) !== issueDate ||
      formatDateOnly(existing.expiry_date) !== expiryDate;

    const todayStr = new Date().toISOString().slice(0, 10);
    const isPastExpiry = Boolean(expiryDate && expiryDate < todayStr);
    const existingStatus = String(existing?.verification_status || 'UNVERIFIED').toUpperCase();

    let nextCredStatus: CredentialVerificationStatus = existingStatus as CredentialVerificationStatus;
    if (isPastExpiry) {
      nextCredStatus = 'EXPIRED';
    } else if (sensitiveChanged || ['UNVERIFIED', 'REJECTED', 'EXPIRED'].includes(existingStatus)) {
      nextCredStatus = 'PENDING_REVIEW';
    }

    if (existing) {
      await executeStmt(
        conn,
        `UPDATE provider_credentials
         SET qualification_title = ?,
             council_name = ?,
             registration_number = ?,
             government_id_type = ?,
             government_id_masked = ?,
             issue_date = ?,
             expiry_date = ?,
             verification_status = ?,
             admin_remarks = CASE WHEN ? = 'PENDING_REVIEW' THEN NULL ELSE admin_remarks END,
             verified_at = CASE WHEN ? = 'PENDING_REVIEW' THEN NULL ELSE verified_at END
         WHERE provider_id = ?;`,
        [
          qualificationTitle,
          councilName,
          registrationNumber,
          rawGovType,
          governmentIdMasked || null,
          issueDate,
          expiryDate,
          nextCredStatus,
          nextCredStatus,
          nextCredStatus,
          providerId,
        ]
      );
    } else {
      await executeStmt(
        conn,
        `INSERT INTO provider_credentials (
           provider_id, qualification_title, council_name, registration_number,
           government_id_type, government_id_masked, issue_date, expiry_date, verification_status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          providerId,
          qualificationTitle,
          councilName,
          registrationNumber,
          rawGovType,
          governmentIdMasked || null,
          issueDate,
          expiryDate,
          nextCredStatus,
        ]
      );
    }

    if (sensitiveChanged || nextCredStatus === 'PENDING_REVIEW' || nextCredStatus === 'EXPIRED') {
      await executeStmt(
        conn,
        `UPDATE providers
         SET verification_status = CASE WHEN ? = 'PENDING_REVIEW' THEN 'pending_review' ELSE verification_status END,
             license_expires_at = ?,
             is_dispatch_eligible = 0
         WHERE id = ?;`,
        [nextCredStatus, expiryDate, providerId]
      );
    }

    // Keep provider_profiles synchronized for Admin Console inspection
    await executeStmt(
      conn,
      `UPDATE provider_profiles
       SET licence_number = ?,
           issuing_body = ?,
           qualifications = ?
       WHERE user_id = ?;`,
      [registrationNumber, councilName, qualificationTitle, prov.user_id]
    );

    const { credRow, compliance } = await evaluateProviderComplianceInConn(conn, providerId);
    return {
      credentials: formatCredentialsDto(credRow, compliance),
      compliance,
    };
  });
}

export async function recordCredentialDocumentUpload(opts: {
  providerOrUserId: string;
  docType: CredentialDocType;
  fileUrl: string;
  fileName: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { providerOrUserId, docType, fileUrl, fileName } = opts;

  const colMap: Record<CredentialDocType, { credCol: string; legacyDocType: string }> = {
    license: { credCol: 'license_doc_url', legacyDocType: 'Medical License' },
    gov_id: { credCol: 'gov_id_doc_url', legacyDocType: 'Government ID' },
    police_verification: {
      credCol: 'police_doc_url',
      legacyDocType: 'Police Verification Certificate',
    },
  };
  const cfg = colMap[docType];
  if (!cfg) {
    throw new HttpError(400, "doc_type must be 'license', 'gov_id', or 'police_verification'.");
  }

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) {
      throw new HttpError(404, 'Provider profile not found.');
    }
    const providerId = String(prov.id);

    await executeStmt(
      conn,
      `INSERT IGNORE INTO provider_credentials (provider_id, verification_status)
       VALUES (?, 'UNVERIFIED');`,
      [providerId]
    );

    const existing = await queryOne(
      conn,
      'SELECT * FROM provider_credentials WHERE provider_id = ? LIMIT 1 FOR UPDATE;',
      [providerId]
    );
    const currentStatus = String(existing?.verification_status || 'UNVERIFIED').toUpperCase();
    const nextStatus: CredentialVerificationStatus =
      currentStatus === 'EXPIRED' ? 'EXPIRED' : 'PENDING_REVIEW';

    if (docType === 'police_verification') {
      await executeStmt(
        conn,
        `UPDATE provider_credentials
         SET police_doc_url = ?,
             police_verification_status = 'PENDING',
             verification_status = ?,
             verified_at = CASE WHEN ? = 'PENDING_REVIEW' THEN NULL ELSE verified_at END
         WHERE provider_id = ?;`,
        [fileUrl, nextStatus, nextStatus, providerId]
      );
    } else {
      await executeStmt(
        conn,
        `UPDATE provider_credentials
         SET ${cfg.credCol} = ?,
             verification_status = ?,
             verified_at = CASE WHEN ? = 'PENDING_REVIEW' THEN NULL ELSE verified_at END
         WHERE provider_id = ?;`,
        [fileUrl, nextStatus, nextStatus, providerId]
      );
    }

    await executeStmt(
      conn,
      `UPDATE providers
       SET verification_status = CASE WHEN ? = 'PENDING_REVIEW' THEN 'pending_review' ELSE verification_status END,
           is_dispatch_eligible = 0
       WHERE id = ?;`,
      [nextStatus, providerId]
    );

    const docId = `doc-${base36Now()}`;
    await executeStmt(
      conn,
      `INSERT INTO provider_documents (id, provider_id, doc_type, file_name, status, uploaded_at, created_at)
       VALUES (?, ?, ?, ?, 'pending_review', NOW(), NOW());`,
      [docId, providerId, cfg.legacyDocType, fileName]
    );

    const { credRow, compliance } = await evaluateProviderComplianceInConn(conn, providerId);
    return {
      docType,
      fileUrl,
      fileName,
      documentId: docId,
      credentials: formatCredentialsDto(credRow, compliance),
      compliance,
    };
  });
}

export async function setProviderDutyStatus(
  providerOrUserId: string,
  requestedAvailable: boolean
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { compliance } = await evaluateProviderComplianceInConn(conn, providerOrUserId);
    const providerId = compliance.providerId;

    if (requestedAvailable && !compliance.isDispatchEligible) {
      throw new HttpError(
        403,
        compliance.blockReason ||
          'Credential verification pending or expired. Please complete and verify your credentials before going online.'
      );
    }

    await executeStmt(conn, 'UPDATE providers SET is_available = ? WHERE id = ?;', [
      requestedAvailable ? 1 : 0,
      providerId,
    ]);
    await executeStmt(
      conn,
      `UPDATE provider_live_locations
       SET duty_status = ?
       WHERE provider_id = ?
         AND (duty_status IS NULL OR duty_status IN ('offline', 'online_idle'));`,
      [requestedAvailable ? 'online_idle' : 'offline', providerId]
    );

    return {
      success: true,
      id: providerId,
      isAvailable: requestedAvailable,
      isDispatchEligible: compliance.isDispatchEligible,
      compliance: {
        ...compliance,
        isAvailable: requestedAvailable,
      },
    };
  });
}

function maskPanNumber(rawPan: string | null | undefined): string | null {
  const clean = String(rawPan || '').trim().toUpperCase();
  if (!clean) return null;
  if (clean.length === 10) return `XXXXX${clean.slice(5)}`;
  if (clean.length > 4) return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
  return clean;
}

function resolveBankVerificationStatus(row: Record<string, any> | null): 'NOT_ADDED' | 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' {
  if (!row) return 'NOT_ADDED';
  const penny = String(row.penny_drop_status || '').toLowerCase();
  if (penny === 'verified') return 'VERIFIED';
  if (penny === 'failed') return 'REJECTED';
  const raw = String(row.verification_status || '').toUpperCase();
  if (raw === 'VERIFIED' || raw === 'REJECTED' || raw === 'PENDING_REVIEW') return raw;
  return 'PENDING_REVIEW';
}

export async function getProviderBankDetails(providerOrUserId: string): Promise<Record<string, any> | null> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const row = await queryOne(
      conn,
      `SELECT id, provider_id, account_holder_name, bank_name, account_number_masked,
              ifsc_code, upi_id, pan_number, pan_number_masked, penny_drop_status,
              verification_status, verified_at, created_at, updated_at
       FROM provider_bank_accounts
       WHERE provider_id = ?
       LIMIT 1;`,
      [prov.id]
    );
    if (!row) return null;
    const panMasked = row.pan_number_masked || maskPanNumber(row.pan_number);
    return {
      id: row.id,
      providerId: row.provider_id,
      accountHolderName: row.account_holder_name,
      bankName: row.bank_name || '',
      accountNumberMasked: row.account_number_masked || null,
      ifscCode: row.ifsc_code || null,
      upiId: row.upi_id || '',
      panNumberMasked: panMasked,
      hasPan: Boolean(panMasked),
      pennyDropStatus: row.penny_drop_status || 'pending',
      verificationStatus: resolveBankVerificationStatus(row),
      verifiedAt: safeIsoUtc(row.verified_at),
      createdAt: safeIsoUtc(row.created_at),
      updatedAt: safeIsoUtc(row.updated_at),
    };
  });
}

export async function upsertProviderBankDetails(
  providerOrUserId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const holder = String(payload.accountHolderName || payload.account_holder_name || '').trim();
  const bankName = String(payload.bankName || payload.bank_name || '').trim() || null;
  const rawAccount = String(payload.accountNumber || payload.account_number || '').trim();
  const ifsc = String(payload.ifscCode || payload.ifsc_code || '').trim().toUpperCase() || null;
  const upiId = String(payload.upiId || payload.upi_id || '').trim() || null;
  const rawPan = String(payload.panNumber || payload.pan_number || '').trim().toUpperCase();

  if (upiId && !/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
    throw new HttpError(400, 'Invalid UPI ID format (e.g. name@okaxis).');
  }
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    throw new HttpError(400, 'Invalid IFSC code format (expected 11 characters like HDFC0001234).');
  }
  if (rawPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(rawPan)) {
    throw new HttpError(400, 'Invalid PAN format (expected 10 characters like ABCDE1234F).');
  }

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const providerId = String(prov.id);

    const existing = await queryOne(
      conn,
      'SELECT * FROM provider_bank_accounts WHERE provider_id = ? LIMIT 1 FOR UPDATE;',
      [providerId]
    );

    const effectiveHolder = holder || String(existing?.account_holder_name || prov.user_name || '').trim();
    if (!effectiveHolder) {
      throw new HttpError(400, 'Account holder / legal name is required.');
    }

    let masked: string | null = existing?.account_number_masked ? String(existing.account_number_masked) : null;
    let encrypted: string | null = existing?.account_number_encrypted ?? null;

    if (rawAccount) {
      const cleanAcct = rawAccount.replace(/\s+/g, '');
      if (cleanAcct.length < 6 || !/^\d{6,20}$/.test(cleanAcct)) {
        throw new HttpError(400, 'Bank account number must contain 6 to 20 digits.');
      }
      if (!ifsc) {
        throw new HttpError(400, 'IFSC code is required when saving a bank account.');
      }
      masked = maskAccountNumber(cleanAcct);
      encrypted = fernetEncryptAccount(cleanAcct);
    }

    if (ifsc && !masked) {
      throw new HttpError(400, 'Bank account number is required when providing an IFSC code.');
    }

    const hasBank = Boolean(masked && ifsc);
    const hasUpi = Boolean(upiId);
    if (!hasBank && !hasUpi) {
      throw new HttpError(400, 'Provide a valid UPI ID or complete bank account details.');
    }

    const panValue = rawPan || (existing?.pan_number ? String(existing.pan_number).toUpperCase() : null);
    const panMasked = rawPan
      ? maskPanNumber(rawPan)
      : existing?.pan_number_masked || maskPanNumber(existing?.pan_number);
    const bankId = existing ? String(existing.id) : `bnk-${base36Now()}`;

    if (existing) {
      await executeStmt(
        conn,
        `UPDATE provider_bank_accounts
         SET account_holder_name = ?,
             bank_name = ?,
             account_number_masked = ?,
             account_number_encrypted = ?,
             ifsc_code = ?,
             upi_id = ?,
             pan_number = ?,
             pan_number_masked = ?,
             penny_drop_status = 'pending',
             verification_status = 'PENDING_REVIEW',
             verified_by = NULL,
             verified_at = NULL
         WHERE id = ?;`,
        [effectiveHolder, bankName, masked, encrypted, ifsc, upiId, panValue, panMasked, bankId]
      );
    } else {
      await executeStmt(
        conn,
        `INSERT INTO provider_bank_accounts (
           id, provider_id, account_holder_name, bank_name, account_number_masked, account_number_encrypted,
           ifsc_code, upi_id, pan_number, pan_number_masked, penny_drop_status, verification_status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'PENDING_REVIEW', NOW());`,
        [bankId, providerId, effectiveHolder, bankName, masked, encrypted, ifsc, upiId, panValue, panMasked]
      );
    }

    return {
      id: bankId,
      providerId,
      accountHolderName: effectiveHolder,
      bankName: bankName || '',
      accountNumberMasked: masked,
      ifscCode: ifsc,
      upiId: upiId || '',
      panNumberMasked: panMasked,
      hasPan: Boolean(panMasked),
      pennyDropStatus: 'pending',
      verificationStatus: 'PENDING_REVIEW',
      verifiedAt: null,
    };
  });
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function normalizeTimeHhMm(raw: unknown, fallback = '08:00'): string {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return fallback;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export async function ensureProviderShiftsInConn(
  conn: DbConnection,
  providerId: string
): Promise<Array<{ dayOfWeek: number; dayLabel: string; isActive: boolean; startTime: string; endTime: string }>> {
  let rows = await queryAll(
    conn,
    `SELECT day_of_week, is_active, start_time, end_time
     FROM provider_shifts
     WHERE provider_id = ?
     ORDER BY day_of_week ASC;`,
    [providerId]
  );

  if (rows.length < 7) {
    for (let day = 0; day < 7; day++) {
      await executeStmt(
        conn,
        `INSERT IGNORE INTO provider_shifts (provider_id, day_of_week, is_active, start_time, end_time)
         VALUES (?, ?, 1, '08:00:00', '20:00:00');`,
        [providerId, day]
      );
    }
    rows = await queryAll(
      conn,
      `SELECT day_of_week, is_active, start_time, end_time
       FROM provider_shifts
       WHERE provider_id = ?
       ORDER BY day_of_week ASC;`,
      [providerId]
    );
  }

  return rows.map((r) => {
    const dow = Math.max(0, Math.min(6, Number(r.day_of_week || 0)));
    return {
      dayOfWeek: dow,
      dayLabel: DAY_LABELS[dow] || `Day ${dow}`,
      isActive: Boolean(r.is_active),
      startTime: normalizeTimeHhMm(r.start_time, '08:00'),
      endTime: normalizeTimeHhMm(r.end_time, '20:00'),
    };
  });
}

export async function getProviderAvailabilitySettings(
  providerOrUserId: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { provider, compliance } = await evaluateProviderComplianceInConn(conn, providerOrUserId);
    const providerId = compliance.providerId;
    const shifts = await ensureProviderShiftsInConn(conn, providerId);
    const liveLoc = await queryOne(
      conn,
      'SELECT latitude, longitude FROM provider_live_locations WHERE provider_id = ? LIMIT 1;',
      [providerId]
    );

    const baseLat =
      provider.base_latitude !== null && provider.base_latitude !== undefined
        ? num(provider.base_latitude)
        : liveLoc?.latitude !== null && liveLoc?.latitude !== undefined
        ? num(liveLoc.latitude)
        : null;
    const baseLng =
      provider.base_longitude !== null && provider.base_longitude !== undefined
        ? num(provider.base_longitude)
        : liveLoc?.longitude !== null && liveLoc?.longitude !== undefined
        ? num(liveLoc.longitude)
        : null;

    return {
      providerId,
      serviceRadiusKm:
        provider.service_radius_km !== null && provider.service_radius_km !== undefined
          ? num(provider.service_radius_km, 8.0)
          : 8.0,
      pauseNewRequests: Boolean(provider.pause_new_requests),
      acceptQueuedVisits:
        provider.accept_queued_visits === null || provider.accept_queued_visits === undefined
          ? true
          : Boolean(provider.accept_queued_visits),
      baseLatitude: baseLat,
      baseLongitude: baseLng,
      baseLocalityLabel: provider.base_locality_label || provider.current_location_name || '',
      hourlyRate: num(provider.hourly_rate),
      isAvailable: compliance.isAvailable,
      isDispatchEligible: compliance.isDispatchEligible,
      shifts,
    };
  });
}

export async function updateProviderAvailabilitySettings(
  providerOrUserId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();

  const rawRadius = payload.serviceRadiusKm ?? payload.service_radius_km;
  let parsedRadius: number | null = null;
  if (rawRadius !== undefined && rawRadius !== null && rawRadius !== '') {
    const r = Number(rawRadius);
    if (!Number.isFinite(r) || r < 2.0 || r > 25.0) {
      throw new HttpError(400, 'Service radius must be between 2.0 km and 25.0 km.');
    }
    parsedRadius = Math.round(r * 10) / 10;
  }

  const rawLat = payload.baseLatitude ?? payload.base_latitude;
  const rawLng = payload.baseLongitude ?? payload.base_longitude;
  let baseLat: number | null | undefined = undefined;
  let baseLng: number | null | undefined = undefined;
  if (rawLat !== undefined) {
    if (rawLat === null || rawLat === '') {
      baseLat = null;
    } else {
      const n = Number(rawLat);
      if (!Number.isFinite(n) || n < -90 || n > 90) {
        throw new HttpError(400, 'baseLatitude must be between -90 and 90.');
      }
      baseLat = n;
    }
  }
  if (rawLng !== undefined) {
    if (rawLng === null || rawLng === '') {
      baseLng = null;
    } else {
      const n = Number(rawLng);
      if (!Number.isFinite(n) || n < -180 || n > 180) {
        throw new HttpError(400, 'baseLongitude must be between -180 and 180.');
      }
      baseLng = n;
    }
  }

  const rawLoc = payload.baseLocalityLabel ?? payload.base_locality_label;
  const baseLocalityLabel =
    rawLoc !== undefined ? (String(rawLoc || '').trim().slice(0, 160) || null) : undefined;

  const rawPause = payload.pauseNewRequests ?? payload.pause_new_requests;
  const pauseNewRequests = typeof rawPause === 'boolean' ? rawPause : undefined;

  const rawQueued = payload.acceptQueuedVisits ?? payload.accept_queued_visits;
  const acceptQueuedVisits = typeof rawQueued === 'boolean' ? rawQueued : undefined;

  const rawRate = payload.hourlyRate ?? payload.hourly_rate;
  let hourlyRate: number | undefined = undefined;
  if (rawRate !== undefined && rawRate !== null && rawRate !== '') {
    const hr = Number(rawRate);
    if (!Number.isFinite(hr) || hr < 0) {
      throw new HttpError(400, 'Hourly rate must be a non-negative number.');
    }
    hourlyRate = Math.round(hr);
  }

  const shiftsInput = Array.isArray(payload.shifts) ? payload.shifts : null;
  const validatedShifts: Array<{ dayOfWeek: number; isActive: boolean; startTime: string; endTime: string }> = [];
  if (shiftsInput) {
    for (const s of shiftsInput) {
      if (!s || typeof s !== 'object') continue;
      const dow = Number(s.dayOfWeek ?? s.day_of_week);
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
        throw new HttpError(400, 'Shift dayOfWeek must be an integer from 0 (Mon) to 6 (Sun).');
      }
      const isActive = s.isActive !== undefined ? Boolean(s.isActive) : Boolean(s.is_active ?? true);
      const startTime = normalizeTimeHhMm(s.startTime ?? s.start_time, '');
      const endTime = normalizeTimeHhMm(s.endTime ?? s.end_time, '');
      if (!startTime || !endTime) {
        throw new HttpError(400, `Invalid time format for day ${dow}. Expected HH:MM.`);
      }
      if (isActive && startTime >= endTime) {
        throw new HttpError(400, `End time must be after start time for ${DAY_LABELS[dow]}.`);
      }
      validatedShifts.push({ dayOfWeek: dow, isActive, startTime, endTime });
    }
  }

  return withTransaction(async (conn) => {
    const { provider, compliance } = await evaluateProviderComplianceInConn(conn, providerOrUserId);
    const providerId = compliance.providerId;

    await executeStmt(
      conn,
      `UPDATE providers
       SET service_radius_km = COALESCE(?, service_radius_km),
           pause_new_requests = COALESCE(?, pause_new_requests),
           accept_queued_visits = COALESCE(?, accept_queued_visits),
           base_latitude = CASE WHEN ? = 1 THEN ? ELSE base_latitude END,
           base_longitude = CASE WHEN ? = 1 THEN ? ELSE base_longitude END,
           base_locality_label = CASE WHEN ? = 1 THEN ? ELSE base_locality_label END,
           current_location_name = CASE WHEN ? = 1 AND ? IS NOT NULL THEN ? ELSE current_location_name END,
           hourly_rate = COALESCE(?, hourly_rate)
       WHERE id = ?;`,
      [
        parsedRadius,
        pauseNewRequests !== undefined ? (pauseNewRequests ? 1 : 0) : null,
        acceptQueuedVisits !== undefined ? (acceptQueuedVisits ? 1 : 0) : null,
        baseLat !== undefined ? 1 : 0,
        baseLat ?? null,
        baseLng !== undefined ? 1 : 0,
        baseLng ?? null,
        baseLocalityLabel !== undefined ? 1 : 0,
        baseLocalityLabel ?? null,
        baseLocalityLabel !== undefined ? 1 : 0,
        baseLocalityLabel ?? null,
        baseLocalityLabel ?? null,
        hourlyRate ?? null,
        providerId,
      ]
    );

    if (baseLat !== undefined && baseLat !== null && baseLng !== undefined && baseLng !== null) {
      await executeStmt(
        conn,
        `INSERT INTO provider_live_locations (provider_id, latitude, longitude, duty_status, last_ping_at)
         VALUES (?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           latitude = COALESCE(latitude, VALUES(latitude)),
           longitude = COALESCE(longitude, VALUES(longitude));`,
        [providerId, baseLat, baseLng, provider.is_available ? 'online_idle' : 'offline']
      );
    }

    await ensureProviderShiftsInConn(conn, providerId);
    for (const sh of validatedShifts) {
      await executeStmt(
        conn,
        `INSERT INTO provider_shifts (provider_id, day_of_week, is_active, start_time, end_time)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           is_active = VALUES(is_active),
           start_time = VALUES(start_time),
           end_time = VALUES(end_time);`,
        [providerId, sh.dayOfWeek, sh.isActive ? 1 : 0, `${sh.startTime}:00`, `${sh.endTime}:00`]
      );
    }

    const refreshedRow = await resolveProviderRow(conn, providerId);
    const shifts = await ensureProviderShiftsInConn(conn, providerId);
    const pRow = refreshedRow || provider;
    return {
      success: true,
      settings: {
        providerId,
        serviceRadiusKm: num(pRow.service_radius_km, 8.0),
        pauseNewRequests: Boolean(pRow.pause_new_requests),
        acceptQueuedVisits:
          pRow.accept_queued_visits === null || pRow.accept_queued_visits === undefined
            ? true
            : Boolean(pRow.accept_queued_visits),
        baseLatitude:
          pRow.base_latitude !== null && pRow.base_latitude !== undefined ? num(pRow.base_latitude) : null,
        baseLongitude:
          pRow.base_longitude !== null && pRow.base_longitude !== undefined ? num(pRow.base_longitude) : null,
        baseLocalityLabel: pRow.base_locality_label || pRow.current_location_name || '',
        hourlyRate: num(pRow.hourly_rate),
        isAvailable: compliance.isAvailable,
        isDispatchEligible: compliance.isDispatchEligible,
        shifts,
      },
    };
  });
}

export async function toggleProviderPauseRequests(
  providerOrUserId: string,
  pauseNewRequests: boolean
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) {
      throw new HttpError(404, 'Provider profile not found.');
    }
    const providerId = String(prov.id);
    await executeStmt(conn, 'UPDATE providers SET pause_new_requests = ? WHERE id = ?;', [
      pauseNewRequests ? 1 : 0,
      providerId,
    ]);
    return {
      success: true,
      providerId,
      pauseNewRequests,
    };
  });
}

