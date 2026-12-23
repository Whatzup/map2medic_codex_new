import {closeProcedures} from './procedureItems.ts';
import {saveVisitVitals} from './visitVitalsStore.ts';
import {normalizeVitals} from './clinicalVitals.ts';
import {mockMode,reservationTable} from './mockGateway.ts';
import {canonicalJson} from './requestIdentity.ts';
import {packageBill,fundPackage,returnPackageCredit} from './packageFunding.ts';
import {prescriptionIds} from './invoice.ts';
import {stage,canProgress,validVisitCode,clinicalWriteError} from './visitPolicy.ts';
import {quote,bindPayment} from './checkout.ts';
import { bookingScope } from './bookingScope.ts';
import type { AuthUser } from '../middleware/rbac.ts';
import crypto from 'crypto';
import { base36Now, normalizeLast10Digits, randomInt } from '../algorithms.ts';
import { TERMINAL_BOOKING_STATUSES } from '../config.ts';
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
import type { DbConnection, DbRow } from '../db.ts';
import { emitRealtimeEvent } from '../realtime.ts';
import {
  batchRedactAndEnrichBookings,
  emitDispatchResultEvent,
  dispatchNextProviderForVisitInDb,
  mapBookingRow,
  processExpiredDispatches,
  redactAndEnrichBooking,
} from './dispatchService.ts';
import { postVisitSettlementLedgerInConn } from './providerEarningsService.ts';

export class BookingDispatchError extends Error {
  statusCode: number;
  detail: Record<string, any>;

  constructor(statusCode: number, message: string, detail: Record<string, any> = {}) {
    super(message);
    this.statusCode = statusCode;
    this.detail = detail;
  }
}

import { ACTIVE_VISIT_SQL_LIST } from './visitPolicy.ts';

export async function getAllBookings(
  actor: AuthUser | undefined,
  activeOnly = false,
  limit = 60,
  redactPatientPiiForProvider = false
): Promise<Record<string, any>[]> {
  await processExpiredDispatches(3000);
  const safeLimit = Math.max(1, Math.min(Number.parseInt(String(limit || 60), 10) || 60, 200));
  return withConnection(async (conn) => {
    const scope = bookingScope(actor);
    const filter = activeOnly ? " AND status NOT IN ('cancelled','completed')" : '';
    const rows = await queryAll(conn, `SELECT * FROM bookings WHERE ${scope.sql}${filter} ORDER BY created_at DESC LIMIT ?`, [...scope.args, safeLimit]);
    return batchRedactAndEnrichBookings(
      conn,
      rows.map((r) => mapBookingRow(r)),
      { redactPatientPiiForProvider }
    );
  });
}

export async function getVisibleBooking(bookingId: string, actor?: AuthUser) {
  return getSingleBooking(bookingId, actor?.role === 'provider', bookingScope(actor));
}

export async function getSingleBooking(
  bookingId: string,
  redactPatientPiiForProvider = false,
  scope = {sql: '1 = 1', args: [] as string[]}
): Promise<Record<string, any> | null> {
  await processExpiredDispatches(3000);
  return withConnection(async (conn) => {
    const row = await queryOne(conn, `SELECT * FROM bookings WHERE id = ? AND ${scope.sql} LIMIT 1`, [bookingId, ...scope.args]);
    if (!row) return null;
    if (redactPatientPiiForProvider) {
      const res = await batchRedactAndEnrichBookings(conn, [mapBookingRow(row)], {
        redactPatientPiiForProvider: true,
      });
      return res[0] || null;
    }
    return redactAndEnrichBooking(conn, mapBookingRow(row));
  });
}

export async function getVisits(options: {
  providerId?: string | null;
  statusFilter?: string;
  search?: string | null;
  limit?: number;
  offset?: number;
} = {}): Promise<Record<string, any>> {
  await processExpiredDispatches(3000);
  const {
    providerId = null,
    statusFilter = 'all',
    search = null,
    limit = 50,
    offset = 0,
  } = options;

  let normFilter = (statusFilter || 'all').trim().toLowerCase();
  if (!['all', 'active', 'completed', 'cancelled'].includes(normFilter)) {
    normFilter = 'all';
  }
  const safeLimit = Math.max(1, Math.min(Number.parseInt(String(limit || 50), 10) || 50, 100));
  const safeOffset = Math.max(0, Number.parseInt(String(offset || 0), 10) || 0);
  const searchLike = search && search.trim() ? `%${search.trim()}%` : null;

  if (providerId) {
    const searchSql = searchLike
      ? ' AND (b.id LIKE ? OR b.patient_name LIKE ? OR b.service_name LIKE ? OR b.patient_phone LIKE ? OR b.delivery_address LIKE ?)'
      : '';
    const searchParams = searchLike
      ? [searchLike, searchLike, searchLike, searchLike, searchLike]
      : [];

    const tasks: Record<string, Promise<any>> = {
      counts: withConnection((c) =>
        queryOne(
          c,
          `SELECT
             (SELECT COUNT(DISTINCT b.id)
              FROM bookings b
              LEFT JOIN visit_dispatch_attempts vda_p
                ON vda_p.visit_id = b.id
               AND vda_p.provider_id = ?
               AND vda_p.outcome = 'pending'
               AND vda_p.expires_at > NOW()
              WHERE b.status IN (${ACTIVE_VISIT_SQL_LIST})
                AND (b.provider_id = ? OR vda_p.id IS NOT NULL)) AS active_cnt,
             (SELECT COUNT(*)
              FROM bookings
              WHERE provider_id = ?
                AND status = 'completed') AS completed_cnt,
             (SELECT COALESCE(SUM(total_amount), 0)
              FROM bookings
              WHERE provider_id = ?
                AND status = 'completed') AS total_earnings,
             (SELECT COUNT(*)
              FROM bookings
              WHERE provider_id = ?
                AND status = 'cancelled')
             +
             (SELECT COUNT(DISTINCT vda.visit_id)
              FROM visit_dispatch_attempts vda
              JOIN bookings b ON b.id = vda.visit_id
              WHERE vda.provider_id = ?
                AND vda.outcome IN ('declined', 'timed_out')
                AND (b.provider_id IS NULL OR b.provider_id <> ?)) AS cancelled_cnt;`,
          [providerId, providerId, providerId, providerId, providerId, providerId, providerId]
        )
      ),
    };

    if (normFilter === 'active' || normFilter === 'all') {
      tasks.active = withConnection((c) =>
        queryAll(
          c,
          `SELECT DISTINCT b.*
           FROM bookings b
           LEFT JOIN visit_dispatch_attempts vda_p
             ON vda_p.visit_id = b.id
            AND vda_p.provider_id = ?
            AND vda_p.outcome = 'pending'
            AND vda_p.expires_at > NOW()
           WHERE b.status IN (${ACTIVE_VISIT_SQL_LIST})
             AND (b.provider_id = ? OR vda_p.id IS NOT NULL)
             ${searchSql}
           ORDER BY b.created_at DESC
           LIMIT ? OFFSET ?;`,
          [providerId, providerId, ...searchParams, safeLimit, safeOffset]
        )
      );
    }

    if (normFilter === 'completed' || normFilter === 'all') {
      tasks.completed = withConnection((c) =>
        queryAll(
          c,
          `SELECT b.*
           FROM bookings b
           WHERE b.provider_id = ?
             AND b.status = 'completed'
             ${searchSql}
           ORDER BY COALESCE(b.completed_by_provider_at, b.created_at) DESC
           LIMIT ? OFFSET ?;`,
          [providerId, ...searchParams, safeLimit, safeOffset]
        )
      );
    }

    if (normFilter === 'cancelled' || normFilter === 'all') {
      tasks.cancelled_direct = withConnection((c) =>
        queryAll(
          c,
          `SELECT b.*, NULL AS vda_outcome, NULL AS vda_responded_at
           FROM bookings b
           WHERE b.provider_id = ?
             AND b.status = 'cancelled'
             ${searchSql}
           ORDER BY COALESCE(b.cancelled_at, b.created_at) DESC
           LIMIT ? OFFSET ?;`,
          [providerId, ...searchParams, safeLimit, safeOffset]
        )
      );
      tasks.cancelled_dispatch = withConnection((c) =>
        queryAll(
          c,
          `SELECT b.*,
                  vda.outcome AS vda_outcome,
                  vda.responded_at AS vda_responded_at
           FROM visit_dispatch_attempts vda
           JOIN bookings b ON b.id = vda.visit_id
           WHERE vda.provider_id = ?
             AND vda.outcome IN ('declined', 'timed_out')
             AND (b.provider_id IS NULL OR b.provider_id <> ?)
             AND vda.requested_at = (
               SELECT MAX(vda2.requested_at)
               FROM visit_dispatch_attempts vda2
               WHERE vda2.visit_id = vda.visit_id
                 AND vda2.provider_id = ?
                 AND vda2.outcome IN ('declined', 'timed_out')
             )
             ${searchSql}
           ORDER BY COALESCE(vda.responded_at, b.created_at) DESC
           LIMIT ? OFFSET ?;`,
          [providerId, providerId, providerId, ...searchParams, safeLimit, safeOffset]
        )
      );
    }

    const entries = await Promise.all(
      Object.entries(tasks).map(async ([k, p]) => [k, await p] as const)
    );
    const resMap: Record<string, any> = Object.fromEntries(entries);
    const countsRow = resMap.counts || {};
    const counts = {
      active: Number(countsRow.active_cnt || 0),
      completed: Number(countsRow.completed_cnt || 0),
      cancelled: Number(countsRow.cancelled_cnt || 0),
    };
    const totalEarnings = num(countsRow.total_earnings);

    const mappedList: Record<string, any>[] = [];
    for (const r of (resMap.active as DbRow[]) || []) {
      const m = mapBookingRow(r);
      m.providerId = m.providerId || providerId;
      mappedList.push(m);
    }
    for (const r of (resMap.completed as DbRow[]) || []) {
      mappedList.push(mapBookingRow(r));
    }

    if (normFilter === 'cancelled' || normFilter === 'all') {
      const seenCancelledIds = new Set<string>();
      for (const r of (resMap.cancelled_direct as DbRow[]) || []) {
        const vid = String(r.id || '');
        if (!vid || seenCancelledIds.has(vid)) continue;
        seenCancelledIds.add(vid);
        const m = mapBookingRow(r);
        m.dispatchOutcome =
          String(r.cancelled_by || '').toLowerCase() === 'patient'
            ? 'patient_cancelled'
            : 'cancelled';
        mappedList.push(m);
      }
      for (const r of (resMap.cancelled_dispatch as DbRow[]) || []) {
        const vid = String(r.id || '');
        if (!vid || seenCancelledIds.has(vid)) continue;
        seenCancelledIds.add(vid);
        const m = mapBookingRow(r);
        m.status = 'cancelled';
        m.providerId = providerId;
        const outcome = String(r.vda_outcome || 'declined').toLowerCase();
        m.dispatchOutcome = outcome;
        if (r.vda_responded_at) {
          m.cancelledAt = safeIsoUtc(r.vda_responded_at);
        }
        m.cancelReason =
          outcome === 'declined'
            ? 'Declined by provider'
            : 'Missed 20-second dispatch window (timed out)';
        m.cancelledBy = outcome === 'declined' ? 'provider' : 'system_timeout';
        mappedList.push(m);
      }
    }

    return withConnection(async (conn) => {
      const enrichedVisits = await batchRedactAndEnrichBookings(conn, mappedList, {
        dispatchAttemptsProviderId: providerId,
        includeDispatchAttempts: normFilter === 'cancelled' || normFilter === 'all',
        redactPatientPiiForProvider: true,
      });
      return {
        success: true,
        visits: enrichedVisits,
        counts,
        totalEarningsMonth: totalEarnings,
      };
    });
  }

  const whereParts: string[] = [];
  const params: unknown[] = [];
  if (normFilter === 'active') {
    whereParts.push(`status IN (${ACTIVE_VISIT_SQL_LIST})`);
  } else if (normFilter === 'completed') {
    whereParts.push("status = 'completed'");
  } else if (normFilter === 'cancelled') {
    whereParts.push("status = 'cancelled'");
  }
  if (searchLike) {
    whereParts.push(
      '(id LIKE ? OR patient_name LIKE ? OR service_name LIKE ? OR patient_phone LIKE ? OR delivery_address LIKE ?)'
    );
    params.push(searchLike, searchLike, searchLike, searchLike, searchLike);
  }
  const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

  return withConnection(async (conn) => {
    const cntRow =
      (await queryOne(
        conn,
        `SELECT
           SUM(CASE WHEN status NOT IN ('completed', 'cancelled') THEN 1 ELSE 0 END) AS active_cnt,
           SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_cnt,
           SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_cnt,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total_amount ELSE 0 END), 0) AS total_earnings
         FROM bookings;`
      )) || {};
    const rows = await queryAll(
      conn,
      `SELECT * FROM bookings ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?;`,
      [...params, safeLimit, safeOffset]
    );
    const visits = await batchRedactAndEnrichBookings(
      conn,
      rows.map((r) => mapBookingRow(r))
    );
    return {
      success: true,
      visits,
      counts: {
        active: Number(cntRow.active_cnt || 0),
        completed: Number(cntRow.completed_cnt || 0),
        cancelled: Number(cntRow.cancelled_cnt || 0),
      },
      totalEarningsMonth: num(cntRow.total_earnings),
    };
  });
}

export async function getVisitDetails(
  visitId: string,
  providerId: string | null = null
): Promise<Record<string, any> | null> {
  await processExpiredDispatches(3000);
  return withConnection(async (conn) => {
    const row = providerId ? await queryOne(conn,
      `SELECT * FROM bookings WHERE id=? AND (provider_id=? OR EXISTS
        (SELECT 1 FROM visit_dispatch_attempts WHERE visit_id=bookings.id AND provider_id=? AND outcome='pending' AND expires_at>NOW()))`,
      [visitId,providerId,providerId]) : await queryOne(conn,'SELECT * FROM bookings WHERE id=?',[visitId]);
    if (!row) return null;
    const mapped = mapBookingRow(row);
    const enrichedList = await batchRedactAndEnrichBookings(conn, [mapped], {
      dispatchAttemptsProviderId: providerId,
      redactPatientPiiForProvider: Boolean(providerId),
      includeDispatchAttempts: true,
    });
    if (!enrichedList.length) return null;
    const enriched = enrichedList[0];
    if (providerId && mapped.providerId !== providerId) {
      const attempts = enriched.dispatchAttempts || [];
      const vda = attempts[0] || null;
      if (vda && (vda.outcome === 'declined' || vda.outcome === 'timed_out')) {
        enriched.status = 'cancelled';
        enriched.dispatchOutcome = vda.outcome;
        if (vda.respondedAt) enriched.cancelledAt = vda.respondedAt;
        enriched.cancelReason =
          vda.outcome === 'declined'
            ? 'Declined by provider'
            : 'Missed 20-second dispatch window (timed out)';
      }
    }
    return enriched;
  });
}

export async function createBooking(
  payload: Record<string, any>,
  packagePayment?:{redemptionId:string}
): Promise<Record<string, any>> {
  const bookingId = 'CX-'+crypto.randomUUID();
  const method = packagePayment?'package':String(payload.paymentMethod ?? payload.payment_method ?? 'cash');
  if (!['cash','insurance','upi','card','wallet','net_banking',...(packagePayment?['package']:[])].includes(method))
    throw new BookingDispatchError(400,'Unsupported payment method');
  const rawMode = String(payload.assignmentMode || payload.assignment_mode || 'AUTO')
    .trim()
    .toUpperCase();
  const assignmentMode = rawMode === 'MANUAL' ? 'MANUAL' : 'AUTO';
  const scheduledAt=payload.scheduledAt==null?null:new Date(payload.scheduledAt);
  if(scheduledAt&&!Number.isFinite(scheduledAt.getTime()))
    throw new BookingDispatchError(400,'Choose a future appointment time');
  const startOtp = String(
    crypto.randomInt(1000, 10000)
  );

  let bookingItemsJson: string | null = null;
  if (Array.isArray(payload.bookingItems) || (payload.bookingItems && typeof payload.bookingItems === 'object')) {
    bookingItemsJson = JSON.stringify(payload.bookingItems);
  } else if (payload.booking_items) {
    bookingItemsJson = typeof payload.booking_items === 'string' ? payload.booking_items : JSON.stringify(payload.booking_items);
  } else if (payload.serviceId || payload.service_id) {
    const sid = String(payload.serviceId || payload.service_id);
    bookingItemsJson = JSON.stringify([
      {
        id: 'item-1',
        serviceId: sid,
        title: payload.serviceName || payload.service_name || 'Healthcare Visit',
        quantity: 1,
        status: 'pending',
      },
    ]);
  }

  const intent=String(payload.requestKey || payload.id || '');
  if (!intent || intent.length>128) throw new BookingDispatchError(400,'A booking request key is required');
  const rawPref =
    assignmentMode === 'MANUAL'
      ? payload.selectedProviderId ||
        payload.selected_provider_id ||
        payload.providerId ||
        payload.provider_id
      : null;
  const preferredProv = rawPref ? String(rawPref).trim() || null : null;

  const prior=await withTransaction(async (conn) => {
    let validPatientId: string | null = null;
    const reqPatientId = payload.patientId || payload.patient_id;
    const reqFamilyMemberId = payload.familyMemberId || payload.family_member_id;
    const reqPhone = payload.patientPhone || payload.patient_phone || '';

    const owner = await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? FOR UPDATE', [reqPatientId]);
    if (!owner) throw new BookingDispatchError(400, 'A registered patient account is required');
    const key=crypto.createHash('sha256').update(JSON.stringify([owner.uid,intent])).digest();
    const legacyFingerprint=crypto.createHash('sha256').update(JSON.stringify([bookingItemsJson,
      reqFamilyMemberId,payload.addressId,payload.patientAddress,payload.patientLat,payload.patientLng,
      payload.timeSlot,assignmentMode,preferredProv,method,payload.gatewayOrderId,
      prescriptionIds(payload,false),payload.medicalNotes])).digest();
    const fingerprint=crypto.createHash('sha256').update(canonicalJson([JSON.parse(bookingItemsJson||'[]'),
      reqFamilyMemberId,payload.addressId,payload.patientAddress,payload.patientLat,payload.patientLng,
      payload.timeSlot,assignmentMode,preferredProv,method,payload.gatewayOrderId,
      prescriptionIds(payload,false),payload.medicalNotes,payload.scheduledAt])).digest();
    const duplicate=await queryOne(conn,'SELECT request_hash,booking_id,fingerprint_version FROM booking_intents WHERE actor_key=? FOR UPDATE',[key]);
    if(duplicate){
      if(!(Number(duplicate.fingerprint_version)===1?legacyFingerprint:fingerprint).equals(duplicate.request_hash)) throw new BookingDispatchError(409,'Request key reused for different booking');
      return String(duplicate.booking_id);
    }
    if(scheduledAt&&scheduledAt.getTime()<=Date.now())throw new BookingDispatchError(400,'Choose a future appointment time');
    if(['cash','insurance'].includes(method)){
      const owed=await queryOne(conn,`SELECT receipt FROM checkout_intents WHERE user_id=? AND is_mock=?
        AND booking_id IS NULL AND package_id IS NULL AND payment_id IS NOT NULL AND refunded_paise<amount_paise LIMIT 1 FOR UPDATE`,[owner.uid,mockMode()?1:0]);
      const reserved=await queryOne(conn,`SELECT receipt FROM ${reservationTable()} WHERE user_id=? FOR UPDATE`,[owner.uid]);
      if(owed||reserved)throw new BookingDispatchError(409,'Resolve your existing checkout before changing payment method');
    }
    const active = await queryOne(conn, `SELECT id FROM bookings WHERE patient_id IN
      (SELECT id FROM patients WHERE user_id = ?) AND status IN (${ACTIVE_VISIT_SQL_LIST}) LIMIT 1 FOR UPDATE`, [owner.uid]);
    if (active) throw new BookingDispatchError(409, 'An active visit already exists', {activeBookingId: active.id});
    if (reqFamilyMemberId) {
      const famRow = reqPatientId
        ? await queryOne(
            conn,
            'SELECT id FROM patients WHERE id = ? AND user_id = ? LIMIT 1;',
            [reqFamilyMemberId, reqPatientId]
          )
        : await queryOne(conn, 'SELECT id FROM patients WHERE id = ? LIMIT 1;', [
            reqFamilyMemberId,
          ]);
      if (!famRow) throw new BookingDispatchError(404, 'Family member not found');
      if (famRow?.id) {
        validPatientId = String(famRow.id);
      }
    }

    if (!validPatientId && reqPatientId) {
      const pRow = await queryOne(
        conn,
        `SELECT id FROM patients
         WHERE user_id = ?
         ORDER BY 
                  is_primary_profile DESC,
                  CASE WHEN relationship_to_user = 'self' THEN 0 ELSE 1 END ASC,
                  created_at ASC
         LIMIT 1;`,
        [reqPatientId]
      );
      if (pRow) {
        validPatientId = String(pRow.id);
      } else {
        const uRow = await queryOne(conn, 'SELECT uid, name, phone FROM users WHERE uid = ? LIMIT 1;', [
          reqPatientId,
        ]);
        if (uRow) {
          const newPatId = `pat-${uRow.uid}`;
          await executeStmt(
            conn,
            `INSERT INTO patients (id, user_id, relationship_to_user, patient_full_name, emergency_contact_phone, is_primary_profile)
             VALUES (?, ?, 'self', ?, NULL, 1)
             ;`,
            [
              newPatId,
              uRow.uid,
              payload.patientName || payload.patient_name || uRow.name || 'Patient',
            ]
          );
          validPatientId = newPatId;
        }
      }
    }

    if (!validPatientId) throw new BookingDispatchError(400,'Patient profile unavailable');
    const reqAddressId = payload.addressId || payload.address_id;
    let reqLatRaw = payload.patientLat ?? payload.patient_lat ?? payload.latitude;
    let reqLngRaw = payload.patientLng ?? payload.patient_lng ?? payload.longitude;
    const reqLat =
      reqLatRaw !== null && reqLatRaw !== undefined && reqLatRaw !== '' && Number.isFinite(Number(reqLatRaw))
        ? Number(reqLatRaw)
        : null;
    const reqLng =
      reqLngRaw !== null && reqLngRaw !== undefined && reqLngRaw !== '' && Number.isFinite(Number(reqLngRaw))
        ? Number(reqLngRaw)
        : null;

    if((reqLat===null)!==(reqLng===null)||(reqLat!==null&&Math.abs(reqLat)>90)||(reqLng!==null&&Math.abs(reqLng)>180))
      throw new BookingDispatchError(400,'Invalid delivery coordinates');
    const deliveryAddrText =
      payload.patientAddress || payload.patient_address || payload.delivery_address || '';
    let validAddressId: string | null = null;

    if (reqAddressId) {
      const addrRow = await queryOne(
        conn,
        'SELECT id, latitude, longitude FROM user_addresses WHERE id = ? AND user_id = ? LIMIT 1;',
        [reqAddressId, reqPatientId]
      );
      if (addrRow) {
        validAddressId = String(addrRow.id);
        if (
          reqLat !== null &&
          reqLng !== null &&
          (addrRow.latitude === null || addrRow.longitude === null)
        ) {
          await executeStmt(
            conn,
            'UPDATE user_addresses SET latitude = ?, longitude = ? WHERE id = ?;',
            [reqLat, reqLng, validAddressId]
          );
        }
      }
    }

    let resolvedUserId: string | null = null;
    if (validPatientId) {
      const patU = await queryOne(conn, 'SELECT user_id FROM patients WHERE id = ? LIMIT 1;', [
        validPatientId,
      ]);
      resolvedUserId = patU?.user_id ? String(patU.user_id) : null;
    }
    if (!resolvedUserId && reqPatientId) {
      const uChk = await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? LIMIT 1;', [
        reqPatientId,
      ]);
      if (uChk) resolvedUserId = String(uChk.uid);
    }

    if (!validAddressId && resolvedUserId) {
      const defAddr = await queryOne(
        conn,
        'SELECT id, latitude, longitude FROM user_addresses WHERE user_id = ? ORDER BY is_primary DESC, is_default DESC, created_at DESC LIMIT 1;',
        [resolvedUserId]
      );
      if (defAddr) {
        validAddressId = String(defAddr.id);
        if (
          reqLat !== null &&
          reqLng !== null &&
          (defAddr.latitude === null || defAddr.longitude === null)
        ) {
          await executeStmt(
            conn,
            'UPDATE user_addresses SET latitude = ?, longitude = ? WHERE id = ?;',
            [reqLat, reqLng, validAddressId]
          );
        }
      } else if (deliveryAddrText || (reqLat !== null && reqLng !== null)) {
        const newAddrId = `addr-${base36Now()}`;
        await executeStmt(
          conn,
          `INSERT INTO user_addresses (id, user_id, label, full_address, landmark, latitude, longitude, is_default, is_primary, created_at)
           VALUES (?, ?, 'HOME', ?, ?, ?, ?, 1, 1, NOW());`,
          [newAddrId, resolvedUserId, deliveryAddrText, payload.landmark || '', reqLat, reqLng]
        );
        validAddressId = newAddrId;
      }
    }

    let items;
    try { items = JSON.parse(bookingItemsJson || '[]'); }
    catch { throw new BookingDispatchError(400,'Invalid booking items'); }
    let bill = await quote(conn,items);
    let platformFee=30;
    if(packagePayment){const funding=await packageBill(conn,owner.uid,packagePayment.redemptionId,bill);bill=funding.bill;platformFee=funding.fee;}
    if (bill.lines.some(line=>line.pack==='pack3'))
      throw new BookingDispatchError(409,'Multi-visit packages require support review.');
    const baseTotalNum = bill.total;
    if (Number(payload.totalAmount ?? payload.total_amount ?? bill.total) !== bill.total)
      throw new BookingDispatchError(409,'Price changed. Refresh the cart.');
    bookingItemsJson = JSON.stringify(bill.lines);
    const savedFamilyMemberId = reqFamilyMemberId ? validPatientId : null;

    await executeStmt(
      conn,
      `INSERT INTO bookings
         (id, patient_id, family_member_id, address_id, patient_name, patient_phone, delivery_address,
          scheduled_date, time_slot, status,
          subtotal, platform_fee, total_amount, addon_total_amount, final_total_amount, provider_id, provider_name, service_name,
          payment_method, payment_status, assignment_mode, start_service_otp,
          booking_items, medical_notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE(), ?, 'requested', ?, ?, ?, 0.00, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, NOW())
       ;`,
      [
        bookingId,
        validPatientId,
        savedFamilyMemberId,
        validAddressId,
        payload.patientName || payload.patient_name || 'Patient',
        reqPhone,
        deliveryAddrText,
        payload.timeSlot || payload.time_slot || 'Immediate (15-30 Mins)',
        bill.subtotal,
        platformFee,
        baseTotalNum,
        baseTotalNum,
        bill.lines[0].title,
        method,
        'pending',
        assignmentMode,
        startOtp,
        bookingItemsJson,
        payload.medicalNotes || payload.medical_notes || '',
      ]
    );

    const coordinates=validAddressId ? await queryOne(conn,'SELECT latitude,longitude FROM user_addresses WHERE id=?',[validAddressId]):null;
    await executeStmt(conn,'UPDATE bookings SET location_frozen=1,delivery_latitude=?,delivery_longitude=? WHERE id=?',
      [reqLat??coordinates?.latitude??null,reqLng??coordinates?.longitude??null,bookingId]);
    const packDiscount=bill.lines.reduce((sum,line)=>sum+line.quantity*line.unitPrice-line.price,0);
    if(packDiscount) await executeStmt(conn,'UPDATE bookings SET discount=? WHERE id=?',[packDiscount,bookingId]);
    for (const line of bill.lines) {
      await executeStmt(conn, 'INSERT INTO booking_items (booking_id,service_id,quantity,unit_price) VALUES (?,?,?,?)',
        [bookingId,line.serviceId,line.quantity,line.unitPrice]);
    }
    if(packagePayment)await fundPackage(conn,owner.uid,bookingId,packagePayment.redemptionId,bill.total);
    else if (method !== 'cash' && method !== 'insurance') {
      await bindPayment(conn,owner.uid,bookingId,String(payload.gatewayOrderId || ''),bill,method,payload);
    }
    const rxIds = prescriptionIds(payload, bill.requiresPrescription);
    if (rxIds.length) {
      const rxPh = rxIds.map(() => '?').join(', ');
      const linked = await executeStmt(conn,
        `UPDATE prescriptions SET booking_id = ? WHERE id IN (${rxPh}) AND booking_id IS NULL
         AND patient_id = ? AND NULLIF(TRIM(file_url),'') IS NOT NULL`,
        [bookingId, ...rxIds, validPatientId]);
      if (linked !== rxIds.length) throw new BookingDispatchError(409, 'Prescription unavailable');
    }
    // A changed cart line belongs to a later edit. Never clear the whole account cart.
    for(const line of bill.lines) {
      const revision=Array.isArray(payload.cartVersions)?payload.cartVersions.find((item:any)=>item.serviceId===line.serviceId)?.revision:null;
      if(Number.isSafeInteger(revision))await executeStmt(conn,'DELETE FROM cart_items WHERE user_id=? AND service_id=? AND quantity=? AND revision=?',
        [owner.uid,line.serviceId,line.quantity,revision]);
    }
    await executeStmt(conn,'INSERT INTO booking_intents(actor_key,request_hash,booking_id,fingerprint_version) VALUES (?,?,?,2)',[key,fingerprint,bookingId]);
    if (assignmentMode === 'MANUAL' && !preferredProv)
      throw new BookingDispatchError(400, 'Select a provider');
    if(scheduledAt){
      await executeStmt(conn,"UPDATE bookings SET status='scheduled',scheduled_start=?,scheduled_date=DATE(?),requested_provider_id=? WHERE id=?",
        [scheduledAt,scheduledAt,preferredProv,bookingId]);
      return {success:true,bookingId,bookingStatus:'scheduled'};
    }
    const result = await dispatchNextProviderForVisitInDb(bookingId, {conn, preferredProviderId: preferredProv});
    if (!result.success) throw new BookingDispatchError(Number(result.httpStatus || 409),
      String(result.error || 'Dispatch unavailable'));
    return result;
  });
  if(typeof prior === 'string') {
    const existing=await getVisibleBooking(prior,{uid:payload.patientId,role:'patient'});
    if(!existing) throw new BookingDispatchError(409,'Previous booking unavailable');
    return existing;
  }

  const dispatchRes = prior;
  emitDispatchResultEvent(dispatchRes);
  let createdBooking: Record<string, any> | null = dispatchRes?.booking || null;
  if (!createdBooking) {
    createdBooking = await withConnection(async (conn) => {
      const row = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [bookingId]);
      return row ? redactAndEnrichBooking(conn, mapBookingRow(row)) : null;
    });
  }

  if (createdBooking) {
    emitRealtimeEvent('booking_created', {
      bookingId: createdBooking.id || bookingId,
      patientId: createdBooking.patientId,
      providerId: createdBooking.providerId,
      assignmentMode: createdBooking.assignmentMode,
      booking: createdBooking,
    });
    return createdBooking;
  }

  throw new Error(`Booking ${bookingId} could not be persisted or retrieved from MySQL.`);
}

export async function checkExistingActiveBooking(
  patientId: string | null | undefined,
  patientPhone: string | null | undefined
): Promise<Record<string, any> | null> {
  if (!patientId && !patientPhone) return null;
  return withConnection(async (conn) => {
    let row: DbRow | null = null;
    if (patientId && patientPhone) {
      row = await queryOne(
        conn,
        `SELECT * FROM bookings
         WHERE LOWER(status) NOT IN ('completed', 'cancelled')
           AND (
             patient_id = ?
             OR patient_id IN (SELECT id FROM patients WHERE user_id = ?)
             OR patient_phone = ?
           )
         ORDER BY created_at DESC
         LIMIT 1;`,
        [patientId, patientId, patientPhone]
      );
    } else if (patientId) {
      row = await queryOne(
        conn,
        `SELECT * FROM bookings
         WHERE LOWER(status) NOT IN ('completed', 'cancelled')
           AND (
             patient_id = ?
             OR patient_id IN (SELECT id FROM patients WHERE user_id = ?)
           )
         ORDER BY created_at DESC
         LIMIT 1;`,
        [patientId, patientId]
      );
    } else {
      row = await queryOne(
        conn,
        `SELECT * FROM bookings
         WHERE LOWER(status) NOT IN ('completed', 'cancelled')
           AND patient_phone = ?
         ORDER BY created_at DESC
         LIMIT 1;`,
        [patientPhone]
      );
    }
    if (!row) return null;
    return redactAndEnrichBooking(conn, mapBookingRow(row));
  });
}

function parseIntPrefix(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const m = String(val).match(/(\d+)/);
  return m ? Number.parseInt(m[1], 10) : null;
}

function parseTempCelsius(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  if (!s.toLowerCase().includes('c') && n > 45.0) {
    return Math.round(((n - 32.0) * 5.0) / 9.0 * 10) / 10;
  }
  return Math.round(n * 10) / 10;
}

export async function promoteQueuedFollowupInConn(
  conn: DbConnection,
  providerId: string | null | undefined,
  finishedBookingId: string
): Promise<{ bookingId: string; patientId: string | null; providerId: string } | null> {
  if (!providerId) return null;
  const provId = String(providerId);
  const remainingPrimary = await queryOne(
    conn,
    `SELECT id FROM bookings
     WHERE provider_id = ? AND id <> ?
       AND COALESCE(is_queued_followup, 0) = 0
       AND LOWER(status) IN (${ACTIVE_VISIT_SQL_LIST})
     LIMIT 1;`,
    [provId, finishedBookingId]
  );
  if (remainingPrimary) {
    return null;
  }

  const queuedRow = await queryOne(
    conn,
    `SELECT id, patient_id, service_name FROM bookings
     WHERE provider_id = ? AND id <> ?
       AND (COALESCE(is_queued_followup, 0) = 1 OR preceding_booking_id = ?)
       AND LOWER(status) IN ('accepted', 'assigned', 'confirmed')
     ORDER BY COALESCE(estimated_queue_start_at, created_at) ASC
     LIMIT 1;`,
    [provId, finishedBookingId, finishedBookingId]
  );

  if (queuedRow?.id) {
    const qId = String(queuedRow.id);
    await executeStmt(conn, 'UPDATE bookings SET is_queued_followup = 0 WHERE id = ?;', [qId]);
    await executeStmt(conn, 'UPDATE providers SET is_available = 0 WHERE id = ?;', [provId]);
    await executeStmt(
      conn,
      `UPDATE provider_live_locations SET active_booking_id = ?, duty_status = 'dispatched' WHERE provider_id = ?;`,
      [qId, provId]
    );
    const provUid = await resolveNotificationUid(conn, provId, 'provider');
    await insertCompletionNotification(
      conn,
      provUid,
      'Next Visit Ready',
      `Your queued follow-up visit #${qId} (${queuedRow.service_name || 'Healthcare Visit'}) is now your active visit.`,
      'queued_visit_promoted'
    );
    return {
      bookingId: qId,
      patientId: queuedRow.patient_id ? String(queuedRow.patient_id) : null,
      providerId: provId,
    };
  }

  await executeStmt(conn, 'UPDATE providers SET is_available = 1 WHERE id = ?;', [provId]);
  await executeStmt(
    conn,
    `UPDATE provider_live_locations SET active_booking_id = NULL, duty_status = CASE WHEN duty_status = 'offline' THEN 'offline' ELSE 'online_idle' END WHERE provider_id = ?;`,
    [provId]
  );
  return null;
}

async function lockVisit(conn: import('../db.ts').DbConnection, id:string, actor:string|null|undefined, next:string, clinical=false) {
  const row = await queryOne(conn, 'SELECT patient_id, provider_id, status,checkin_otp_verified_at,is_completed_by_patient FROM bookings WHERE id=? FOR UPDATE', [id]);
  if (!actor || row?.provider_id !== actor) throw new BookingDispatchError(403, 'Visit unavailable');
  if(clinical){const error=clinicalWriteError(row);if(error)throw new BookingDispatchError(403,error);}
  if (!canProgress(row.status, next)) throw new BookingDispatchError(409, 'Invalid visit transition');
  return row;
}

export async function updateBookingStatus(
  bookingId: string,
  status: string,
  notesOrVitals: unknown = null,
  _extra: unknown = null,
  actor?: string | null
): Promise<Record<string, any>> {
  const vitalsDict =
    notesOrVitals && typeof notesOrVitals === 'object' && !Array.isArray(notesOrVitals)
      ? (notesOrVitals as Record<string, any>)
      : null;
  let notesStr = typeof notesOrVitals === 'string' ? notesOrVitals : null;
  if (vitalsDict?.nurseNotes) {
    notesStr = String(vitalsDict.nurseNotes);
  }
  await withTransaction(async (conn) => {
    const bookingRow = await lockVisit(conn, bookingId, actor, status,notesOrVitals!==null&&notesOrVitals!==undefined);
    if (notesOrVitals!==null&&notesOrVitals!==undefined && stage(bookingRow.status) !== 'in_progress')
      throw new BookingDispatchError(409, 'Vitals require an active visit');
    status = stage(status) === stage(bookingRow.status) ? bookingRow.status : stage(status);
    await executeStmt(
      conn,
      `UPDATE bookings
       SET status = ?,
           medical_notes = COALESCE(?, medical_notes)
       WHERE id = ?;`,
      [status, notesStr, bookingId]
    );

    if (vitalsDict && bookingRow) {
      const normalized=normalizeVitals(vitalsDict);
      const patientId = bookingRow.patient_id;
      if(!patientId)throw new BookingDispatchError(400,'Visit patient profile is missing');
      await saveVisitVitals(conn,patientId,bookingId,normalized);
    }

  });

  const updated = await getSingleBooking(bookingId);
  if(!updated)throw new BookingDispatchError(404,'Visit is no longer available');
  const sLower = String(updated.status || status || '').toLowerCase();
  if (vitalsDict) {
    emitRealtimeEvent('vitals_updated', {
      bookingId,
      patientId: updated.patientId,
      providerId: updated.providerId,
      vitalsRecorded: updated.vitalsRecorded,
      booking: updated,
    });
  }
  const statusEventType = ['enroute', 'en_route', 'on_the_way'].includes(sLower)
    ? 'provider_enroute'
    : ['arrived', 'arriving'].includes(sLower)
    ? 'provider_arrived'
    : ['in_progress', 'service_started'].includes(sLower)
    ? 'service_started'
    : sLower === 'completed'
    ? 'booking_completed'
    : sLower === 'cancelled'
    ? 'booking_cancelled'
    : 'booking_status_updated';

  emitRealtimeEvent(statusEventType, {
    bookingId,
    patientId: updated.patientId,
    providerId: updated.providerId,
    bookingStatus: updated.status,
    booking: updated,
  });
  return updated;
}

export async function cancelBookingInDb(
  bookingId: string,
  patientId: string,
  reason: string | null = null
): Promise<Record<string, any>> {
  let priorProviderId: string | null = null;
  let priorPatientId: string | null = null;

  const res = await withTransaction(async (conn) => {
    const row = await queryOne(conn, `SELECT * FROM bookings WHERE id=? AND patient_id IN
      (SELECT id FROM patients WHERE user_id=?) FOR UPDATE`, [
      bookingId, patientId,
    ]);
    if (!row) {
      return { success: false, httpStatus: 404, error: `Booking #${bookingId} not found.` };
    }
    priorProviderId = row.provider_id ? String(row.provider_id) : null;
    priorPatientId = row.patient_id ? String(row.patient_id) : null;

    const currentStatus = String(row.status || '').toLowerCase();

    if (
      ['in_progress', 'service_started', 'awaiting_completion_confirmation'].includes(currentStatus)
    ) {
      return {
        success: false,
        httpStatus: 409,
        currentStatus: row.status,
        error: 'Visit has already started after OTP verification and cannot be cancelled.',
        booking: mapBookingRow(row),
      };
    }

    if (currentStatus === 'completed') {
      return {
        success: false,
        httpStatus: 409,
        currentStatus: row.status,
        error: 'This visit has already been completed and cannot be cancelled.',
        booking: mapBookingRow(row),
      };
    }

    if (currentStatus === 'cancelled') {
      return {
        success: false,
        httpStatus: 409,
        currentStatus: row.status,
        error: 'This visit is already cancelled.',
        booking: mapBookingRow(row),
      };
    }

    const wasPreAcceptance = [
      'requested',
      'searching',
      'assigning',
      'awaiting_provider_approval',
      'reassigning',
      'provider_cancelled',
      'pending',
      'no_provider_available',
    ].includes(currentStatus);

    if (wasPreAcceptance) {
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'cancelled',
             provider_id = NULL,
             provider_name = NULL,
             cancelled_by = 'patient',
             cancelled_at = NOW(),
             request_expires_at = NULL,
             cancel_reason = COALESCE(?, cancel_reason),
             payment_status = CASE WHEN payment_status = 'paid' THEN 'refund_pending' ELSE payment_status END
         WHERE id = ?;`,
        [reason || 'Cancelled by patient', bookingId]
      );
    } else {
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = 'cancelled',
             cancelled_by = 'patient',
             cancelled_at = NOW(),
             request_expires_at = NULL,
             cancel_reason = COALESCE(?, cancel_reason),
             payment_status = CASE WHEN payment_status = 'paid' THEN 'refund_pending' ELSE payment_status END
         WHERE id = ?;`,
        [reason || 'Cancelled by patient', bookingId]
      );
    }

    await returnPackageCredit(conn,bookingId);
    await executeStmt(conn,"UPDATE booking_addon_requests SET status='EXPIRED',responded_at=NOW() WHERE booking_id=? AND status='PENDING_PATIENT'",[bookingId]);
    await executeStmt(
      conn,
      `UPDATE booking_requests SET status = 'EXPIRED', expires_at = NOW(), responded_at = COALESCE(responded_at, NOW()) WHERE booking_id = ? AND status IN ('PENDING', 'ACCEPTED');`,
      [bookingId]
    );
    await executeStmt(
      conn,
      `UPDATE visit_dispatch_attempts SET outcome = 'timed_out', expires_at = NOW(), responded_at = COALESCE(responded_at, NOW()) WHERE visit_id = ? AND outcome = 'pending';`,
      [bookingId]
    );

    await executeStmt(conn, `INSERT INTO booking_status_history
      (booking_id,from_status,to_status,changed_by_user_id,changed_by_role,reason_notes)
      VALUES (?,?,'cancelled',?,'patient',?)`, [bookingId, row.status, patientId, reason]);
    let promotedInfo: { bookingId: string; patientId: string | null; providerId: string } | null = null;
    if (row.provider_id) {
      promotedInfo = await promoteQueuedFollowupInConn(conn, row.provider_id, bookingId);
    }

    const updatedRow = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [
      bookingId,
    ]);
    const updatedBooking = updatedRow
      ? await redactAndEnrichBooking(conn, mapBookingRow(updatedRow))
      : { id: bookingId, status: 'cancelled' };

    return {
      success: true,
      httpStatus: 200,
      status: 'cancelled',
      booking: updatedBooking,
      promotedInfo,
    };
  });

  if (res.success && res.booking) {
    emitRealtimeEvent('booking_cancelled', {
      bookingId,
      patientId: res.booking.patientId || priorPatientId,
      providerId: priorProviderId || res.booking.providerId,
      status: 'CANCELLED',
      booking: res.booking,
    });
    if (res.promotedInfo) {
      const promoBk = await getSingleBooking(res.promotedInfo.bookingId);
      emitRealtimeEvent('queued_visit_promoted', {
        ...res.promotedInfo,
        booking: promoBk,
      });
      emitRealtimeEvent('booking_status_updated', {
        bookingId: res.promotedInfo.bookingId,
        patientId: res.promotedInfo.patientId,
        providerId: res.promotedInfo.providerId,
        bookingStatus: promoBk?.status || 'accepted',
        booking: promoBk,
      });
    }
  }
  return res;
}

export async function providerCancelBooking(bookingId: string, actor: AuthUser, reason: string | null) {
  if (actor.role !== 'provider' || !actor.providerId) throw new BookingDispatchError(403, 'Provider required');
  const provider = actor.providerId;
  const {dispatch, promoted, patientId} = await withTransaction(async conn => {
    const scope = bookingScope(actor);
    const row = await queryOne(conn,
      `SELECT status,patient_id FROM bookings WHERE id=? AND ${scope.sql} FOR UPDATE`, [bookingId,...scope.args]);
    if (!row) throw new BookingDispatchError(404, 'Assigned visit unavailable');
    if (!['accepted','enroute','arrived'].includes(stage(row.status)))
      throw new BookingDispatchError(409, 'Only assigned visits before check-in can be released');
    await executeStmt(conn, `INSERT INTO visit_dispatch_attempts
      (id,visit_id,provider_id,attempt_number,pass_number,outcome,requested_at,expires_at,responded_at)
      VALUES (?,?,?,1,1,'declined',NOW(),NOW(),NOW())`, ['vda-'+crypto.randomUUID(),bookingId,provider]);
    await executeStmt(conn, `UPDATE booking_requests SET status='EXPIRED',responded_at=NOW()
      WHERE booking_id=? AND status IN ('PENDING','ACCEPTED')`,[bookingId]);
    await executeStmt(conn, `UPDATE visit_dispatch_attempts SET outcome='timed_out',responded_at=NOW()
      WHERE visit_id=? AND outcome='pending'`, [bookingId]);
    await executeStmt(conn, `UPDATE bookings SET status='requested',provider_id=NULL,provider_name=NULL,
      request_expires_at=NULL,preceding_booking_id=NULL,is_queued_followup=0,estimated_queue_start_at=NULL,
      start_service_otp=?,complete_service_otp=NULL WHERE id=?`,[String(crypto.randomInt(1000,10000)),bookingId]);
    await executeStmt(conn, `INSERT INTO booking_status_history
      (booking_id,from_status,to_status,changed_by_user_id,changed_by_role,reason_notes)
      VALUES (?,?,'requested',?,'provider',?)`, [bookingId,row.status,actor.uid,reason]);
    const promoted = await promoteQueuedFollowupInConn(conn, provider, bookingId);
    const dispatch = await dispatchNextProviderForVisitInDb(bookingId,{conn});
    if (!dispatch.success) throw new BookingDispatchError(409,'Could not reassign visit');
    return {dispatch,promoted,patientId:row.patient_id};
  });
  emitDispatchResultEvent(dispatch,true);
  if (promoted) emitRealtimeEvent('queued_visit_promoted',promoted);
  emitRealtimeEvent('booking_status_updated',{bookingId, patientId, bookingStatus:dispatch.bookingStatus});
  // A former assignee should not receive the replacement's details.
  return {id:bookingId,status:dispatch.bookingStatus,providerId:null};
}

export async function setBookingEnroute(
  bookingId: string,
  etaMinutes:number|null = null, actor?: string | null
): Promise<Record<string, any>> {
  await withTransaction(async (conn) => {
    await lockVisit(conn, bookingId, actor, 'enroute');
    await executeStmt(
      conn,
      "UPDATE bookings SET status = 'enroute', current_eta_minutes = COALESCE(?,current_eta_minutes) WHERE id = ?;",
      [etaMinutes, bookingId]
    );
    const row = await queryOne(conn, 'SELECT provider_id FROM bookings WHERE id = ? FOR UPDATE;', [
      bookingId,
    ]);
    if (row?.provider_id) {
      await executeStmt(
        conn,
        `UPDATE provider_live_locations SET duty_status = 'dispatched', active_booking_id = ? WHERE provider_id = ?;`,
        [bookingId, row.provider_id]
      );
    }
  });
  const updated = await getSingleBooking(bookingId);
  if(!updated)throw new BookingDispatchError(404,'Visit is no longer available');
  emitRealtimeEvent('provider_enroute', {
    bookingId,
    patientId: updated.patientId,
    providerId: updated.providerId,
    etaMinutes,
    booking: updated,
  });
  return updated;
}

export async function setBookingArrived(bookingId: string, actor?: string | null): Promise<Record<string, any>> {
  const fallbackOtp = String(randomInt(1000, 9999));
  await withTransaction(async (conn) => {
    await lockVisit(conn, bookingId, actor, 'arrived');
    await executeStmt(
      conn,
      "UPDATE bookings SET status = 'arrived', current_eta_minutes = 0, start_service_otp = COALESCE(NULLIF(start_service_otp, ''), ?) WHERE id = ?;",
      [fallbackOtp, bookingId]
    );
  });
  const updated = await getSingleBooking(bookingId);
  if(!updated)throw new BookingDispatchError(404,'Visit is no longer available');
  emitRealtimeEvent('provider_arrived', {
    bookingId,
    patientId: updated.patientId,
    providerId: updated.providerId,
    booking: updated,
  });
  return updated;
}

export async function verifyOtpAndStartService(
  bookingId: string,
  otp: string, actor?: string | null
): Promise<Record<string, any>> {
  const check = await withTransaction(async (conn) => {
    const row = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? FOR UPDATE;', [bookingId]);
    if (!row) return { success: false, error: 'Booking not found' };
    if(actor&&row.provider_id===actor&&stage(row.status)==='in_progress'&&row.checkin_otp_verified_at&&validVisitCode(row.start_service_otp,otp))return {success:true};
    if (!actor || row.provider_id !== actor || !(['enroute','arrived'].includes(stage(row.status))||(stage(row.status)==='in_progress'&&!row.checkin_otp_verified_at)))
      return { success:false, error:'Start En Route before verifying the patient Check-in OTP' };
    const expectedOtp = row.start_service_otp;
    if (!validVisitCode(expectedOtp, otp)) {
      return {
        success: false,
        error: 'Invalid 4-digit OTP. Please confirm the code with the patient.',
      };
    }

    let checkoutOtp = String(row.complete_service_otp || '').trim();
    const checkinStr = String(expectedOtp || otp).trim();
    if (!checkoutOtp || checkoutOtp === checkinStr) {
      let cand = String(crypto.randomInt(1000, 10000));
      while (cand === checkinStr) {
        cand = String(crypto.randomInt(1000, 10000));
      }
      checkoutOtp = cand;
    }

    await executeStmt(
      conn,
      `UPDATE bookings
       SET status = 'in_progress',
           service_started_at = COALESCE(service_started_at, NOW()),
           checkin_otp_verified_at = COALESCE(checkin_otp_verified_at,NOW()),
           complete_service_otp = ?,
           is_queued_followup = 0
       WHERE id = ?;`,
      [checkoutOtp, bookingId]
    );
    await executeStmt(
      conn,
      `INSERT INTO booking_otp_logs (booking_id, otp_purpose, otp_code, is_verified, expires_at, verified_at)
       VALUES (?, 'start_service', ?, 1, NOW(), NOW());`,
      [bookingId, String(otp).trim()]
    );
    if (row.provider_id) {
      await executeStmt(
        conn,
        `UPDATE provider_live_locations SET duty_status = 'in_service', active_booking_id = ? WHERE provider_id = ?;`,
        [bookingId, row.provider_id]
      );
    }
    return { success: true };
  });

  if (!check.success) return check;
  const updated = await getSingleBooking(bookingId);
  if(!updated?.checkinOtpVerifiedAt)throw new BookingDispatchError(503,'The verified visit could not be reloaded. Retry the Check-in OTP.');
  if (updated) {
    const payload = {
      bookingId,
      patientId: updated.patientId,
      providerId: updated.providerId,
      serviceStartedAt: updated.serviceStartedAt,
      booking: updated,
    };
    emitRealtimeEvent('otp_verified', payload);
    emitRealtimeEvent('service_started', payload);
  }
  return { success: true, booking: updated };
}

export async function updateBookingItemStatus(
  bookingId: string,
  itemId: string,
  status: string,
  actor?: string | null
): Promise<Record<string, any>> {
  if (!['Pending', 'In Progress', 'Completed'].includes(status))
    throw new BookingDispatchError(400, 'Invalid item status');
  await withTransaction(async (conn) => {
    const row = await queryOne(conn,
      'SELECT booking_items, provider_id, status,checkin_otp_verified_at,is_completed_by_patient FROM bookings WHERE id=? FOR UPDATE', [bookingId]);
    if (!actor || row?.provider_id !== actor) throw new BookingDispatchError(403, 'Visit unavailable');
    const clinicalError=clinicalWriteError(row);if(clinicalError)throw new BookingDispatchError(403,clinicalError);
    if (stage(row.status) !== 'in_progress') throw new BookingDispatchError(409, 'Visit is not active');
    const items = Array.isArray(row.booking_items) ? row.booking_items : safeJsonParse(row.booking_items);
    if (!Array.isArray(items)) throw new BookingDispatchError(409, 'Visit items unavailable');
    const exact = items.find(item => item?.id === itemId);
    const matches = exact ? [exact] : items.filter(item => item?.serviceId === itemId);
    if (!matches.length) throw new BookingDispatchError(404, 'Item not found');
    if (matches.length > 1) throw new BookingDispatchError(409, 'Specify a unique visit item');
    matches[0].status = status.toLowerCase().replace(' ', '_');
    if(status==='Completed') matches[0].completionSource='provider';
    else delete matches[0].completionSource;
    await executeStmt(conn, 'UPDATE bookings SET booking_items=? WHERE id=?', [JSON.stringify(items), bookingId]);
  });
  const updated = await getSingleBooking(bookingId);
  if(!updated)throw new BookingDispatchError(404,'Visit is no longer available');
  emitRealtimeEvent('booking_item_updated', {
    bookingId,
    itemId,
    status,
    patientId: updated.patientId,
    providerId: updated.providerId,
    booking: updated,
  });
  return updated;
}

async function resolveNotificationUid(
  conn: DbConnection,
  candidateId: string | null | undefined,
  role: 'patient' | 'provider'
): Promise<string | null> {
  if (!candidateId) return null;
  let cid = String(candidateId).trim();
  if (!cid) return null;
  if (role === 'patient') {
    const patRow = await queryOne(conn, 'SELECT user_id FROM patients WHERE id = ? LIMIT 1;', [cid]);
    if (patRow?.user_id) cid = String(patRow.user_id);
  } else {
    const provRow = await queryOne(conn, 'SELECT user_id FROM providers WHERE id = ? LIMIT 1;', [
      cid,
    ]);
    if (provRow?.user_id) cid = String(provRow.user_id);
  }
  const userRow = await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? LIMIT 1;', [cid]);
  return userRow?.uid ? String(userRow.uid) : null;
}

async function insertCompletionNotification(
  conn: DbConnection,
  userUid: string | null,
  title: string,
  body: string,
  notifType = 'visit_completion'
): Promise<void> {
  if (!userUid) return;
  const notifId = `notif-${base36Now()}-${randomInt(100, 999)}`;
  await executeStmt(
    conn,
    `INSERT INTO notifications (id, user_id, title, body, type, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, NOW());`,
    [notifId, userUid, title, body, notifType]
  );
}

async function confirmBookingCompletion(
  bookingId: string,
  actor: 'patient' | 'provider',
  notes: string | null = null,
  checkout?:{otp:string;providerId:string;alreadyCompleted?:boolean}
): Promise<Record<string, any>> {
  let bothConfirmed = false;
  let patId: string | null = null;
  let provId: string | null = null;

  const { result, promotedInfo } = await withTransaction(async (conn) => {
    let promo: { bookingId: string; patientId: string | null; providerId: string } | null = null;
    const row = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? FOR UPDATE;', [
      bookingId,
    ]);
    if (!row) {
      throw new BookingDispatchError(404, `Booking #${bookingId} not found.`, { bookingId });
    }

    if(checkout){
      if(row.provider_id!==checkout.providerId)throw new BookingDispatchError(403,'Visit is not assigned to this provider');
      if(!row.checkin_otp_verified_at)throw new BookingDispatchError(403,'Verify the Check-in OTP before confirming completion');
      if(!validVisitCode(row.complete_service_otp,checkout.otp)||String(row.start_service_otp||'')===checkout.otp)
        throw new BookingDispatchError(403,'Invalid Check-Out OTP. Confirm the distinct 4-digit Check-Out code with the patient.');
    }
    const currentStatus = String(row.status || '').toLowerCase();
    if(checkout)checkout.alreadyCompleted=currentStatus==='completed';
    if (currentStatus === 'cancelled') {
      throw new BookingDispatchError(409, 'Cannot complete a cancelled visit.', {
        bookingId,
        currentStatus: row.status,
      });
    }
    if (currentStatus === 'completed') {
      bothConfirmed=Boolean(row.is_completed_by_patient&&row.is_completed_by_provider);
      const existingBk = await redactAndEnrichBooking(conn, mapBookingRow(row));
      if(!existingBk)throw new BookingDispatchError(503,'Unable to load the completed visit');
      return { result: existingBk, promotedInfo: null };
    }

    if(!['in_progress','service_started','awaiting_completion_confirmation'].includes(currentStatus))
      throw new BookingDispatchError(409,'Visit has not started');
    const priorProviderConfirmed = Boolean(row.is_completed_by_provider);
    const priorPatientConfirmed = Boolean(row.is_completed_by_patient);
    if(actor==='patient'&&!priorProviderConfirmed)
      throw new BookingDispatchError(409,'Your provider must confirm their completion OTP before you can finalize this visit.');
    const priorSameActor =
      actor === 'provider' ? priorProviderConfirmed : priorPatientConfirmed;

    if(actor==='provider'&&priorPatientConfirmed&&notes!==null)throw new BookingDispatchError(403,'The patient has confirmed completion. Confirm your side without changing clinical notes.');
    if(checkout&&!await queryOne(conn,"SELECT id FROM booking_otp_logs WHERE booking_id=? AND otp_purpose='complete_service' AND is_verified=1 LIMIT 1",[bookingId])){
      await executeStmt(conn,"INSERT INTO booking_otp_logs(booking_id,otp_purpose,otp_code,is_verified,expires_at,verified_at) VALUES(?,'complete_service',?,1,NOW(),NOW())",[bookingId,checkout.otp]);
    }

    const nextProviderConfirmed = actor === 'provider' ? true : priorProviderConfirmed;
    const nextPatientConfirmed = actor === 'patient' ? true : priorPatientConfirmed;
    bothConfirmed = nextProviderConfirmed && nextPatientConfirmed;
    const nextStatus = bothConfirmed ? 'completed' : 'awaiting_completion_confirmation';

    if (actor === 'provider') {
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = ?,
             is_completed_by_provider = 1,
             completed_by_provider_at = COALESCE(completed_by_provider_at, NOW()),
             service_ended_at = CASE WHEN ? = 'completed' THEN COALESCE(service_ended_at, NOW()) ELSE service_ended_at END,
             medical_notes = COALESCE(?, medical_notes)
         WHERE id = ?;`,
        [nextStatus, nextStatus, notes, bookingId]
      );
    } else {
      await executeStmt(
        conn,
        `UPDATE bookings
         SET status = ?,
             is_completed_by_patient = 1,
             completed_by_patient_at = COALESCE(completed_by_patient_at, NOW()),
             service_ended_at = CASE WHEN ? = 'completed' THEN COALESCE(service_ended_at, NOW()) ELSE service_ended_at END,
             medical_notes = COALESCE(?, medical_notes)
         WHERE id = ?;`,
        [nextStatus, nextStatus, notes, bookingId]
      );
    }

    provId = row.provider_id ? String(row.provider_id) : null;
    patId = row.patient_id ? String(row.patient_id) : null;

    if (bothConfirmed) {
      const items = Array.isArray(row.booking_items) ? row.booking_items : safeJsonParse(row.booking_items);
      if(Array.isArray(items) && items.length) {
        await executeStmt(conn,'UPDATE bookings SET booking_items=? WHERE id=?',[JSON.stringify(closeProcedures(items)),bookingId]);
      }
      if (provId) {
        promo = await promoteQueuedFollowupInConn(conn, provId, bookingId);
      }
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
      await executeStmt(
        conn,
        `INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at)
         VALUES (?, ?, 'completed', NULL, ?, 'Dual-party completion confirmed by patient and provider', NOW());`,
        [bookingId, row.status, actor]
      );
      await postVisitSettlementLedgerInConn(conn, bookingId);
      if (!priorSameActor) {
        const patUid = await resolveNotificationUid(conn, patId, 'patient');
        const provUid = await resolveNotificationUid(conn, provId, 'provider');
        await insertCompletionNotification(
          conn,
          patUid,
          'Visit Completed',
          `Visit #${bookingId} has been confirmed by both you and your care specialist.`,
          'visit_completed'
        );
        await insertCompletionNotification(
          conn,
          provUid,
          'Visit Completed',
          `Visit #${bookingId} has been confirmed by both patient and specialist.`,
          'visit_completed'
        );
      }
    } else {
      if (currentStatus !== 'awaiting_completion_confirmation') {
        await executeStmt(
          conn,
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_by_user_id, changed_by_role, reason_notes, created_at)
           VALUES (?, ?, 'awaiting_completion_confirmation', NULL, ?, ?, NOW());`,
          [
            bookingId,
            row.status,
            actor,
            `Completion confirmed by ${actor}; awaiting counterparty confirmation`,
          ]
        );
      }
      if (!priorSameActor) {
        if (actor === 'provider') {
          const patUid = await resolveNotificationUid(conn, patId, 'patient');
          await insertCompletionNotification(
            conn,
            patUid,
            'Confirm Visit Completion',
            `Your care specialist marked visit #${bookingId} complete. Please confirm to finalize.`,
            'awaiting_completion_confirmation'
          );
        } else {
          const provUid = await resolveNotificationUid(conn, provId, 'provider');
          await insertCompletionNotification(
            conn,
            provUid,
            'Patient Confirmed Completion',
            `Patient confirmed visit #${bookingId} completion. Please confirm to close the visit.`,
            'awaiting_completion_confirmation'
          );
        }
      }
    }

    const updatedRow = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [
      bookingId,
    ]);
    if(!updatedRow)throw new BookingDispatchError(404,'Visit is no longer available');
    const finalBk=await redactAndEnrichBooking(conn,mapBookingRow(updatedRow));
    if(!finalBk)throw new BookingDispatchError(503,'Unable to load the visit confirmation');
    return { result: finalBk, promotedInfo: promo };
  });

  emitRealtimeEvent(bothConfirmed ? 'booking_completed' : 'completion_confirmed', {
    bookingId,
    actor,
    patientId: result.patientId || patId,
    providerId: result.providerId || provId,
    booking: result,
  });
  if (promotedInfo) {
    const promoBk = await getSingleBooking(promotedInfo.bookingId);
    emitRealtimeEvent('queued_visit_promoted', {
      ...promotedInfo,
      booking: promoBk,
    });
    emitRealtimeEvent('booking_status_updated', {
      bookingId: promotedInfo.bookingId,
      patientId: promotedInfo.patientId,
      providerId: promotedInfo.providerId,
      bookingStatus: promoBk?.status || 'accepted',
      booking: promoBk,
    });
  }
  return result;
}

export async function completeBookingByProvider(
  bookingId: string,
  notes: string | null = null
): Promise<Record<string, any>> {
  return confirmBookingCompletion(bookingId, 'provider', notes);
}

export async function completeBookingByPatient(
  bookingId: string,
  notes: string | null = null
): Promise<Record<string, any>> {
  return confirmBookingCompletion(bookingId, 'patient', notes);
}

export async function verifyCheckoutOtpAndComplete(
  bookingId:string,otp:string,notes:string|null=null,actor?:string|null
):Promise<Record<string,any>>{
 if(!actor)return {success:false,httpStatus:403,error:'An assigned provider is required'};
 if(!/^\d{4}$/.test(String(otp)))return {success:false,httpStatus:400,error:'A 4-digit Check-Out OTP is required'};
 try{
  const checkout={otp:String(otp),providerId:actor,alreadyCompleted:false};
  const booking=await confirmBookingCompletion(bookingId,'provider',notes,checkout);
  return {success:true,booking,alreadyCompleted:checkout.alreadyCompleted,awaitingPatient:!booking.isCompletedByPatient};
 }catch(error){if(error instanceof BookingDispatchError)return {success:false,httpStatus:error.statusCode,error:error.message};throw error;}
}
