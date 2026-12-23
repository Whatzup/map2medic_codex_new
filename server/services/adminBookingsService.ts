import {returnPackageCredit} from './packageFunding.ts';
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

function pagination(page: number, limit: number, total: number) {
  const totalPages = total > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
  return { page, limit, total, totalPages };
}
export async function listAdminBookings(opts: {
  bucket?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { bucket = 'all', search = '', page = 1, limit = 20 } = opts;
  const clauses: string[] = [];
  const params: unknown[] = [];

  const normBucket = (bucket || 'all').trim().toLowerCase();
  if (normBucket === 'needs_attention') {
    clauses.push(
      "LOWER(b.status) IN ('requested','searching','assigning','awaiting_provider_approval','reassigning','provider_cancelled','no_provider_available','pending')"
    );
  } else if (normBucket === 'active') {
    clauses.push(
      "LOWER(b.status) IN ('accepted','assigned','confirmed','enroute','en_route','on_the_way','arriving','arrived','in_progress','service_started','awaiting_completion_confirmation')"
    );
  } else if (normBucket === 'completed') {
    clauses.push("LOWER(b.status) = 'completed'");
  } else if (normBucket === 'cancelled') {
    clauses.push("LOWER(b.status) = 'cancelled'");
  }

  const cleanSearch = (search || '').trim();
  if (cleanSearch) {
    const like = `%${cleanSearch}%`;
    clauses.push(
      "(b.id LIKE ? OR b.patient_name LIKE ? OR b.patient_phone LIKE ? OR b.service_name LIKE ? OR COALESCE(b.provider_name, '') LIKE ?)"
    );
    params.push(like, like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  return withConnection(async (conn) => {
    const countRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS cnt FROM bookings b ${whereSql};`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    const rows = await queryAll(
      conn,
      `SELECT b.*, u_prov.name AS live_provider_name, p.title AS provider_title,
              (SELECT COUNT(*) FROM prescriptions rx WHERE rx.booking_id = b.id) AS rx_count
       FROM bookings b
       LEFT JOIN providers p ON b.provider_id = p.id
       LEFT JOIN users u_prov ON p.user_id = u_prov.uid
       ${whereSql}
       ORDER BY b.created_at DESC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    const items = rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      patientName: r.patient_name || 'Patient',
      patientPhone: r.patient_phone || '',
      providerId: r.provider_id,
      providerName: r.live_provider_name || r.provider_name || null,
      providerTitle: r.provider_title || null,
      serviceName: r.service_name || 'Home Visit',
      deliveryAddress: r.delivery_address || '',
      status: r.status || 'requested',
      assignmentMode: r.assignment_mode || 'AUTO',
      totalAmount: num(r.total_amount),
      paymentMethod: r.payment_method || 'upi',
      paymentStatus: r.payment_status || 'pending',
      startServiceOtp: r.start_service_otp,
      isCompletedByPatient: Boolean(r.is_completed_by_patient),
      isCompletedByProvider: Boolean(r.is_completed_by_provider),
      rxCount: Number(r.rx_count || 0),
      scheduledDate: safeIsoUtc(r.scheduled_date),
      timeSlot: r.time_slot || '',
      createdAt: safeIsoUtc(r.created_at),
    }));

    return { items, ...pagination(page, limit, total) };
  });
}

export async function getAdminBookingTimeline(
  admin: AdminPrincipal,
  bookingId: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const b = await queryOne(
      conn,
      `SELECT b.*, u_prov.name AS live_provider_name, p.title AS provider_title, u_prov.phone AS provider_phone
       FROM bookings b
       LEFT JOIN providers p ON b.provider_id = p.id
       LEFT JOIN users u_prov ON p.user_id = u_prov.uid
       WHERE b.id = ?
       LIMIT 1;`,
      [bookingId]
    );
    if (!b) throw new HttpError(404, 'Booking not found.');

    const [history, attempts, rxRows, vitalsRows, eligibleProviders] = await Promise.all([
      queryAll(
        conn,
        `SELECT id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at
         FROM booking_status_history
         WHERE booking_id = ?
         ORDER BY created_at ASC, id ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT vda.id, vda.provider_id, vda.attempt_number, vda.pass_number, vda.outcome,
                vda.requested_at, vda.expires_at, vda.responded_at, u.name AS provider_name
         FROM visit_dispatch_attempts vda
         LEFT JOIN providers p ON vda.provider_id = p.id
         LEFT JOIN users u ON p.user_id = u.uid
         WHERE vda.visit_id = ?
         ORDER BY vda.pass_number ASC, vda.attempt_number ASC, vda.requested_at ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, medication_name, dosage, frequency, instructions, duration_days, issued_at
         FROM prescriptions
         WHERE booking_id = ?
         ORDER BY issued_at DESC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, blood_pressure_sys, blood_pressure_dia, heart_rate, temperature_c, spo2, glucose_mg_dl, recorded_at
         FROM patient_vitals_history
         WHERE booking_id = ?
         ORDER BY recorded_at DESC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT p.id, u.name, p.title, p.is_available, p.verification_status, p.current_location_name
         FROM providers p
         JOIN users u ON p.user_id = u.uid
         WHERE COALESCE(p.verification_status, 'pending_review') = 'approved'
           AND COALESCE(u.account_status, 'active') = 'active'
         ORDER BY p.is_available DESC, u.name ASC
         LIMIT 50;`
      ),
    ]);

    await writeAdminAuditLog(conn, {
      admin,
      action: 'PATIENT_PHI_VIEWED',
      targetType: 'booking',
      targetId: bookingId,
      afterState: { rx_count: rxRows.length, vitals_count: vitalsRows.length },
      reason: 'Admin opened Visit Inspector Drawer',
    });

    const prescriptions = rxRows.map((r) => {
      const [doc, cleanNotes] = extractDoctorAndNotes(r.instructions);
      const [fileUrl, fileName, strippedNotes] = extractFileUrlAndName(cleanNotes);
      return {
        id: r.id,
        medicationName: r.medication_name,
        doctor: doc,
        dosage: r.dosage,
        frequency: r.frequency,
        instructions: strippedNotes || cleanNotes,
        fileUrl,
        fileName,
        issuedAt: safeIsoUtc(r.issued_at),
      };
    });

    return {
      booking: {
        id: b.id,
        patientId: b.patient_id,
        patientName: b.patient_name || 'Patient',
        patientPhone: b.patient_phone || '',
        deliveryAddress: b.delivery_address || '',
        providerId: b.provider_id,
        providerName: b.live_provider_name || b.provider_name,
        providerTitle: b.provider_title,
        serviceName: b.service_name,
        status: b.status,
        assignmentMode: b.assignment_mode || 'AUTO',
        totalAmount: num(b.total_amount),
        subtotal: num(b.subtotal),
        platformFee: num(b.platform_fee),
        discount: num(b.discount),
        paymentMethod: b.payment_method,
        paymentStatus: b.payment_status,
        medicalNotes: b.medical_notes || '',
        startServiceOtp: b.start_service_otp,
        isCompletedByPatient: Boolean(b.is_completed_by_patient),
        isCompletedByProvider: Boolean(b.is_completed_by_provider),
        cancelReason: b.cancel_reason,
        cancelledBy: b.cancelled_by,
        bookingItems: safeJsonParse(b.booking_items) || [],
        createdAt: safeIsoUtc(b.created_at),
      },
      statusHistory: history.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        changedByUserId: h.changed_by_user_id,
        changedByRole: h.changed_by_role,
        reasonNotes: h.reason_notes,
        createdAt: safeIsoUtc(h.created_at),
      })),
      dispatchAttempts: attempts.map((a) => ({
        id: a.id,
        providerId: a.provider_id,
        providerName: a.provider_name || a.provider_id,
        attemptNumber: Number.parseInt(String(a.attempt_number || 1), 10) || 1,
        passNumber: Number.parseInt(String(a.pass_number || 1), 10) || 1,
        outcome: a.outcome,
        requestedAt: safeIsoUtc(a.requested_at),
        respondedAt: safeIsoUtc(a.responded_at),
      })),
      prescriptions,
      vitalsHistory: vitalsRows.map((v) => ({
        id: v.id,
        bpSystolic: v.blood_pressure_sys,
        bpDiastolic: v.blood_pressure_dia,
        heartRateBpm: v.heart_rate,
        temperatureCelsius:
          v.temperature_c !== null && v.temperature_c !== undefined ? num(v.temperature_c) : null,
        spo2Pct: v.spo2,
        bloodGlucoseMgdl: v.glucose_mg_dl,
        recordedAt: safeIsoUtc(v.recorded_at),
      })),
      eligibleProviders: eligibleProviders.map((ep) => ({
        id: ep.id,
        name: ep.name,
        title: ep.title || '',
        isAvailable: Boolean(ep.is_available),
        location: ep.current_location_name || '',
      })),
    };
  });
}

export async function reassignBookingProviderAdmin(opts: {
  admin: AdminPrincipal;
  bookingId: string;
  providerId?: string | null;
  mode?: string;
  reason?: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    admin,
    bookingId,
    providerId = null,
    mode = 'MANUAL',
    reason = 'Admin operational reassignment',
  } = opts;
  const normMode = (mode || 'MANUAL').trim().toUpperCase();
  if (normMode !== 'AUTO' && normMode !== 'MANUAL') {
    throw new HttpError(400, 'mode must be AUTO or MANUAL.');
  }
  if (normMode === 'MANUAL' && !(providerId || '').trim()) {
    throw new HttpError(400, 'providerId is required for manual reassignment.');
  }

  const emitRes = await withTransaction(async (conn) => {
    const b = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1 FOR UPDATE;', [
      bookingId,
    ]);
    if (!b) throw new HttpError(404, 'Booking not found.');
    const curStatus = String(b.status || '').toLowerCase();
    if (curStatus === 'completed' || curStatus === 'cancelled') {
      throw new HttpError(409, `Cannot reassign a ${curStatus} booking.`);
    }

    const prevProvId = b.provider_id;
    await executeStmt(
      conn,
      `UPDATE visit_dispatch_attempts SET outcome = 'timed_out', responded_at = COALESCE(responded_at, NOW()) WHERE visit_id = ? AND outcome = 'pending';`,
      [bookingId]
    );
    await executeStmt(
      conn,
      `UPDATE booking_requests SET status = 'EXPIRED', responded_at = COALESCE(responded_at, NOW()) WHERE booking_id = ? AND status = 'PENDING';`,
      [bookingId]
    );

    if (normMode === 'MANUAL' && providerId) {
      const prov = await queryOne(
        conn,
        `SELECT p.id, u.name, p.verification_status, u.account_status
         FROM providers p
         JOIN users u ON p.user_id = u.uid
         WHERE p.id = ?
         LIMIT 1;`,
        [providerId]
      );
      if (!prov) throw new HttpError(404, 'Target provider not found.');
      if (
        (prov.verification_status || 'pending_review') !== 'approved' ||
        (prov.account_status || 'active') !== 'active'
      ) {
        throw new HttpError(
          409,
          'Target provider must be approved and active before assignment.'
        );
      }

      const otpVal = b.start_service_otp || String(1000 + crypto.randomInt(0, 9000));
      await executeStmt(
        conn,
        `UPDATE bookings
         SET provider_id = ?,
             provider_name = ?,
             assignment_mode = 'MANUAL',
             status = 'accepted',
             start_service_otp = ?
         WHERE id = ?;`,
        [providerId, prov.name, otpVal, bookingId]
      );
      await executeStmt(
        conn,
        `INSERT INTO booking_status_history
           (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at)
         VALUES (?, ?, 'accepted', ?, 'admin', ?, NOW());`,
        [bookingId, curStatus, admin.uid, reason]
      );
      await writeAdminAuditLog(conn, {
        admin,
        action: 'BOOKING_REASSIGNED_DIRECT',
        targetType: 'booking',
        targetId: bookingId,
        beforeState: { status: curStatus, provider_id: prevProvId },
        afterState: { status: 'accepted', provider_id: providerId, provider_name: prov.name },
        reason,
      });
      return {
        success: true,
        bookingId,
        status: 'accepted',
        providerId,
        providerName: prov.name,
      };
    }

    await executeStmt(
      conn,
      `UPDATE bookings
       SET assignment_mode = 'AUTO',
           status = 'requested',
           provider_id = NULL,
           provider_name = NULL
       WHERE id = ?;`,
      [bookingId]
    );
    await executeStmt(
      conn,
      `INSERT INTO booking_status_history
         (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at)
       VALUES (?, ?, 'requested', ?, 'admin', ?, NOW());`,
      [bookingId, curStatus, admin.uid, reason]
    );
    await writeAdminAuditLog(conn, {
      admin,
      action: 'BOOKING_REASSIGNED_AUTO',
      targetType: 'booking',
      targetId: bookingId,
      beforeState: { status: curStatus, provider_id: prevProvId },
      afterState: { status: 'requested', assignment_mode: 'AUTO' },
      reason,
    });
    return null;
  });

  if (normMode === 'AUTO') {
    const dispatchRes = await dispatchNextProviderForVisitInDb(bookingId, {
      ignorePriorTimeouts: true,
    });
    emitRealtimeEvent('booking_updated', {
      bookingId,
      status: dispatchRes.bookingStatus || 'requested',
    });
    return { success: true, bookingId, dispatch: dispatchRes };
  }

  emitRealtimeEvent('booking_updated', { bookingId, status: 'accepted', providerId });
  return emitRes || { success: true, bookingId };
}

export async function overrideBookingStatusAdmin(opts: {
  admin: AdminPrincipal;
  bookingId: string;
  newStatus: string;
  reason: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { admin, bookingId, newStatus, reason } = opts;
  const cleanStatus = (newStatus || '').trim().toLowerCase();
  const cleanReason = (reason || '').trim();
  const allowedOverrideStatuses = new Set([
    'requested',
    'accepted',
    'enroute',
    'arrived',
    'in_progress',
    'completed',
    'cancelled',
  ]);
  if (!allowedOverrideStatuses.has(cleanStatus)) {
    throw new HttpError(400, `Unsupported status '${cleanStatus}'.`);
  }
  if (!cleanReason) {
    throw new HttpError(400, 'An administrative reason is mandatory for status overrides.');
  }

  const prevStatus = await withTransaction(async (conn) => {
    const b = await queryOne(
      conn,
      'SELECT id, status, provider_id, patient_id,is_completed_by_patient,is_completed_by_provider FROM bookings WHERE id = ? LIMIT 1 FOR UPDATE;',
      [bookingId]
    );
    if (!b) throw new HttpError(404, 'Booking not found.');
    const oldStatus = String(b.status || '');
    if (['cancelled','completed'].includes(oldStatus.toLowerCase()))
      throw new HttpError(409, 'Finalized visits cannot be overridden');

    if (cleanStatus === 'cancelled') {
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'cancelled',
             cancelled_by = 'admin',
             payment_status = CASE WHEN payment_status='paid' THEN 'refund_pending' ELSE payment_status END,
             cancelled_at = NOW(),
             cancel_reason = ?
         WHERE id = ?;`,
        [cleanReason, bookingId]
      );
      await returnPackageCredit(conn,bookingId);
    await executeStmt(
        conn,
        `UPDATE visit_dispatch_attempts SET outcome = 'timed_out', responded_at = NOW() WHERE visit_id = ? AND outcome = 'pending';`,
        [bookingId]
      );
    } else if (cleanStatus === 'completed') {
      if(!b.is_completed_by_patient||!b.is_completed_by_provider)throw new HttpError(409,'Both patient and provider must confirm completion before this visit can be completed');
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'completed'
         WHERE id = ?;`,
        [bookingId]
      );
    } else {
      await executeStmt(conn, 'UPDATE bookings SET status = ? WHERE id = ?;', [
        cleanStatus,
        bookingId,
      ]);
    }

    if (['completed','cancelled'].includes(cleanStatus)) {
    await executeStmt(conn,"UPDATE booking_addon_requests SET status='EXPIRED',responded_at=NOW() WHERE booking_id=? AND status='PENDING_PATIENT'",[bookingId]);
      await executeStmt(conn, `UPDATE booking_requests SET status='EXPIRED',responded_at=COALESCE(responded_at,NOW())
        WHERE booking_id=? AND status IN ('PENDING','ACCEPTED')`,[bookingId]);
      await promoteQueuedFollowupInConn(conn,b.provider_id,bookingId);
    }
    await executeStmt(
      conn,
      `INSERT INTO booking_status_history
         (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at)
       VALUES (?, ?, ?, ?, 'admin', ?, NOW());`,
      [bookingId, oldStatus, cleanStatus, admin.uid, cleanReason]
    );

    await writeAdminAuditLog(conn, {
      admin,
      action: 'BOOKING_STATUS_OVERRIDDEN',
      targetType: 'booking',
      targetId: bookingId,
      beforeState: { status: oldStatus },
      afterState: { status: cleanStatus },
      reason: cleanReason,
    });
    return oldStatus;
  });

  emitRealtimeEvent('booking_updated', { bookingId, status: cleanStatus });
  return { success: true, bookingId, previousStatus: prevStatus, status: cleanStatus };
}

