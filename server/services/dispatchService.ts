import {closeProcedures} from './procedureItems.ts';
import {recordSweep} from './operations.ts';
import {coversSkills,requiredSkills,withinShift,eligibleForServices} from './eligibility.ts';
import {withoutVisitCodes} from './responsePolicy.ts';
import {
  ACCEPTANCE_WINDOW_SECONDS,
  ACTIVE_PROVIDER_BOOKING_STATUSES,
  PRE_ACCEPTANCE_REDACTION_STATUSES,
} from '../config.ts';
import {
  base36Now,
  calculateEtaMinutes,
  calculateHaversineDistance,
  extractLocalityAreaName,
  randomInt,
} from '../algorithms.ts';
import {
  executeStmt,
  num,
  queryAll,
  queryOne,
  safeDateStr,
  safeIsoUtc,
  safeJsonParse,
  withConnection,
  withTransaction,
} from '../db.ts';
import type { DbConnection, DbRow } from '../db.ts';
import { emitRealtimeEvent } from '../realtime.ts';

export const ACTIVE_STATUS_SQL_LIST = ACTIVE_PROVIDER_BOOKING_STATUSES.map(
  (s) => `'${s}'`
).join(', ');

const OTP_VISIBLE_STATUSES = new Set([
  'accepted',
  'assigned',
  'confirmed',
  'enroute',
  'en_route',
  'on_the_way',
  'arrived',
  'arriving',
]);

const CHECKOUT_OTP_VISIBLE_STATUSES = new Set([
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
]);

export const PROVIDER_EXCLUSIVITY_SQL = `
  p.is_available = 1
  AND COALESCE(p.pause_new_requests, 0) = 0
  AND u.role = 'provider'
  AND COALESCE(u.account_status, 'active') = 'active'
  AND COALESCE(p.verification_status, 'pending_review') = 'approved'
  AND COALESCE(p.is_dispatch_eligible, 0) = 1
  AND (p.license_expires_at IS NULL OR p.license_expires_at >= CURDATE())
  AND NOT EXISTS (
    SELECT 1 FROM provider_documents pd_rej
    WHERE pd_rej.provider_id = p.id
      AND pd_rej.status = 'rejected'
      AND NOT EXISTS (
        SELECT 1 FROM provider_documents pd_ok
        WHERE pd_ok.provider_id = p.id
          AND pd_ok.status = 'verified'
      )
  )
  AND NOT EXISTS (
    SELECT 1 FROM bookings b_act
    WHERE b_act.provider_id = p.id
      AND LOWER(b_act.status) IN (${ACTIVE_STATUS_SQL_LIST})
  )
  AND NOT EXISTS (
    SELECT 1 FROM visit_dispatch_attempts vda_act
    WHERE vda_act.provider_id = p.id
      AND vda_act.outcome = 'pending'
      AND vda_act.expires_at > NOW()
  )
  AND NOT EXISTS (
    SELECT 1 FROM booking_requests br_act
    WHERE br_act.provider_id = p.id
      AND br_act.status = 'PENDING'
      AND br_act.expires_at > NOW()
  )
`;

let lastSweepMs = 0;
let activeSweepPromise: Promise<void> | null = null;

function isValidCoord(lat: unknown, lng: unknown): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  return !(Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001);
}

function parseExpectedDurationMinutes(careDuration: unknown, bookingItems: unknown): number {
  const text = String(careDuration || '').trim();
  if (text) {
    const hrMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours|h)\b/i);
    if (hrMatch) {
      const hrs = Number.parseFloat(hrMatch[1]);
      if (Number.isFinite(hrs) && hrs > 0) return Math.min(240, Math.max(15, Math.round(hrs * 60)));
    }
    const minMatch = text.match(/(\d+)\s*(?:min|mins|minute|minutes|m)\b/i);
    if (minMatch) {
      const mins = Number.parseInt(minMatch[1], 10);
      if (Number.isFinite(mins) && mins > 0) return Math.min(240, Math.max(15, mins));
    }
  }
  const items = Array.isArray(bookingItems) ? bookingItems : [];
  let sumMins = 0;
  for (const it of items) {
    if (it && typeof it === 'object') {
      const qty = Math.max(1, Number(it.quantity || 1) || 1);
      const dur = Number(it.durationMinutes || it.duration_minutes || 0);
      if (Number.isFinite(dur) && dur > 0) sumMins += dur * qty;
    }
  }
  if (sumMins > 0) return Math.min(240, Math.max(15, Math.round(sumMins)));
  return 45;
}

function buildBookingServicesSummary(booking: DbRow): {
  subcategories: string[];
  servicesSummary: Array<{ name: string; category: string; price: number; durationMinutes: number; quantity: number }>;
} {
  const parsed = safeJsonParse(booking.booking_items);
  const items = Array.isArray(parsed) ? parsed : [];
  const subcategories: string[] = [];
  const servicesSummary: Array<{
    name: string;
    category: string;
    price: number;
    durationMinutes: number;
    quantity: number;
  }> = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.serviceName || item.name || item.title || '').trim();
    const category = String(item.category || booking.category || 'Clinical Care').trim();
    const qty = Math.max(1, Number(item.quantity || 1) || 1);
    const price = num(item.price ?? item.unitPrice ?? 0);
    const durationMinutes = Number(item.durationMinutes || item.duration_minutes || 30) || 30;
    if (name) {
      subcategories.push(qty > 1 ? `${name} × ${qty}` : name);
      servicesSummary.push({ name, category, price, durationMinutes, quantity: qty });
    }
  }

  if (!subcategories.length && booking.service_name) {
    const name = String(booking.service_name).trim();
    subcategories.push(name);
    servicesSummary.push({
      name,
      category: String(booking.category || 'Clinical Care'),
      price: num(booking.subtotal || booking.total_amount),
      durationMinutes: parseExpectedDurationMinutes(booking.care_duration, null),
      quantity: 1,
    });
  }

  return { subcategories, servicesSummary };
}

export function redactBookingForPreAcceptanceProvider(booking: Record<string, any> | null): Record<string, any> | null {
  if (!booking) return null;
  const statusLower = String(booking.status || '').toLowerCase();
  const isUnaccepted =
    PRE_ACCEPTANCE_REDACTION_STATUSES.has(statusLower) ||
    ['declined', 'timed_out'].includes(String(booking.dispatchOutcome || '').toLowerCase());
  if (!isUnaccepted) return withoutVisitCodes(booking);
  const locality = extractLocalityAreaName(booking.patientAddress || booking.deliveryAddress);
  return {
    id: booking.id, status: booking.status, providerId: booking.providerId,
    serviceName: booking.serviceName, totalAmount: booking.totalAmount,
    scheduledAt: booking.scheduledAt, dispatchOutcome: booking.dispatchOutcome,
    items: Array.isArray(booking.items) ? booking.items.map(({serviceId,title,quantity}:any)=>({serviceId,title,quantity})) : [],
    patientName: 'Verified Patient',
    patientPhone: '',
    patientAddress: locality,
    deliveryAddress: locality,
    localityAreaName: locality,
    patientRedacted: true,
  };
}

export function mapBookingRow(b: DbRow): Record<string, any> {
  const subtotal = num(b.subtotal);
  const platformFee = num(b.platform_fee);
  const discount = num(b.discount);
  const baseTotalAmount = num(b.total_amount);
  const addonTotalAmount = num(b.addon_total_amount);
  const finalTotalAmount =
    b.final_total_amount !== null && b.final_total_amount !== undefined
      ? num(b.final_total_amount)
      : baseTotalAmount + addonTotalAmount;
  const effectiveTotalAmount = finalTotalAmount > 0 ? finalTotalAmount : baseTotalAmount;
  const statusLower = String(b.status || '').toLowerCase();
  const items = safeJsonParse(b.booking_items);
  const rawOtp = String(b.start_service_otp || '').trim() || null;
  const visibleOtp = OTP_VISIBLE_STATUSES.has(statusLower) ? rawOtp : null;
  const rawCheckoutOtp = String(b.complete_service_otp || '').trim() || null;
  const visibleCheckoutOtp = CHECKOUT_OTP_VISIBLE_STATUSES.has(statusLower) ? rawCheckoutOtp : null;

  return {
    id: b.id,
    patientId: b.patient_id,
    familyMemberId: b.family_member_id ?? null,
    serviceId: b.service_id || '',
    serviceName: b.service_name || 'Healthcare Visit',
    category: b.category || 'clinical_procedures',
    serviceType: b.service_type || 'Home Visit',
    patientName: b.patient_name || 'Patient User',
    patientPhone: b.patient_phone || '',
    patientAddress: b.delivery_address || '',
    scheduledAt:safeIsoUtc(b.scheduled_start),
    date: b.date || safeDateStr(b.scheduled_date, b.created_at),
    timeSlot: b.time_slot || 'Immediate',
    status: b.status,
    providerId: b.provider_id,
    providerName: b.provider_name,
    basePrice: subtotal,
    platformFee,
    discount,
    addons: [],
    baseTotalAmount,
    addonTotalAmount,
    finalTotalAmount: effectiveTotalAmount,
    totalAmount: effectiveTotalAmount,
    providerPayout: Math.max(0, effectiveTotalAmount - platformFee),
    paymentMethod: b.payment_method || 'upi',
    paymentStatus: b.payment_status || 'pending',
    medicalNotes: b.medical_notes || '',
    intakeIntent: b.intake_intent || '',
    careDuration: b.care_duration || '',
    assignmentMode: String(b.assignment_mode || 'AUTO').toUpperCase(),
    startServiceOtp: visibleOtp,
    completeServiceOtp: visibleCheckoutOtp,
    otpCode: visibleOtp,
    start_otp: visibleOtp,
    visit_otp: visibleOtp,
    serviceStartedAt: safeIsoUtc(b.service_started_at),
    checkinOtpVerifiedAt:safeIsoUtc(b.checkin_otp_verified_at),
    serviceEndedAt: safeIsoUtc(b.service_ended_at),
    isQueuedFollowup: Boolean(b.is_queued_followup),
    precedingBookingId: b.preceding_booking_id ?? null,
    estimatedQueueStartAt: safeIsoUtc(b.estimated_queue_start_at),
    cancelledBy: b.cancelled_by ?? null,
    cancelledAt: safeIsoUtc(b.cancelled_at),
    cancelReason: b.cancel_reason ?? null,
    requestExpiresAt: safeIsoUtc(b.request_expires_at),
    currentEtaMinutes: b.current_eta_minutes==null?undefined:Number(b.current_eta_minutes),
    bookingItems: statusLower==='completed' && Array.isArray(items) ? closeProcedures(items) : items,
    vitalsRecorded: safeJsonParse(b.vitals_recorded),
    locationFrozen:Boolean(b.location_frozen),
    patientLat:b.delivery_latitude==null?null:Number(b.delivery_latitude),
    patientLng:b.delivery_longitude==null?null:Number(b.delivery_longitude),
    addressId: b.address_id ?? null,
    isCompletedByProvider: Boolean(b.is_completed_by_provider),
    completedByProviderAt: safeIsoUtc(b.completed_by_provider_at),
    isCompletedByPatient: Boolean(b.is_completed_by_patient),
    completedByPatientAt: safeIsoUtc(b.completed_by_patient_at),
    has_review: false,
    hasReview: false,
    review: null,
    createdAt: safeIsoUtc(b.created_at),
  };
}

export async function resolvePatientCoordinates(
  conn: DbConnection,
  bookingRowOrOpts?: DbRow | { bookingRow?: DbRow | null; addressId?: string | null; patientId?: string | null } | null,
  addressId?: string | null,
  patientId?: string | null
): Promise<[number | null, number | null]> {
  const isOpts =
    bookingRowOrOpts &&
    typeof bookingRowOrOpts === 'object' &&
    ('bookingRow' in bookingRowOrOpts || 'addressId' in bookingRowOrOpts || 'patientId' in bookingRowOrOpts);
  const bookingRow = isOpts ? (bookingRowOrOpts as any).bookingRow ?? null : (bookingRowOrOpts as DbRow | null);
  const resolvedAddressId = addressId || (isOpts ? (bookingRowOrOpts as any).addressId : null) || bookingRow?.address_id;
  const resolvedPatientId = patientId || (isOpts ? (bookingRowOrOpts as any).patientId : null) || bookingRow?.patient_id;

  if(bookingRow?.location_frozen) return [bookingRow.delivery_latitude==null?null:Number(bookingRow.delivery_latitude),
    bookingRow.delivery_longitude==null?null:Number(bookingRow.delivery_longitude)];
  if (resolvedAddressId) {
    const row = await queryOne(
      conn,
      `SELECT latitude, longitude
       FROM user_addresses
       WHERE id = ? AND latitude IS NOT NULL AND longitude IS NOT NULL
       LIMIT 1;`,
      [resolvedAddressId]
    );
    if (row) {
      return [Number(row.latitude), Number(row.longitude)];
    }
  }

  if (resolvedPatientId) {
    const row = await queryOne(
      conn,
      `SELECT ua.latitude, ua.longitude
       FROM user_addresses ua
       LEFT JOIN patients p ON ua.user_id = p.user_id
       WHERE (ua.user_id = ? OR p.id = ?)
         AND ua.latitude IS NOT NULL
         AND ua.longitude IS NOT NULL
       ORDER BY ua.is_primary DESC, ua.is_default DESC, ua.created_at DESC
       LIMIT 1;`,
      [resolvedPatientId, resolvedPatientId]
    );
    if (row) {
      return [Number(row.latitude), Number(row.longitude)];
    }
  }

  return [null, null];
}

export function formatVitalsRow(vrow: DbRow): Record<string, any> {
  const sysVal = vrow.blood_pressure_sys;
  const diaVal = vrow.blood_pressure_dia;
  const bpStr =
    sysVal!=null && diaVal!=null
      ? `${sysVal}/${diaVal} mmHg`
      : sysVal!=null
      ? `${sysVal} mmHg`
      : null;
  const hr = vrow.heart_rate;
  const tempC = vrow.temperature_c;
  const tempFComputed =
    tempC !== null && tempC !== undefined
      ? Math.round(((Number(tempC) * 9.0) / 5.0 + 32.0) * 10) / 10
      : null;
  const spo2 = vrow.spo2;
  const glucose = vrow.glucose_mg_dl;
  return {
    bloodPressure: bpStr,
    pulseRate: hr !== null && hr !== undefined ? `${hr} bpm` : null,
    temperature: tempFComputed !== null ? `${tempFComputed} °F` : null,
    spO2: spo2 !== null && spo2 !== undefined ? `${spo2}%` : null,
    bloodSugar: glucose !== null && glucose !== undefined ? `${glucose} mg/dL` : null,
    nurseNotes: vrow.notes || '',
    id:vrow.id, bookingId:vrow.booking_id, updatedAt:safeIsoUtc(vrow.updated_at), updated_at:safeIsoUtc(vrow.updated_at),
    recordedAt: safeIsoUtc(vrow.recorded_at),
  };
}

export async function batchRedactAndEnrichBookings(
  conn: DbConnection,
  mappedList: Record<string, any>[],
  options: {
    dispatchAttemptsProviderId?: string | null;
    includeDispatchAttempts?: boolean;
    redactPatientPiiForProvider?: boolean;
  } = {}
): Promise<Record<string, any>[]> {
  if (!mappedList.length) return [];

  const statusMessages: Record<string, string> = {
    accepted: 'Care specialist confirmed your visit and is preparing for departure.',
    assigned: 'Care specialist confirmed your visit and is preparing for departure.',
    enroute: 'Your care specialist is on the way to you.',
    en_route: 'Your care specialist is on the way to you.',
    on_the_way: 'Your care specialist is on the way to you.',
    arrived: 'Your care specialist has arrived at your doorstep.',
    arriving: 'Your care specialist has arrived at your doorstep.',
    in_progress: 'Clinical care is currently underway.',
    service_started: 'Clinical care is currently underway.',
    awaiting_completion_confirmation:
      'Awaiting confirmation from both patient and care specialist to finalize visit.',
    completed: 'Visit completed.',
    cancelled: 'Visit cancelled.',
  };

  const nonRedactedSet = new Set<string>();
  const needVitalsSet = new Set<string>();
  const providerIdSet = new Set<string>();
  const allVisitIdSet = new Set<string>();
  const addressIdSet = new Set<string>();
  const patientIdSet = new Set<string>();

  for (const m of mappedList) {
    if (!m) continue;
    const vid = String(m.id || '');
    if (vid) allVisitIdSet.add(vid);
    if (m.addressId) addressIdSet.add(String(m.addressId));
    if (m.patientId) patientIdSet.add(String(m.patientId));
    const statusLower = String(m.status || '').toLowerCase();
    if (!PRE_ACCEPTANCE_REDACTION_STATUSES.has(statusLower)) {
      if (vid) {
        nonRedactedSet.add(vid);
        needVitalsSet.add(vid);
      }
      const pid = m.providerId;
      if (pid && statusLower !== 'cancelled') {
        providerIdSet.add(String(pid));
      }
    }
  }

  const nonRedactedIds = Array.from(nonRedactedSet);
  const needVitalsIds = Array.from(needVitalsSet);
  const providerIds = Array.from(providerIdSet);
  const allVisitIds = Array.from(allVisitIdSet);
  const addressIds = Array.from(addressIdSet);
  const patientIds = Array.from(patientIdSet);

  const fetched: Record<string, DbRow[]> = {};
  const runSeq = async (key: string, fn: (c: DbConnection) => Promise<DbRow[]>) => {
    fetched[key] = await fn(conn);
  };

  if (addressIds.length) {
    const ph = addressIds.map(() => '?').join(', ');
    await runSeq('addresses', (c) =>
      queryAll(
        c,
        `SELECT id, latitude, longitude FROM user_addresses WHERE id IN (${ph}) AND latitude IS NOT NULL AND longitude IS NOT NULL;`,
        addressIds
      )
    );
  }

  if (patientIds.length) {
    const ph = patientIds.map(() => '?').join(', ');
    await runSeq('patient_meta', (c) =>
      queryAll(
        c,
        `SELECT id, user_id, relationship_to_user, is_primary_profile
         FROM patients
         WHERE id IN (${ph});`,
        patientIds
      )
    );
    await runSeq('patient_addresses', (c) =>
      queryAll(
        c,
        `SELECT p.id AS patient_id, ua.latitude, ua.longitude
         FROM patients p
         JOIN user_addresses ua ON ua.user_id = p.user_id
         WHERE p.id IN (${ph}) AND ua.latitude IS NOT NULL AND ua.longitude IS NOT NULL
         ORDER BY ua.is_primary DESC, ua.is_default DESC, ua.created_at DESC;`,
        patientIds
      )
    );
  }

  if (needVitalsIds.length) {
    const ph = needVitalsIds.map(() => '?').join(', ');
    await runSeq('vitals', (c) =>
      queryAll(
        c,
        `SELECT id, updated_at, booking_id, blood_pressure_sys, blood_pressure_dia, heart_rate, temperature_c, spo2, glucose_mg_dl, notes, recorded_at
         FROM patient_vitals_history
         WHERE booking_id IN (${ph})
         ORDER BY recorded_at DESC,id DESC;`,
        needVitalsIds
      )
    );
  }

  if (nonRedactedIds.length) {
    const ph = nonRedactedIds.map(() => '?').join(', ');
    await runSeq('otp', (c) =>
      queryAll(
        c,
        `SELECT booking_id, otp_purpose, is_verified, verified_at
         FROM booking_otp_logs
         WHERE booking_id IN (${ph}) AND is_verified = 1
         ORDER BY verified_at DESC;`,
        nonRedactedIds
      )
    );
  }

  if (providerIds.length) {
    const ph = providerIds.map(() => '?').join(', ');
    await runSeq('providers', (c) =>
      queryAll(
        c,
        `SELECT p.id, p.title, p.avatar, p.experience_years,
                u.name, u.phone,
                pp.qualifications, pp.profession,
                loc.latitude, loc.longitude
         FROM providers p
         LEFT JOIN users u ON p.user_id = u.uid
         LEFT JOIN provider_profiles pp ON pp.user_id = p.user_id
         LEFT JOIN provider_live_locations loc ON loc.provider_id = p.id
         WHERE p.id IN (${ph});`,
        providerIds
      )
    );
    await runSeq('skills', (c) =>
      queryAll(
        c,
        `SELECT ps.provider_id, cs.skill_name
         FROM provider_skills ps
         JOIN clinical_skills cs ON ps.skill_id = cs.id
         WHERE ps.provider_id IN (${ph}) AND ps.is_verified = 1;`,
        providerIds
      )
    );
    await runSeq('reviews', (c) =>
      queryAll(
        c,
        `SELECT p.id AS provider_id,
                COALESCE(
                  (SELECT ROUND(AVG(vr.rating), 2) FROM visit_reviews vr WHERE vr.provider_id = p.id),
                  p.average_rating,
                  (SELECT ROUND(AVG(r.rating), 2) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = p.id)
                ) AS avg_rating,
                GREATEST(
                  COALESCE(p.total_reviews, 0),
                  (SELECT COUNT(*) FROM visit_reviews vr WHERE vr.provider_id = p.id),
                  (SELECT COUNT(*) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = p.id)
                ) AS review_count
         FROM providers p
         WHERE p.id IN (${ph});`,
        providerIds
      )
    );
  }

  if (options.includeDispatchAttempts && allVisitIds.length) {
    const ph = allVisitIds.map(() => '?').join(', ');
    const targetPid = options.dispatchAttemptsProviderId;
    await runSeq('attempts', (c) =>
      targetPid
        ? queryAll(
            c,
            `SELECT id, visit_id, provider_id, attempt_number, pass_number, outcome, requested_at, expires_at, responded_at
             FROM visit_dispatch_attempts
             WHERE visit_id IN (${ph}) AND provider_id = ?
             ORDER BY pass_number DESC, attempt_number DESC, requested_at DESC;`,
            [...allVisitIds, targetPid]
          )
        : queryAll(
            c,
            `SELECT id, visit_id, provider_id, attempt_number, pass_number, outcome, requested_at, expires_at, responded_at
             FROM visit_dispatch_attempts
             WHERE visit_id IN (${ph})
             ORDER BY pass_number DESC, attempt_number DESC, requested_at DESC;`,
            allVisitIds
          )
    );
  }

  if (allVisitIds.length) {
    const ph = allVisitIds.map(() => '?').join(', ');
    await runSeq('prescriptions', (c) =>
      queryAll(
        c,
        `SELECT r.id,r.booking_id,r.patient_id,r.provider_id,r.medication_name,r.dosage,r.frequency,r.instructions,r.file_url,r.file_name,r.duration_days,r.issued_at
         FROM prescriptions r JOIN bookings b ON b.id=r.booking_id
         WHERE r.booking_id IN (${ph}) AND r.patient_id=COALESCE(b.family_member_id,b.patient_id)
         ORDER BY issued_at DESC;`,
        allVisitIds
      )
    );
    await runSeq('visit_reviews', (c) =>
      queryAll(
        c,
        `SELECT id, booking_id, patient_id, provider_id, rating, tags, review_text, created_at
         FROM visit_reviews
         WHERE booking_id IN (${ph});`,
        allVisitIds
      )
    );
  }

  const vitalsByBooking: Record<string, Record<string, any>> = {};
  for (const vr of fetched.vitals || []) {
    const bid = String(vr.booking_id || '');
    if (bid && !vitalsByBooking[bid]) {
      vitalsByBooking[bid] = formatVitalsRow(vr);
    }
  }

  const otpByBooking: Record<string, Record<string, any>> = {};
  for (const orow of fetched.otp || []) {
    const bid = String(orow.booking_id || '');
    if (bid && !otpByBooking[bid]) {
      otpByBooking[bid] = {
        otpPurpose: orow.otp_purpose,
        isVerified: Boolean(orow.is_verified),
        verifiedAt: safeIsoUtc(orow.verified_at),
      };
    }
  }

  const providersMap: Record<string, DbRow> = {};
  for (const pr of fetched.providers || []) {
    if (pr.id) providersMap[String(pr.id)] = pr;
  }

  const skillsByProvider: Record<string, string[]> = {};
  for (const sr of fetched.skills || []) {
    const pid = String(sr.provider_id || '');
    if (pid && sr.skill_name) {
      if (!skillsByProvider[pid]) skillsByProvider[pid] = [];
      skillsByProvider[pid].push(String(sr.skill_name));
    }
  }

  const reviewsByProvider: Record<string, { rating: number | null; reviewCount: number }> = {};
  for (const rr of fetched.reviews || []) {
    const pid = String(rr.provider_id || '');
    if (pid) {
      reviewsByProvider[pid] = {
        rating: rr.avg_rating !== null && rr.avg_rating !== undefined ? num(rr.avg_rating) : null,
        reviewCount: Number.parseInt(String(rr.review_count || 0), 10) || 0,
      };
    }
  }

  const attemptsByVisit: Record<string, Record<string, any>[]> = {};
  for (const a of fetched.attempts || []) {
    const vid = String(a.visit_id || '');
    if (!vid) continue;
    if (!attemptsByVisit[vid]) attemptsByVisit[vid] = [];
    attemptsByVisit[vid].push({
      id: a.id,
      providerId: a.provider_id,
      attemptNumber: a.attempt_number || 1,
      passNumber: a.pass_number || 1,
      outcome: a.outcome,
      requestedAt: safeIsoUtc(a.requested_at),
      expiresAt: safeIsoUtc(a.expires_at),
      respondedAt: safeIsoUtc(a.responded_at),
    });
  }

  const prescriptionsByBooking: Record<string, Record<string, any>[]> = {};
  for (const rxr of fetched.prescriptions || []) {
    const bid = String(rxr.booking_id || '');
    if (!bid) continue;
    const notes = String(rxr.instructions || '');
    const mF = notes.match(/\[File:\s*([^|\]]+)(?:\|([^\]]+))?\]/);
    const fUrl = mF ? mF[1].trim() : null;
    const fName = mF ? (mF[2] || '').trim() || null : null;
    if (!prescriptionsByBooking[bid]) prescriptionsByBooking[bid] = [];
    prescriptionsByBooking[bid].push({
      id: rxr.id,
      bookingId: bid,
      patientId: rxr.patient_id,
      medicationName: rxr.medication_name,
      dosage: rxr.dosage,
      frequency: rxr.frequency,
      instructions: mF ? notes.replace(/\[File:\s*[^\]]+\]/g, '').trim() : notes,
      fileUrl: rxr.file_url || fUrl,
      fileName: rxr.file_name || fName,
      issuedAt: safeIsoUtc(rxr.issued_at),
    });
  }

  const visitReviewsByBooking: Record<string, Record<string, any>> = {};
  for (const vr of fetched.visit_reviews || []) {
    const bid = String(vr.booking_id || '');
    if (!bid) continue;
    const parsedTags = safeJsonParse(vr.tags);
    let tagList: string[] = [];
    if (Array.isArray(parsedTags)) {
      tagList = parsedTags.map((t) => String(t).trim()).filter(Boolean);
    } else if (typeof vr.tags === 'string' && vr.tags.trim()) {
      tagList = vr.tags
        .split(',')
        .map((t: string) => t.trim())
        .filter(Boolean);
    }
    visitReviewsByBooking[bid] = {
      id: vr.id,
      bookingId: bid,
      patientId: vr.patient_id,
      providerId: vr.provider_id,
      rating: Number.parseInt(String(vr.rating || 0), 10) || 0,
      tags: tagList,
      reviewText: vr.review_text || '',
      createdAt: safeIsoUtc(vr.created_at),
    };
  }

  const coordsByAddress: Record<string, [number, number]> = {};
  for (const ar of fetched.addresses || []) {
    if (ar.id && ar.latitude !== null && ar.longitude !== null) {
      coordsByAddress[String(ar.id)] = [Number(ar.latitude), Number(ar.longitude)];
    }
  }

  const coordsByPatient: Record<string, [number, number]> = {};
  for (const par of fetched.patient_addresses || []) {
    const pidKey = String(par.patient_id || '');
    if (pidKey && !coordsByPatient[pidKey] && par.latitude !== null && par.longitude !== null) {
      coordsByPatient[pidKey] = [Number(par.latitude), Number(par.longitude)];
    }
  }

  const patientMetaById: Record<
    string,
    { userId: string | null; relationship: string; isFamilyBooking: boolean }
  > = {};
  for (const pm of fetched.patient_meta || []) {
    const pidKey = String(pm.id || '');
    if (pidKey) {
      const rel = String(pm.relationship_to_user || 'self');
      const isPrimaryProf = Boolean(pm.is_primary_profile);
      patientMetaById[pidKey] = {
        userId: pm.user_id ? String(pm.user_id) : null,
        relationship: rel,
        isFamilyBooking: !isPrimaryProf && rel !== 'self',
      };
    }
  }

  const out: Record<string, any>[] = [];
  for (const mapped of mappedList) {
    if (!mapped) continue;
    const vid = String(mapped.id || '');
    const statusLower = String(mapped.status || '').toLowerCase();
    const addrCoords = mapped.locationFrozen ? [mapped.patientLat,mapped.patientLng] :
      coordsByAddress[String(mapped.addressId || '')] ||
      coordsByPatient[String(mapped.patientId || '')];
    const patientLatVal = addrCoords ? addrCoords[0] : null;
    const patientLngVal = addrCoords ? addrCoords[1] : null;
    const rxList = prescriptionsByBooking[vid] || [];
    const firstRx = rxList[0] || null;
    const revObj = visitReviewsByBooking[vid] || null;
    const pMeta = patientMetaById[String(mapped.patientId || '')] || null;

    if (PRE_ACCEPTANCE_REDACTION_STATUSES.has(statusLower)) {
      const item: Record<string, any> = {
        ...mapped,
        patientUserId: pMeta?.userId || null,
        patientRelationship: pMeta?.relationship || 'self',
        isFamilyBooking: pMeta?.isFamilyBooking || false,
        patientLat: patientLatVal,
        patientLng: patientLngVal,
        providerId: null,
        providerName: null,
        providerPhone: null,
        providerTitle: null,
        providerAvatar: null,
        providerRating: null,
        providerExperienceYears: null,
        providerSkills: [],
        providerQualifications: null,
        licenseNumber: null,
        exactCoordinates: null,
        startServiceOtp: null,
        otpCode: null,
        start_otp: null,
        visit_otp: null,
        has_review: false,
        hasReview: false,
        review: null,
        maskedCallEnabled: false,
        prescriptions: rxList,
        prescriptionUrl: firstRx ? firstRx.fileUrl : null,
        prescriptionFileName: firstRx ? firstRx.fileName : null,
        statusMessage:
          statusLower === 'no_provider_available'
            ? 'No providers are currently available. Please retry.'
            : 'Finding and confirming your care provider...',
      };
      if (options.includeDispatchAttempts) {
        item.dispatchAttempts = attemptsByVisit[vid] || [];
      }
      out.push(
        options.redactPatientPiiForProvider
          ? (redactBookingForPreAcceptanceProvider(item) as Record<string, any>)
          : item
      );
      continue;
    }

    const vitalsData = vitalsByBooking[vid] || mapped.vitalsRecorded || null;
    const otpLog = otpByBooking[vid];
    const visibleOtp = OTP_VISIBLE_STATUSES.has(statusLower)
      ? String(mapped.startServiceOtp || '').trim() || null
      : null;

    const enriched: Record<string, any> = {
      ...mapped,
      patientUserId: pMeta?.userId || null,
      patientRelationship: pMeta?.relationship || 'self',
      isFamilyBooking: pMeta?.isFamilyBooking || false,
      patientLat: patientLatVal,
      patientLng: patientLngVal,
      startServiceOtp: visibleOtp,
      otpCode: visibleOtp,
      start_otp: visibleOtp,
      visit_otp: visibleOtp,
      vitalsRecorded: vitalsData,
      prescriptions: rxList,
      prescriptionUrl: firstRx ? firstRx.fileUrl : null,
      prescriptionFileName: firstRx ? firstRx.fileName : null,
      otpVerified: Boolean(mapped.checkinOtpVerifiedAt),
      otpVerifiedAt: mapped.checkinOtpVerifiedAt || null,
      maskedCallEnabled: true,
      has_review: Boolean(revObj),
      hasReview: Boolean(revObj),
      review: revObj,
      statusMessage: statusMessages[statusLower] || 'Care visit active.',
    };

    const pid = String(mapped.providerId || '');
    if (pid && statusLower !== 'cancelled' && providersMap[pid]) {
      const pr = providersMap[pid];
      const revInfo = reviewsByProvider[pid] || { rating: null, reviewCount: 0 };
      enriched.providerName = mapped.providerName || pr.name || 'Care Specialist';
      enriched.providerTitle = pr.title || 'Registered Nurse (RN)';
      enriched.providerAvatar = pr.avatar || '';
      enriched.providerPhone = pr.phone || '';
      enriched.providerRating = revInfo.rating;
      enriched.providerReviewCount = revInfo.reviewCount;
      enriched.providerExperienceYears = Number.parseInt(String(pr.experience_years || 0), 10) || 0;
      enriched.providerSkills = skillsByProvider[pid] || [];
      enriched.providerQualifications = pr.qualifications || pr.title || '';
      if (pr.latitude !== null && pr.latitude !== undefined && pr.longitude !== null && pr.longitude !== undefined) {
        enriched.exactCoordinates = {
          latitude: Number(pr.latitude),
          longitude: Number(pr.longitude),
        };
      }
    }

    if (options.includeDispatchAttempts) {
      enriched.dispatchAttempts = attemptsByVisit[vid] || [];
    }

    out.push(
      options.redactPatientPiiForProvider
        ? (redactBookingForPreAcceptanceProvider(enriched) as Record<string, any>)
        : enriched
    );
  }

  return out;
}

export async function redactAndEnrichBooking(
  conn: DbConnection,
  mapped: Record<string, any> | null
): Promise<Record<string, any> | null> {
  if (!mapped) return null;
  const res = await batchRedactAndEnrichBookings(conn, [mapped]);
  return res[0] || null;
}

export function extractServiceIdsFromBookingRow(b: DbRow): string[] {
  const serviceIds: string[] = [];
  const items = safeJsonParse(b.booking_items);
  if (Array.isArray(items)) {
    for (const item of items) {
      if (item && typeof item === 'object') {
        const sid = item.serviceId || item.id;
        if (sid) serviceIds.push(String(sid));
      }
    }
  }
  if (!serviceIds.length && b.service_id) {
    serviceIds.push(String(b.service_id));
  }
  return serviceIds;
}

export async function queryEligibleProvidersInDb(
  conn: DbConnection,
  serviceIds: string[],
  patientLat: number | null = null,
  patientLng: number | null = null,
  excludeProviderIds: string[] = [],
  _mode: string | null = null,
  options: { includeQueuedNext?: boolean } = {}
): Promise<Record<string, any>[]> {
  const requirements=await requiredSkills(conn,serviceIds);
  const requiredSkillIds=requirements.map(r=>String(r.skill_id));

  const primaryProviders = await queryAll(
    conn,
    `SELECT
       p.id,
       p.license_expires_at, p.title,
       p.avatar,
       p.experience_years,
       p.distance_km,
       p.eta_minutes,
       p.hourly_rate,
       p.bio,
       p.current_location_name,
       p.service_radius_km,
       p.pause_new_requests,
       p.accept_queued_visits,
       p.base_latitude,
       p.base_longitude,
       p.base_locality_label,
       u.name,
       pp.qualifications,
       loc.latitude,
       loc.longitude
     FROM providers p
     JOIN users u ON p.user_id = u.uid
     LEFT JOIN provider_profiles pp ON pp.user_id = p.user_id
     LEFT JOIN provider_live_locations loc ON p.id = loc.provider_id
     WHERE ${PROVIDER_EXCLUSIVITY_SQL};`
  );

  let queuedRawRows: DbRow[] = [];
  if (options.includeQueuedNext) {
    queuedRawRows = await queryAll(
      conn,
      `SELECT
         p.id,
         p.license_expires_at, p.title,
         p.avatar,
         p.experience_years,
         p.distance_km,
         p.eta_minutes,
         p.hourly_rate,
         p.bio,
         p.current_location_name,
         p.service_radius_km,
         p.pause_new_requests,
         p.accept_queued_visits,
         p.base_latitude,
         p.base_longitude,
         p.base_locality_label,
         u.name,
         pp.qualifications,
         loc.latitude,
         loc.longitude,
         b_act.id AS active_booking_id,
         b_act.service_started_at AS active_service_started_at,
         b_act.care_duration AS active_care_duration,
         b_act.booking_items AS active_booking_items,
         b_act.is_completed_by_provider AS active_completed_by_provider,
         b_act.address_id AS active_address_id,
         b_act.patient_id AS active_patient_id
       FROM providers p
       JOIN users u ON p.user_id = u.uid
       LEFT JOIN provider_profiles pp ON pp.user_id = p.user_id
       LEFT JOIN provider_live_locations loc ON p.id = loc.provider_id
       JOIN bookings b_act ON b_act.provider_id = p.id
         AND LOWER(b_act.status) IN ('in_progress', 'service_started')
         AND COALESCE(b_act.is_queued_followup, 0) = 0
       WHERE u.role = 'provider'
         AND COALESCE(u.account_status, 'active') = 'active'
         AND COALESCE(p.verification_status, 'pending_review') = 'approved'
         AND COALESCE(p.is_dispatch_eligible, 0) = 1
         AND COALESCE(p.pause_new_requests, 0) = 0
         AND COALESCE(p.accept_queued_visits, 1) = 1
         AND (p.license_expires_at IS NULL OR p.license_expires_at >= CURDATE())
         AND NOT EXISTS (
           SELECT 1 FROM bookings b_other
           WHERE b_other.provider_id = p.id
             AND b_other.id <> b_act.id
             AND LOWER(b_other.status) IN (${ACTIVE_STATUS_SQL_LIST})
         )
         AND NOT EXISTS (
           SELECT 1 FROM visit_dispatch_attempts vda_act
           WHERE vda_act.provider_id = p.id
             AND vda_act.outcome = 'pending'
             AND vda_act.expires_at > NOW()
         )
         AND NOT EXISTS (
           SELECT 1 FROM booking_requests br_act
           WHERE br_act.provider_id = p.id
             AND br_act.status = 'PENDING'
             AND br_act.expires_at > NOW()
         );`
    );
  }

  const allRawProviders: Array<{ row: DbRow; mode: 'PRIMARY' | 'QUEUED_NEXT' }> = [];
  const seenPrimaryIds = new Set<string>();
  for (const p of primaryProviders) {
    const pid = String(p.id || '');
    if (pid) seenPrimaryIds.add(pid);
    allRawProviders.push({ row: p, mode: 'PRIMARY' });
  }
  for (const q of queuedRawRows) {
    const pid = String(q.id || '');
    if (pid && !seenPrimaryIds.has(pid)) {
      allRawProviders.push({ row: q, mode: 'QUEUED_NEXT' });
    }
  }

  if (!allRawProviders.length) return [];

  const excludeSet = new Set(excludeProviderIds);
  const candidateIds = Array.from(
    new Set(
      allRawProviders
        .map((x) => String(x.row.id || ''))
        .filter((id) => id && !excludeSet.has(id))
    )
  );
  if (!candidateIds.length) return [];

  const candPh = candidateIds.map(() => '?').join(', ');

  const allSkillRows = await queryAll(
    conn,
    `SELECT ps.provider_id, ps.skill_id, ps.proficiency_level, ps.is_verified, cs.skill_name
     FROM provider_skills ps
     JOIN clinical_skills cs ON ps.skill_id = cs.id
     WHERE ps.is_verified=1 AND ps.provider_id IN (${candPh})
     ORDER BY ps.is_verified DESC;`,
    candidateIds
  );
  const skillsByProvider: Record<string, DbRow[]> = {};
  for (const srow of allSkillRows) {
    const pid = String(srow.provider_id || '');
    if (pid) {
      if (!skillsByProvider[pid]) skillsByProvider[pid] = [];
      skillsByProvider[pid].push(srow);
    }
  }

  const badgeRows = await queryAll(
    conn,
    `SELECT provider_id, badge_name FROM provider_badges WHERE provider_id IN (${candPh}) ORDER BY id ASC;`,
    candidateIds
  );
  const badgesByProvider: Record<string, string[]> = {};
  for (const brow of badgeRows) {
    const pid = String(brow.provider_id || '');
    if (pid && brow.badge_name) {
      if (!badgesByProvider[pid]) badgesByProvider[pid] = [];
      badgesByProvider[pid].push(String(brow.badge_name));
    }
  }

  const shifts=await queryAll(conn,`SELECT provider_id,day_of_week,is_active,start_time,end_time
    FROM provider_shifts WHERE provider_id IN (${candPh})`,candidateIds);
  const schedules=new Map<string,DbRow[]>();
  for(const shift of shifts) {
    const rows=schedules.get(shift.provider_id) || [];
    rows.push(shift);
    schedules.set(shift.provider_id,rows);
  }

  const reviewRows = await queryAll(
    conn,
    `SELECT p.id AS provider_id,
            COALESCE(
              (SELECT ROUND(AVG(vr.rating), 2) FROM visit_reviews vr WHERE vr.provider_id = p.id),
              p.average_rating,
              (SELECT ROUND(AVG(r.rating), 2) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = p.id)
            ) AS avg_rating,
            GREATEST(
              COALESCE(p.total_reviews, 0),
              (SELECT COUNT(*) FROM visit_reviews vr WHERE vr.provider_id = p.id),
              (SELECT COUNT(*) FROM reviews r JOIN bookings b2 ON r.booking_id = b2.id WHERE b2.provider_id = p.id)
            ) AS review_count
     FROM providers p
     WHERE p.id IN (${candPh});`,
    candidateIds
  );
  const reviewsByProvider: Record<string, { rating: number | null; reviewCount: number }> = {};
  for (const rrow of reviewRows) {
    const pid = String(rrow.provider_id || '');
    if (pid) {
      reviewsByProvider[pid] = {
        rating: rrow.avg_rating !== null && rrow.avg_rating !== undefined ? num(rrow.avg_rating) : null,
        reviewCount: Number.parseInt(String(rrow.review_count || 0), 10) || 0,
      };
    }
  }

  const completedRows = await queryAll(
    conn,
    `SELECT provider_id, COUNT(*) AS completed_cnt
     FROM bookings
     WHERE provider_id IN (${candPh}) AND status = 'completed'
     GROUP BY provider_id;`,
    candidateIds
  );
  const completedByProvider: Record<string, number> = {};
  for (const crow of completedRows) {
    const pid = String(crow.provider_id || '');
    if (pid) completedByProvider[pid] = Number.parseInt(String(crow.completed_cnt || 0), 10) || 0;
  }

  const requiredSet = new Set(requiredSkillIds);
  const hasValidPatientCoords = isValidCoord(patientLat, patientLng);
  const results: Record<string, any>[] = [];

  for (const { row: prov, mode: candMode } of allRawProviders) {
    const pid = String(prov.id);
    if (excludeSet.has(pid)) continue;

    const skillsRows = skillsByProvider[pid] || [];
    if(!coversSkills(requirements,skillsRows,Boolean(prov.license_expires_at))) continue;
    const withinShiftWindow=withinShift(schedules.get(pid)||[]);
    if(!withinShiftWindow) continue;

    const serviceRadiusKm =
      prov.service_radius_km !== null && prov.service_radius_km !== undefined
        ? Math.max(2.0, Math.min(25.0, num(prov.service_radius_km, 8.0)))
        : 8.0;

    const effProvLat = isValidCoord(prov.latitude, prov.longitude)
      ? Number(prov.latitude)
      : isValidCoord(prov.base_latitude, prov.base_longitude)
      ? Number(prov.base_latitude)
      : null;
    const effProvLng = isValidCoord(prov.latitude, prov.longitude)
      ? Number(prov.longitude)
      : isValidCoord(prov.base_latitude, prov.base_longitude)
      ? Number(prov.base_longitude)
      : null;

    let distanceKm: number | null = null;
    let etaMinutes: number | null = null;
    let remainingQueueMinutes = 0;
    let precedingBookingId: string | null = null;

    if (candMode === 'QUEUED_NEXT') {
      const startedAt = prov.active_service_started_at
        ? new Date(prov.active_service_started_at).getTime()
        : Date.now();
      const elapsedMins = Math.max(0, (Date.now() - startedAt) / 60000);
      const expectedMins = parseExpectedDurationMinutes(
        prov.active_care_duration,
        safeJsonParse(prov.active_booking_items)
      );
      const remMins = expectedMins - elapsedMins;
      const markedDoneByProv = Boolean(prov.active_completed_by_provider);
      if (remMins > 15 && !markedDoneByProv) {
        continue;
      }
      remainingQueueMinutes = markedDoneByProv ? 5 : Math.max(2, Math.round(remMins));
      precedingBookingId = String(prov.active_booking_id || '');

      let anchorLat = effProvLat;
      let anchorLng = effProvLng;
      const [actPatLat, actPatLng] = await resolvePatientCoordinates(
        conn,
        null,
        prov.active_address_id ? String(prov.active_address_id) : null,
        prov.active_patient_id ? String(prov.active_patient_id) : null
      );
      if (isValidCoord(actPatLat, actPatLng)) {
        anchorLat = actPatLat;
        anchorLng = actPatLng;
      }

      if (hasValidPatientCoords && isValidCoord(anchorLat, anchorLng)) {
        distanceKm = calculateHaversineDistance(
          patientLat as number,
          patientLng as number,
          anchorLat as number,
          anchorLng as number
        );
        if (distanceKm > Math.min(serviceRadiusKm, 6.0)) {
          continue;
        }
        etaMinutes = calculateEtaMinutes(distanceKm) + remainingQueueMinutes;
      } else {
        distanceKm =
          prov.distance_km !== null && prov.distance_km !== undefined
            ? Math.round(Number(prov.distance_km) * 100) / 100
            : 3.5;
        etaMinutes = 15 + remainingQueueMinutes;
      }
    } else {
      if (hasValidPatientCoords && isValidCoord(effProvLat, effProvLng)) {
        distanceKm = calculateHaversineDistance(
          patientLat as number,
          patientLng as number,
          effProvLat as number,
          effProvLng as number
        );
        if (distanceKm > serviceRadiusKm) {
          continue;
        }
        etaMinutes = calculateEtaMinutes(distanceKm);
      } else {
        distanceKm =
          prov.distance_km !== null && prov.distance_km !== undefined
            ? Math.round(Number(prov.distance_km) * 100) / 100
            : null;
        etaMinutes =
          prov.eta_minutes !== null && prov.eta_minutes !== undefined
            ? Number.parseInt(String(prov.eta_minutes), 10)
            : null;
      }
    }

    let prioritizedSkills = [
      ...skillsRows
        .filter((s) => s.skill_name && requiredSet.has(String(s.skill_id)))
        .map((s) => String(s.skill_name)),
      ...skillsRows
        .filter((s) => s.skill_name && !requiredSet.has(String(s.skill_id)))
        .map((s) => String(s.skill_name)),
    ];
    if (!prioritizedSkills.length) {
      prioritizedSkills = badgesByProvider[pid] || [];
    }

    const revInfo = reviewsByProvider[pid] || { rating: null, reviewCount: 0 };

    results.push({
      id: pid,
      name: prov.name || 'Care Specialist',
      title: prov.title || 'Registered Nurse (RN)',
      avatar: prov.avatar || '',
      rating: revInfo.rating,
      reviewCount: revInfo.reviewCount,
      completedVisits: completedByProvider[pid] || 0,
      experienceYears: Number.parseInt(String(prov.experience_years || 0), 10) || 0,
      hourlyRate: num(prov.hourly_rate),
      qualifications: prov.qualifications || prov.title || '',
      currentLocationName: prov.base_locality_label || prov.current_location_name || '',
      serviceRadiusKm,
      withinShiftWindow,
      dispatchMode: candMode,
      precedingBookingId,
      estimatedQueueStartMinutes: candMode === 'QUEUED_NEXT' ? remainingQueueMinutes : null,
      distanceKm,
      etaMinutes,
      matchedSkills: Array.from(new Set(prioritizedSkills)),
      isVerified: true,
      isAvailable: candMode === 'PRIMARY',
      matchScore: candMode === 'PRIMARY' ? (withinShiftWindow ? 105 : 98) : 85,
    });
  }

  results.sort((a, b) => {
    if (a.matchScore !== b.matchScore) return b.matchScore - a.matchScore;
    if (Boolean(a.withinShiftWindow) !== Boolean(b.withinShiftWindow)) {
      return a.withinShiftWindow ? -1 : 1;
    }
    const dA = a.distanceKm ?? 9999.0;
    const dB = b.distanceKm ?? 9999.0;
    if (dA !== dB) return dA - dB;
    const rA = a.rating ?? 0.0;
    const rB = b.rating ?? 0.0;
    if (rA !== rB) return rB - rA;
    return (b.experienceYears || 0) - (a.experienceYears || 0);
  });

  return results;
}

async function dispatchWithConn(
  conn: DbConnection,
  visitId: string,
  preferredProviderId: string | null = null,
  ignorePriorTimeouts = false
): Promise<Record<string, any>> {
  await executeStmt(
    conn,
    `UPDATE visit_dispatch_attempts
     SET outcome = 'timed_out', responded_at = COALESCE(responded_at, NOW())
     WHERE visit_id = ? AND outcome = 'pending' AND expires_at <= NOW();`, [visitId]
  );
  await executeStmt(
    conn,
    `UPDATE booking_requests
     SET status = 'EXPIRED', responded_at = COALESCE(responded_at, NOW())
     WHERE booking_id = ? AND status = 'PENDING' AND expires_at <= NOW();`, [visitId]
  );

  const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? FOR UPDATE;', [
    visitId,
  ]);
  if (!booking) {
    return { success: false, httpStatus: 404, status: 'NOT_FOUND', error: 'Booking not found' };
  }

  const currentStatus = String(booking.status || '').toLowerCase();
  const nonDispatchable = new Set([
    'accepted',
    'assigned',
    'enroute',
    'on_the_way',
    'en_route',
    'arriving',
    'arrived',
    'in_progress',
    'service_started',
    'awaiting_completion_confirmation',
    'completed',
    'cancelled',
  ]);
  if (nonDispatchable.has(currentStatus)) {
    return {
      success: true,
      status: 'ALREADY_CLAIMED_OR_TERMINAL',
      bookingStatus: booking.status,
      booking: await redactAndEnrichBooking(conn, mapBookingRow(booking)),
    };
  }

  const attemptRows = await queryAll(
    conn,
    `SELECT *, (TIMESTAMPDIFF(SECOND, NOW(), expires_at)) AS remaining_seconds
     FROM visit_dispatch_attempts
     WHERE visit_id = ?
     ORDER BY requested_at ASC, pass_number ASC, attempt_number ASC
     FOR UPDATE;`,
    [visitId]
  );

  const activePending = attemptRows.find(
    (a) => a.outcome === 'pending' && Number(a.remaining_seconds || 0) > 0
  );
  if (activePending && !preferredProviderId) {
    return {
      success: true,
      status: 'PENDING',
      requestId: activePending.id,
      bookingId: visitId,
      bookingStatus: booking.status,
      attemptNumber: activePending.attempt_number,
      passNumber: activePending.pass_number,
      expiresAt: safeIsoUtc(activePending.expires_at),
    };
  }

  if (activePending && preferredProviderId) {
    await executeStmt(
      conn,
      `UPDATE visit_dispatch_attempts SET outcome = 'timed_out', responded_at = NOW() WHERE visit_id = ? AND outcome = 'pending';`,
      [visitId]
    );
    await executeStmt(
      conn,
      `UPDATE booking_requests SET status = 'EXPIRED', responded_at = NOW() WHERE booking_id = ? AND status = 'PENDING';`,
      [visitId]
    );
  }

  const declinedIds = new Set<string>();
  const timedOutIds = new Set<string>();
  const attemptCountByProvider: Record<string, number> = {};

  for (const a of attemptRows) {
    const pid = String(a.provider_id || '');
    const outcome = a.outcome;
    if (outcome === 'declined') declinedIds.add(pid);
    else if (outcome === 'timed_out') timedOutIds.add(pid);
    if (!ignorePriorTimeouts || outcome !== 'timed_out') {
      attemptCountByProvider[pid] = (attemptCountByProvider[pid] || 0) + 1;
    }
  }

  const extraDeclinedRows = await queryAll(
    conn,
    `SELECT DISTINCT provider_id FROM dispatch_decline_logs WHERE booking_id = ? AND action_type = 'DECLINED';`,
    [visitId]
  );
  for (const dr of extraDeclinedRows) {
    if (dr.provider_id) declinedIds.add(String(dr.provider_id));
  }

  await executeStmt(
    conn,
    `UPDATE bookings
     SET provider_id = NULL, provider_name = NULL, request_expires_at = NULL
     WHERE id = ?
       AND LOWER(status) IN (
         'requested', 'assigning', 'searching',
         'awaiting_provider_approval', 'reassigning',
         'provider_cancelled', 'no_provider_available'
       );`,
    [visitId]
  );

  const serviceIds = extractServiceIdsFromBookingRow(booking);
  const [patientLat, patientLng] = await resolvePatientCoordinates(conn, booking);
  const eligible = await queryEligibleProvidersInDb(
    conn,
    serviceIds,
    patientLat,
    patientLng,
    Array.from(declinedIds),
    preferredProviderId ? 'choose' : 'auto',
    { includeQueuedNext: !preferredProviderId }
  );

  let orderedCandidates: Record<string, any>[];
  if (preferredProviderId) {
    if (declinedIds.has(preferredProviderId)) {
      return {
        success: false,
        httpStatus: 409,
        status: 'PROVIDER_DECLINED',
        error: 'This provider already declined your visit request. Please choose another specialist.',
      };
    }
    const match = eligible.find((p) => p.id === preferredProviderId);
    if (!match) {
      return {
        success: false,
        httpStatus: 409,
        status: 'PROVIDER_BUSY',
        error: 'Selected provider is currently unavailable or out of service range.',
      };
    }
    orderedCandidates = [match];
  } else {
    const fresh = eligible.filter((p) => (attemptCountByProvider[p.id] || 0) == 0);
    const retry = eligible.filter(
      (p) =>
        !declinedIds.has(p.id) &&
        timedOutIds.has(p.id) &&
        (attemptCountByProvider[p.id] || 0) === 1
    );
    orderedCandidates = [...fresh, ...retry];
  }

  let dispatchedAttempt: Record<string, any> | null = null;
  const localityAreaName = extractLocalityAreaName(booking.delivery_address);
  const { subcategories, servicesSummary } = buildBookingServicesSummary(booking);
  const totalAmt = num(booking.total_amount);
  const platformFee = num(booking.platform_fee);
  const estimatedNetPayout = Math.max(0, totalAmt - platformFee);

  for (const cand of orderedCandidates) {
    const isQueuedCand = cand.dispatchMode === 'QUEUED_NEXT';
    const lockProv = await queryOne(
      conn,
      'SELECT p.id, p.is_available, p.pause_new_requests, p.accept_queued_visits FROM providers p WHERE p.id = ? FOR UPDATE;',
      [cand.id]
    );
    if (!lockProv || Boolean(lockProv.pause_new_requests)) continue;

    if (!isQueuedCand) {
      if (!lockProv.is_available) continue;
      const busyRow = await queryOne(
        conn,
        `SELECT
           (SELECT COUNT(*) FROM bookings b2
            WHERE b2.provider_id = ? AND b2.id <> ?
              AND LOWER(b2.status) IN (${ACTIVE_STATUS_SQL_LIST}))
           +
           (SELECT COUNT(*) FROM visit_dispatch_attempts vda2
            WHERE vda2.provider_id = ? AND vda2.outcome = 'pending' AND vda2.expires_at > NOW()) AS busy_cnt;`,
        [cand.id, visitId, cand.id]
      );
      if (Number(busyRow?.busy_cnt || 0) > 0) continue;
    } else {
      if (!Boolean(lockProv.accept_queued_visits ?? 1)) continue;
      const qStateRow = await queryOne(
        conn,
        `SELECT
           (SELECT COUNT(*) FROM bookings b_in
            WHERE b_in.provider_id = ? AND b_in.id <> ?
              AND LOWER(b_in.status) IN ('in_progress', 'service_started')
              AND COALESCE(b_in.is_queued_followup, 0) = 0) AS active_in_prog_cnt,
           (SELECT COUNT(*) FROM bookings b_other
            WHERE b_other.provider_id = ? AND b_other.id <> ?
              AND LOWER(b_other.status) IN (${ACTIVE_STATUS_SQL_LIST})
              AND LOWER(b_other.status) NOT IN ('in_progress', 'service_started')) AS other_active_cnt,
           (SELECT COUNT(*) FROM bookings b_q
            WHERE b_q.provider_id = ? AND b_q.id <> ?
              AND COALESCE(b_q.is_queued_followup, 0) = 1
              AND LOWER(b_q.status) IN (${ACTIVE_STATUS_SQL_LIST})) AS existing_queued_cnt,
           (SELECT COUNT(*) FROM visit_dispatch_attempts vda2
            WHERE vda2.provider_id = ? AND vda2.outcome = 'pending' AND vda2.expires_at > NOW()) AS pending_cnt;`,
        [cand.id, visitId, cand.id, visitId, cand.id, visitId, cand.id]
      );
      if (
        Number(qStateRow?.active_in_prog_cnt || 0) !== 1 ||
        Number(qStateRow?.other_active_cnt || 0) > 0 ||
        Number(qStateRow?.existing_queued_cnt || 0) > 0 ||
        Number(qStateRow?.pending_cnt || 0) > 0
      ) {
        continue;
      }
    }

    const prevCount = attemptCountByProvider[cand.id] || 0;
    const attemptNumber = prevCount + 1;
    const passNumber = attemptNumber > 1 ? 2 : 1;
    const reqId = `vda-${base36Now()}-${randomInt(1000, 9999)}`;

    await executeStmt(
      conn,
      `INSERT INTO visit_dispatch_attempts
         (id, visit_id, provider_id, attempt_number, pass_number, outcome, requested_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'pending', NOW(), DATE_ADD(NOW(), INTERVAL ${ACCEPTANCE_WINDOW_SECONDS} SECOND));`,
      [reqId, visitId, cand.id, attemptNumber, passNumber]
    );
    await executeStmt(
      conn,
      `INSERT INTO booking_requests
         (id, booking_id, provider_id, status, requested_at, expires_at)
       VALUES (?, ?, ?, 'PENDING', NOW(), DATE_ADD(NOW(), INTERVAL ${ACCEPTANCE_WINDOW_SECONDS} SECOND));`,
      [reqId, visitId, cand.id]
    );
    await executeStmt(
      conn,
      `UPDATE bookings
       SET status = 'requested',
           provider_id = ?,
           provider_name = NULL,
           request_expires_at = DATE_ADD(NOW(), INTERVAL ${ACCEPTANCE_WINDOW_SECONDS} SECOND),
           preceding_booking_id = ?
       WHERE id = ?;`,
      [cand.id, isQueuedCand ? cand.precedingBookingId || null : null, visitId]
    );

    const expRow = await queryOne(
      conn,
      'SELECT expires_at FROM visit_dispatch_attempts WHERE id = ? LIMIT 1;',
      [reqId]
    );
    dispatchedAttempt = {
      requestId: reqId,
      bookingId: visitId,
      providerId: cand.id,
      attemptNumber,
      passNumber,
      dispatchMode: isQueuedCand ? 'QUEUED_NEXT' : 'PRIMARY',
      precedingBookingId: isQueuedCand ? cand.precedingBookingId || null : null,
      estimatedQueueStartMinutes: isQueuedCand ? cand.estimatedQueueStartMinutes || 10 : null,
      expiresInSeconds: ACCEPTANCE_WINDOW_SECONDS,
      expiresAt: safeIsoUtc(expRow?.expires_at),
      assignmentMode: String(booking.assignment_mode || 'AUTO').toUpperCase(),
      patientId: booking.patient_id,
      category: booking.category || 'Clinical Care',
      serviceName: booking.service_name,
      subcategories,
      servicesSummary,
      localityAreaName,
      distanceKm: cand.distanceKm ?? null,
      etaMinutes: cand.etaMinutes ?? 15,
      estimatedNetPayout,
      totalAmount: totalAmt,
      timeSlot: booking.time_slot || 'Immediate',
      careDuration: booking.care_duration || '',
    };
    break;
  }

  if (!dispatchedAttempt) {
    await executeStmt(
      conn,
      `UPDATE bookings
       SET status = 'no_provider_available',
           provider_id = NULL,
           provider_name = NULL,
           request_expires_at = NULL,
           preceding_booking_id = NULL
       WHERE id = ?;`,
      [visitId]
    );
    const exhaustedRow = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [
      visitId,
    ]);
    const exhaustedBooking = exhaustedRow
      ? await redactAndEnrichBooking(conn, mapBookingRow(exhaustedRow))
      : { id: visitId, status: 'no_provider_available' };
    return {
      success: true,
      status: 'NO_PROVIDER_AVAILABLE',
      bookingStatus: 'no_provider_available',
      bookingId: visitId,
      patientId: booking.patient_id,
      booking: exhaustedBooking,
    };
  }

  const updatedBk = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [visitId]);
  const enrichedBk = updatedBk
    ? await redactAndEnrichBooking(conn, mapBookingRow(updatedBk))
    : null;
  return {
    success: true,
    status: 'PENDING',
    bookingStatus: 'requested',
    requestId: dispatchedAttempt.requestId,
    bookingId: visitId,
    providerId: dispatchedAttempt.providerId,
    patientId: dispatchedAttempt.patientId,
    attemptNumber: dispatchedAttempt.attemptNumber,
    passNumber: dispatchedAttempt.passNumber,
    dispatchMode: dispatchedAttempt.dispatchMode,
    expiresInSeconds: ACCEPTANCE_WINDOW_SECONDS,
    expiresAt: dispatchedAttempt.expiresAt,
    offer: dispatchedAttempt,
    booking: enrichedBk,
  };
}

export function emitDispatchResultEvent(
  res: Record<string, any> | null,
  isReroute = false
): void {
  if (!res || !res.success) return;
  const status = res.status;
  const bookingId = res.bookingId;
  const patientId = res.patientId || res.booking?.patientId;
  if (status === 'PENDING') {
    const offer = res.offer || {};
    const localityAreaName =
      offer.localityAreaName ||
      extractLocalityAreaName(res.booking?.patientAddress || res.booking?.deliveryAddress);
    const redactedBooking = redactBookingForPreAcceptanceProvider(res.booking || null);
    const payload: Record<string, any> = {
      bookingId,
      patientId,
      providerId: res.providerId || offer.providerId,
      requestId: res.requestId,
      attemptNumber: res.attemptNumber,
      passNumber: res.passNumber,
      dispatchMode: offer.dispatchMode || res.dispatchMode || 'PRIMARY',
      precedingBookingId: offer.precedingBookingId ?? null,
      estimatedQueueStartMinutes: offer.estimatedQueueStartMinutes ?? null,
      remainingSeconds: res.expiresInSeconds ?? ACCEPTANCE_WINDOW_SECONDS,
      expiresInSeconds: res.expiresInSeconds ?? ACCEPTANCE_WINDOW_SECONDS,
      expiresAt: res.expiresAt,
      assignmentMode: offer.assignmentMode || res.booking?.assignmentMode || 'AUTO',
      category: offer.category || res.booking?.category || 'Clinical Care',
      serviceName: offer.serviceName || res.booking?.serviceName,
      subcategories: offer.subcategories || [],
      servicesSummary: offer.servicesSummary || [],
      localityAreaName,
      distanceKm: offer.distanceKm ?? null,
      etaMinutes: offer.etaMinutes ?? res.booking?.currentEtaMinutes ?? 15,
      estimatedNetPayout:
        offer.estimatedNetPayout ?? res.booking?.providerPayout ?? res.booking?.totalAmount ?? 0,
      timeSlot: offer.timeSlot || res.booking?.timeSlot,
      careDuration: offer.careDuration || res.booking?.careDuration || '',
      status: 'PENDING',
      booking: redactedBooking,
    };
    emitRealtimeEvent('dispatch_offer', payload);
    if (
      isReroute ||
      Number(res.attemptNumber || 1) > 1 ||
      Number(res.passNumber || 1) > 1
    ) {
      emitRealtimeEvent('dispatch_rerouted', payload);
    }
  } else if (status === 'NO_PROVIDER_AVAILABLE') {
    emitRealtimeEvent('no_provider_available', {
      bookingId,
      patientId,
      status: 'NO_PROVIDER_AVAILABLE',
      remainingSeconds: 0,
      booking: res.booking,
      message: 'No providers are currently available. Please retry.',
    });
  }
}

export async function dispatchNextProviderForVisitInDb(
  visitId: string,
  options: {
    preferredProviderId?: string | null;
    conn?: DbConnection | null;
    ignorePriorTimeouts?: boolean;
  } = {}
): Promise<Record<string, any>> {
  const { preferredProviderId = null, conn = null, ignorePriorTimeouts = false } = options;
  if (conn) {
    return dispatchWithConn(conn, visitId, preferredProviderId, ignorePriorTimeouts);
  }

  const res = await withTransaction(async (txConn) => {
    const inner = await dispatchWithConn(txConn, visitId, preferredProviderId, ignorePriorTimeouts);
    if (!inner.success) {
      await txConn.rollback();
    }
    return inner;
  });

  if (res.success) {
    emitDispatchResultEvent(res);
  }
  return res;
}

async function runDispatchSweepOnce(): Promise<void> {
  // A waiting automatic booking is itself the durable work item. Also recover
  // visits whose last attempt was already timed out before a process restart.
  const candidates = await withConnection(conn=>queryAll(conn,`
    SELECT b.id FROM bookings b
    WHERE b.status IN ('requested','assigning','awaiting_provider_approval')
      AND NOT EXISTS (SELECT 1 FROM visit_dispatch_attempts a WHERE a.visit_id=b.id
        AND a.outcome='pending' AND a.expires_at>NOW())
      AND (EXISTS (SELECT 1 FROM visit_dispatch_attempts x WHERE x.visit_id=b.id
          AND x.outcome='pending' AND x.expires_at<=NOW())
        OR (UPPER(COALESCE(b.assignment_mode,'AUTO'))='AUTO' AND b.provider_id IS NULL
          AND b.created_at < DATE_SUB(NOW(),INTERVAL 30 SECOND)))
    ORDER BY b.created_at LIMIT 50`,[]));
  for (const {id} of candidates) {
    try {
      const outcome = await withTransaction(async conn=>{
        const b=await queryOne(conn,`SELECT patient_id,assignment_mode,provider_id,status FROM bookings
          WHERE id=? AND status IN ('requested','assigning','awaiting_provider_approval')
          FOR UPDATE SKIP LOCKED`,[id]);
        if (!b) return;
        const attempts=await queryAll(conn,`SELECT id,provider_id,expires_at>NOW() AS fresh FROM visit_dispatch_attempts
          WHERE visit_id=? AND outcome='pending' FOR UPDATE`,[id]);
        if(attempts.some(row=>Number(row.fresh))) return;
        const mode=String(b.assignment_mode||'AUTO').toUpperCase();
        if (!attempts.length && (mode!=='AUTO'||b.provider_id)) return;
        let result:Record<string,any>|undefined;
        if(mode==='AUTO') {
          result=await dispatchWithConn(conn,id);
          if(!result.success) throw Error('Reroute failed');
        } else {
          await executeStmt(conn,`UPDATE visit_dispatch_attempts SET outcome='timed_out',responded_at=NOW()
            WHERE visit_id=? AND outcome='pending' AND expires_at<=NOW()`,[id]);
          await executeStmt(conn,`UPDATE booking_requests SET status='EXPIRED',responded_at=NOW()
            WHERE booking_id=? AND status='PENDING' AND expires_at<=NOW()`,[id]);
          await executeStmt(conn,`UPDATE bookings SET provider_id=NULL,provider_name=NULL,request_expires_at=NULL
            WHERE id=?`,[id]);
        }
        return {attempts,mode,patientId:b.patient_id,result};
      });
      if(!outcome) continue;
      for(const row of outcome.attempts) emitRealtimeEvent('dispatch_expired',{
        bookingId:id,providerId:row.provider_id,patientId:outcome.patientId,requestId:row.id,
        assignmentMode:outcome.mode,status:'EXPIRED',remainingSeconds:0,
      });
      if(outcome.result) emitDispatchResultEvent(outcome.result,true);
    } catch { console.warn('Dispatch recovery deferred'); }
  }
}

export async function processExpiredDispatches(minIntervalMs = 2800): Promise<void> {
  const now = Date.now();
  if (now - lastSweepMs < minIntervalMs) return;
  if (activeSweepPromise) {
    await activeSweepPromise;
    return;
  }
  lastSweepMs = now;
  activeSweepPromise = runDispatchSweepOnce().then(()=>recordSweep('dispatch',true)).catch(()=>{recordSweep('dispatch',false);console.warn("Dispatch sweep unavailable");}).finally(() => {
    activeSweepPromise = null;
  });
  await activeSweepPromise;
}

export async function respondToVisitOfferInDb(
  attemptOrRequestId: string | null,
  bookingId: string | null,
  action: string,
  providerId: string | null = null,
  declineDetails: { reasonCode?: string | null; reasonNotes?: string | null; isTimeout?: boolean } = {}
): Promise<Record<string, any>> {
  let nextAutoDispatchResult: Record<string, any> | null = null;

  const result = await withTransaction(async (conn) => {
    let attemptRow: DbRow | null = null;
    if (attemptOrRequestId) {
      attemptRow = await queryOne(
        conn,
        `SELECT vda.*, (TIMESTAMPDIFF(SECOND, NOW(), vda.expires_at)) AS remaining_seconds
         FROM visit_dispatch_attempts vda
         WHERE vda.id = ?
         FOR UPDATE;`,
        [attemptOrRequestId]
      );
    } else if (bookingId) {
      if (providerId) {
        attemptRow = await queryOne(
          conn,
          `SELECT vda.*, (TIMESTAMPDIFF(SECOND, NOW(), vda.expires_at)) AS remaining_seconds
           FROM visit_dispatch_attempts vda
           WHERE vda.visit_id = ? AND vda.provider_id = ?
           ORDER BY vda.requested_at DESC LIMIT 1 FOR UPDATE;`,
          [bookingId, providerId]
        );
      } else {
        attemptRow = await queryOne(
          conn,
          `SELECT vda.*, (TIMESTAMPDIFF(SECOND, NOW(), vda.expires_at)) AS remaining_seconds
           FROM visit_dispatch_attempts vda
           WHERE vda.visit_id = ?
           ORDER BY vda.requested_at DESC LIMIT 1 FOR UPDATE;`,
          [bookingId]
        );
      }
    }

    if (!attemptRow || (bookingId && attemptRow.visit_id!==bookingId))
      return {success:false,httpStatus:409,error:'A matching offer is required'};
    const resolvedBookingId = String(attemptRow?.visit_id || bookingId || '').trim();
    if (!resolvedBookingId) {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 404,
        error: 'Dispatch request or booking not found.',
      };
    }

    const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? FOR UPDATE;', [
      resolvedBookingId,
    ]);
    if (!booking) {
      await conn.rollback();
      return { success: false, httpStatus: 404, error: 'Booking not found.' };
    }

    const resolvedProviderId = String(providerId || attemptRow?.provider_id || '').trim();
    if (!resolvedProviderId) {
      await conn.rollback();
      return { success: false, httpStatus: 400, error: 'providerId is required.' };
    }

    const actionUpper = action.toUpperCase();
    const isTimeoutDecline = actionUpper === 'DECLINE' && Boolean(declineDetails.isTimeout);

    if (attemptRow) {
      if (attemptRow.provider_id !== resolvedProviderId) {
        await conn.rollback();
        return {
          success: false,
          httpStatus: 403,
          error: 'This dispatch offer belongs to another provider.',
        };
      }
      if (attemptRow.outcome !== 'pending' ||
          (isTimeoutDecline ? Number(attemptRow.remaining_seconds)>0 : Number(attemptRow.remaining_seconds)<=0)) {
        await conn.rollback();
        return {
          success: false,
          httpStatus: 409,
          error: `Acceptance window expired (${ACCEPTANCE_WINDOW_SECONDS}s limit) or offer already resolved (${attemptRow.outcome}).`,
        };
      }
    }

    const bkStatusLower = String(booking.status || '').toLowerCase();
    if (
      !['requested', 'awaiting_provider_approval', 'assigning', 'confirmed'].includes(bkStatusLower)
    ) {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 409,
        error: `Visit #${resolvedBookingId} is no longer accepting responses (current status: ${booking.status}).`,
      };
    }

    if (actionUpper === 'ACCEPT') {
      const provLock = await queryOne(
        conn,
        `SELECT p.*, u.name, u.phone
         FROM providers p
         LEFT JOIN users u ON p.user_id = u.uid
         WHERE p.id = ?
         FOR UPDATE;`,
        [resolvedProviderId]
      );
      if (!provLock) {
        await conn.rollback();
        return { success: false, httpStatus: 404, error: 'Provider profile not found.' };
      }

      if (!await eligibleForServices(conn,resolvedProviderId,extractServiceIdsFromBookingRow(booking),true))
        return {success:false,httpStatus:409,error:'Provider no longer eligible for this visit'};

      const activeBookings = await queryAll(
        conn,
        `SELECT id, status, care_duration, booking_items, service_started_at, is_queued_followup
         FROM bookings
         WHERE provider_id = ? AND id <> ?
           AND LOWER(status) IN (${ACTIVE_STATUS_SQL_LIST});`,
        [resolvedProviderId, resolvedBookingId]
      );

      let isQueuedFollowup = false;
      let precedingBookingId: string | null = booking.preceding_booking_id
        ? String(booking.preceding_booking_id)
        : null;
      let estimatedQueueStartAt: Date | null = null;

      if (!activeBookings.length && !Number(provLock.is_available))
        return {success:false,httpStatus:409,error:'Provider no longer available'};
      if (activeBookings.length > 0) {
        const canQueue =
          Boolean(provLock.accept_queued_visits ?? 1) &&
          activeBookings.length === 1 &&
          ['in_progress', 'service_started'].includes(String(activeBookings[0].status || '').toLowerCase()) &&
          !Boolean(activeBookings[0].is_queued_followup);
        if (!canQueue) {
          await conn.rollback();
          return {
            success: false,
            httpStatus: 409,
            error: `Provider already has active visit #${activeBookings[0].id} and cannot accept another concurrently.`,
          };
        }
        isQueuedFollowup = true;
        precedingBookingId = String(activeBookings[0].id);
        const startedMs = activeBookings[0].service_started_at
          ? new Date(activeBookings[0].service_started_at).getTime()
          : Date.now();
        const expMins = parseExpectedDurationMinutes(
          activeBookings[0].care_duration,
          safeJsonParse(activeBookings[0].booking_items)
        );
        estimatedQueueStartAt = new Date(Math.max(Date.now() + 5 * 60000, startedMs + expMins * 60000));
      }

      const provName = String(provLock.name || 'Care Specialist');
      const provPhone = String(provLock.phone || '');
      const provTitle = String(provLock.title || 'Registered Nurse (RN)');
      const generatedOtp = booking.start_service_otp || String(randomInt(1000, 9999));

      if (attemptRow) {
        await executeStmt(
          conn,
          `UPDATE visit_dispatch_attempts SET outcome = 'accepted', responded_at = NOW() WHERE id = ?;`,
          [attemptRow.id]
        );
        await executeStmt(
          conn,
          `UPDATE booking_requests SET status = 'ACCEPTED', responded_at = NOW() WHERE id = ?;`,
          [attemptRow.id]
        );
      }

      await executeStmt(
        conn,
        `UPDATE visit_dispatch_attempts SET outcome = 'timed_out', responded_at = NOW() WHERE visit_id = ? AND outcome = 'pending';`,
        [resolvedBookingId]
      );
      await executeStmt(
        conn,
        `UPDATE booking_requests SET status = 'EXPIRED', responded_at = NOW() WHERE booking_id = ? AND status = 'PENDING';`,
        [resolvedBookingId]
      );
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'accepted',
             provider_id = ?,
             provider_name = ?,
             request_expires_at = NULL,
             start_service_otp = COALESCE(NULLIF(start_service_otp, ''), ?),
             current_eta_minutes = COALESCE(current_eta_minutes, 15),
             is_queued_followup = ?,
             preceding_booking_id = ?,
             estimated_queue_start_at = ?
         WHERE id = ?;`,
        [
          resolvedProviderId,
          provName,
          generatedOtp,
          isQueuedFollowup ? 1 : 0,
          precedingBookingId,
          estimatedQueueStartAt,
          resolvedBookingId,
        ]
      );
      await executeStmt(conn, 'UPDATE providers SET is_available = 0 WHERE id = ?;', [
        resolvedProviderId,
      ]);
      if (!isQueuedFollowup) {
        await executeStmt(
          conn,
          `UPDATE provider_live_locations SET duty_status = 'dispatched', active_booking_id = ? WHERE provider_id = ?;`,
          [resolvedBookingId, resolvedProviderId]
        );
      }

      const updatedRow = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [
        resolvedBookingId,
      ]);
      const enriched = updatedRow
        ? await redactAndEnrichBooking(conn, mapBookingRow(updatedRow))
        : null;
      return {
        success: true,
        httpStatus: 200,
        status: 'ACCEPTED',
        bookingStatus: 'accepted',
        isQueuedFollowup,
        bookingId: resolvedBookingId,
        patientId: booking.patient_id,
        providerId: resolvedProviderId,
        providerName: provName,
        providerPhone: provPhone,
        providerTitle: provTitle,
        booking: enriched,
      };
    }

    if (actionUpper === 'DECLINE') {
      const outcomeValue = isTimeoutDecline ? 'timed_out' : 'declined';
      const reqOutcome = isTimeoutDecline ? 'EXPIRED' : 'REJECTED';
      if (attemptRow) {
        await executeStmt(
          conn,
          `UPDATE visit_dispatch_attempts SET outcome = ?, responded_at = COALESCE(responded_at, NOW()) WHERE id = ?;`,
          [outcomeValue, attemptRow.id]
        );
        await executeStmt(
          conn,
          `UPDATE booking_requests SET status = ?, responded_at = COALESCE(responded_at, NOW()) WHERE id = ?;`,
          [reqOutcome, attemptRow.id]
        );
      } else {
        const declineId = `vda-dec-${base36Now()}-${randomInt(1000, 9999)}`;
        await executeStmt(
          conn,
          `INSERT INTO visit_dispatch_attempts
             (id, visit_id, provider_id, attempt_number, pass_number, outcome, requested_at, expires_at, responded_at)
           VALUES (?, ?, ?, 1, 1, ?, NOW(), NOW(), NOW());`,
          [declineId, resolvedBookingId, resolvedProviderId, outcomeValue]
        );
      }

      const rawReason = String(declineDetails.reasonCode || '').trim().toUpperCase();
      let declineReasonCode: 'DISTANCE_TOO_FAR' | 'MISSING_EQUIPMENT' | 'ON_BREAK_SHIFT_END' | 'SKILL_MISMATCH' | 'OTHER' | 'TIMEOUT';
      if (isTimeoutDecline || rawReason === 'TIMER_EXPIRED' || rawReason === 'TIMEOUT') {
        declineReasonCode = 'TIMEOUT';
      } else if (rawReason === 'TOO_FAR' || rawReason === 'DISTANCE_TOO_FAR') {
        declineReasonCode = 'DISTANCE_TOO_FAR';
      } else if (rawReason === 'MISSING_EQUIPMENT' || rawReason === 'EQUIPMENT_UNAVAILABLE') {
        declineReasonCode = 'MISSING_EQUIPMENT';
      } else if (rawReason === 'UNAVAILABLE' || rawReason === 'ON_BREAK_SHIFT_END' || rawReason === 'OUTSIDE_SHIFT') {
        declineReasonCode = 'ON_BREAK_SHIFT_END';
      } else if (rawReason === 'SKILL_MISMATCH') {
        declineReasonCode = 'SKILL_MISMATCH';
      } else {
        declineReasonCode = 'OTHER';
      }

      const declineNote = declineDetails.reasonNotes
        ? String(declineDetails.reasonNotes).trim().slice(0, 255)
        : null;

      const dispatchMode = booking.preceding_booking_id
        ? 'QUEUED_NEXT'
        : String(booking.assignment_mode || 'AUTO').toUpperCase() === 'MANUAL'
        ? 'MANUAL_SELECT'
        : 'AUTO_ASSIGN';

      await executeStmt(
        conn,
        `INSERT INTO dispatch_decline_logs
           (booking_id, provider_id, dispatch_mode, action_type, decline_reason_code, decline_note, distance_km, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NOW());`,
        [
          resolvedBookingId,
          resolvedProviderId,
          dispatchMode,
          isTimeoutDecline ? 'TIMED_OUT' : 'DECLINED',
          declineReasonCode,
          declineNote,
        ]
      );

      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'requested', provider_id = NULL, provider_name = NULL, request_expires_at = NULL, preceding_booking_id = NULL
         WHERE id = ?;`,
        [resolvedBookingId]
      );

      const mode = String(booking.assignment_mode || 'AUTO').toUpperCase();
      if (mode === 'AUTO') {
        nextAutoDispatchResult = await dispatchNextProviderForVisitInDb(resolvedBookingId, {
          conn,
        });
      }

      return {
        success: true,
        httpStatus: 200,
        status: isTimeoutDecline ? 'TIMED_OUT' : 'DECLINED',
        bookingId: resolvedBookingId,
        patientId: booking.patient_id,
        providerId: resolvedProviderId,
        requestId: attemptRow?.id || null,
        assignmentMode: mode,
        reasonCode: declineReasonCode,
        nextDispatch: nextAutoDispatchResult,
        message:
          mode === 'AUTO'
            ? 'Request declined. Immediately routed to next eligible specialist.'
            : 'Request declined by provider.',
      };
    }

    await conn.rollback();
    return {
      success: false,
      httpStatus: 400,
      error: 'Invalid action. Expected ACCEPT or DECLINE.',
    };
  });

  if (result.status === 'ACCEPTED') {
    const bookingObj = result.booking || {};
    emitRealtimeEvent('booking_accepted', {
      bookingId: result.bookingId,
      patientId: result.patientId || bookingObj.patientId,
      providerId: result.providerId,
      providerName: result.providerName,
      providerTitle: result.providerTitle,
      isQueuedFollowup: Boolean(result.isQueuedFollowup),
      status: 'ACCEPTED',
      bookingStatus: 'accepted',
      booking: bookingObj,
      provider: {
        id: result.providerId,
        name: bookingObj.providerName || result.providerName,
        title: bookingObj.providerTitle || result.providerTitle,
        avatar: bookingObj.providerAvatar,
        rating: bookingObj.providerRating,
        reviewCount: bookingObj.providerReviewCount,
        experienceYears: bookingObj.providerExperienceYears,
        skills: bookingObj.providerSkills || [],
        qualifications: bookingObj.providerQualifications,
        maskedCallEnabled: true,
      },
    });
  } else if (result.status === 'DECLINED' || result.status === 'TIMED_OUT') {
    emitRealtimeEvent('booking_declined', {
      bookingId: result.bookingId,
      patientId: result.patientId,
      providerId: result.providerId,
      requestId: result.requestId,
      assignmentMode: result.assignmentMode,
      reasonCode: result.reasonCode,
      status: result.status === 'TIMED_OUT' ? 'EXPIRED' : 'REJECTED',
      remainingSeconds: 0,
      message: result.message,
    });
    if (result.nextDispatch) {
      emitDispatchResultEvent(result.nextDispatch, true);
    }
  }

  return result;
}

export async function getRedactedIncomingDispatches(
  providerOrUserId: string
): Promise<Record<string, any>[]> {
  await processExpiredDispatches(2000);
  return withConnection(async (conn) => {
    const prov = await queryOne(
      conn,
      `SELECT p.id, p.service_radius_km, p.base_latitude, p.base_longitude, loc.latitude, loc.longitude
       FROM providers p
       LEFT JOIN provider_live_locations loc ON loc.provider_id = p.id
       WHERE p.id = ? OR p.user_id = ?
       LIMIT 1;`,
      [providerOrUserId, providerOrUserId]
    );
    if (!prov) return [];
    const providerId = String(prov.id);
    const provLat = isValidCoord(prov.latitude, prov.longitude)
      ? Number(prov.latitude)
      : isValidCoord(prov.base_latitude, prov.base_longitude)
      ? Number(prov.base_latitude)
      : null;
    const provLng = isValidCoord(prov.latitude, prov.longitude)
      ? Number(prov.longitude)
      : isValidCoord(prov.base_latitude, prov.base_longitude)
      ? Number(prov.base_longitude)
      : null;

    const rows = await queryAll(
      conn,
      `SELECT vda.id AS request_id, vda.visit_id AS booking_id, vda.provider_id,
              vda.attempt_number, vda.pass_number, vda.expires_at,
              (TIMESTAMPDIFF(SECOND, NOW(), vda.expires_at)) AS remaining_seconds,
              b.service_name, b.delivery_address, b.address_id, b.patient_id,
              b.total_amount, b.platform_fee, b.subtotal, b.booking_items, b.assignment_mode,
              b.time_slot, b.care_duration, b.preceding_booking_id
       FROM visit_dispatch_attempts vda
       JOIN bookings b ON vda.visit_id = b.id
       WHERE vda.provider_id = ?
         AND vda.outcome = 'pending'
         AND vda.expires_at > NOW()
         AND LOWER(b.status) IN ('requested', 'awaiting_provider_approval', 'assigning')
       ORDER BY vda.requested_at DESC;`,
      [providerId]
    );

    const out: Record<string, any>[] = [];
    for (const r of rows) {
      const rem = Math.max(0, Number.parseInt(String(r.remaining_seconds || 0), 10) || 0);
      if (rem <= 0) continue;
      const [patLat, patLng] = await resolvePatientCoordinates(
        conn,
        null,
        r.address_id ? String(r.address_id) : null,
        r.patient_id ? String(r.patient_id) : null
      );
      let distanceKm: number | null = null;
      let etaMinutes: number | null = 15;
      if (isValidCoord(patLat, patLng) && isValidCoord(provLat, provLng)) {
        distanceKm = calculateHaversineDistance(
          patLat as number,
          patLng as number,
          provLat as number,
          provLng as number
        );
        etaMinutes = calculateEtaMinutes(distanceKm);
      }
      const { subcategories, servicesSummary } = buildBookingServicesSummary(r);
      const totalAmt = num(r.total_amount);
      const fee = num(r.platform_fee);
      out.push({
        requestId: r.request_id,
        bookingId: r.booking_id,
        providerId: r.provider_id,
        attemptNumber: r.attempt_number || 1,
        passNumber: r.pass_number || 1,
        dispatchMode: r.preceding_booking_id ? 'QUEUED_NEXT' : 'PRIMARY',
        precedingBookingId: r.preceding_booking_id || null,
        remainingSeconds: rem,
        expiresAt: safeIsoUtc(r.expires_at),
        assignmentMode: String(r.assignment_mode || 'AUTO').toUpperCase(),
        category: (servicesSummary[0]?.category as string) || (r.category as string) || 'Clinical Care',
        serviceName: r.service_name || 'Healthcare Visit',
        subcategories,
        servicesSummary,
        localityAreaName: extractLocalityAreaName(r.delivery_address),
        distanceKm,
        etaMinutes,
        estimatedNetPayout: Math.max(0, totalAmt - fee),
        totalAmount: totalAmt,
        timeSlot: r.time_slot || 'Immediate',
        careDuration: r.care_duration || '',
      });
    }
    return out;
  });
}

export async function acceptRedactedDispatch(
  providerOrUserId: string,
  bookingId: string,
  requestId: string | null = null
): Promise<Record<string, any>> {
  const providerId = await withConnection(async (conn) => {
    const prov = await queryOne(
      conn,
      'SELECT id FROM providers WHERE id = ? OR user_id = ? LIMIT 1;',
      [providerOrUserId, providerOrUserId]
    );
    return prov?.id ? String(prov.id) : providerOrUserId;
  });
  return respondToVisitOfferInDb(requestId, bookingId, 'ACCEPT', providerId);
}

export async function declineRedactedDispatch(
  providerOrUserId: string,
  bookingId: string,
  payload: {
    requestId?: string | null;
    reasonCode?: string | null;
    reasonNotes?: string | null;
    isTimeout?: boolean;
  } = {}
): Promise<Record<string, any>> {
  const providerId = await withConnection(async (conn) => {
    const prov = await queryOne(
      conn,
      'SELECT id FROM providers WHERE id = ? OR user_id = ? LIMIT 1;',
      [providerOrUserId, providerOrUserId]
    );
    return prov?.id ? String(prov.id) : providerOrUserId;
  });
  return respondToVisitOfferInDb(
    payload.requestId || null,
    bookingId,
    'DECLINE',
    providerId,
    {
      reasonCode: payload.reasonCode || null,
      reasonNotes: payload.reasonNotes || null,
      isTimeout: Boolean(payload.isTimeout),
    }
  );
}

