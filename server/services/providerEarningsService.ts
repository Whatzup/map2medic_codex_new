import {closeProcedures} from './procedureItems.ts';
import { extractLocalityAreaName } from '../algorithms.ts';
import { MIN_PAYOUT_AMOUNT_INR, PLATFORM_COMMISSION_PCT } from '../config.ts';
import {
  executeStmt,
  num,
  queryAll,
  queryOne,
  safeIsoUtc,
  safeJsonParse,
  withTransaction,
} from '../db.ts';
import type { DbConnection, DbRow } from '../db.ts';
import { HttpError } from './adminAuth.ts';
import { ensureAdminSchema } from './adminSchema.ts';
import { resolveProviderRow } from './providerComplianceService.ts';

const ACTIVE_VISIT_STATUSES = [
  'requested',
  'confirmed',
  'searching',
  'assigning',
  'awaiting_provider_approval',
  'reassigning',
  'accepted',
  'assigned',
  'enroute',
  'en_route',
  'on_the_way',
  'arrived',
  'arriving',
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
];
const ACTIVE_VISIT_SQL_LIST = ACTIVE_VISIT_STATUSES.map((s) => `'${s}'`).join(', ');

function round2(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function maskPatientDisplayName(rawName: string | null | undefined): string {
  const parts = String(rawName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'Patient';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function formatOrderedServices(row: DbRow) {
  const parsed = (safeJsonParse(row.booking_items) ?? []) as any[];
  if (Array.isArray(parsed) && parsed.length > 0) {
    const out = (row.status==="completed" ? closeProcedures(parsed) : parsed)
      .map((item) => ({
        procedureStatus: item.status === "completed" && item.completionSource==="visit_closure" ? "Completed (at visit closure)" : item.status,
        name: String(item?.title || item?.serviceName || item?.name || row.service_name || 'Clinical Visit').trim(),
        quantity: Math.max(1, Number(item?.quantity || 1)),
        price: round2(num(item?.price ?? item?.unitPrice ?? row.total_amount)),
      }))
      .filter((x) => Boolean(x.name));
    if (out.length > 0) return out;
  }
  return [
    {
      name: String(row.service_name || 'Clinical Care Visit').trim(),
      quantity: 1,
      price: round2(num(row.total_amount)),
    },
  ];
}

function resolveCommissionRatePct(providerCommissionPct: unknown): number {
  if (providerCommissionPct !== null && providerCommissionPct !== undefined && providerCommissionPct !== '') {
    const n = Number(providerCommissionPct);
    if (Number.isFinite(n) && n >= 0 && n <= 50) {
      // If provider has default 15.00 and env overrides PLATFORM_COMMISSION_PCT, respect env override unless provider has a custom rate
      if (n === 15 && PLATFORM_COMMISSION_PCT !== 15) {
        return PLATFORM_COMMISSION_PCT;
      }
      return round2(n);
    }
  }
  return PLATFORM_COMMISSION_PCT;
}

function computeCommissionBreakdown(baseAmountRaw: number, addonAmountRaw: number, ratePct: number) {
  const baseAmount = round2(Math.max(0, baseAmountRaw));
  const approvedAddonAmount = round2(Math.max(0, addonAmountRaw));
  const grossAmount = round2(baseAmount + approvedAddonAmount);
  const commissionAmount = round2((grossAmount * ratePct) / 100);
  const netPayout = round2(Math.max(0, grossAmount - commissionAmount));
  return {
    baseAmount,
    approvedAddonAmount,
    grossAmount,
    commissionRatePct: round2(ratePct),
    commissionAmount,
    netPayout,
  };
}

export async function postVisitSettlementLedgerInConn(
  conn: DbConnection,
  bookingId: string
): Promise<Record<string, any> | null> {
  const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1 FOR UPDATE;', [
    bookingId,
  ]);
  if (!booking || !booking.provider_id) return null;
  if (String(booking.status || '').toLowerCase() !== 'completed'||!booking.is_completed_by_patient||!booking.is_completed_by_provider) return null;

  const providerId = String(booking.provider_id);
  const prov = await queryOne(
    conn,
    'SELECT id, commission_rate_pct FROM providers WHERE id = ? LIMIT 1;',
    [providerId]
  );
  const addonRow = await queryOne(
    conn,
    `SELECT COALESCE(SUM(total_price), 0) AS addon_total
     FROM booking_addon_requests
     WHERE booking_id = ? AND status = 'APPROVED';`,
    [bookingId]
  );

  const baseAmount = round2(Math.max(0, num(booking.total_amount || booking.subtotal)));
  const approvedAddonAmount = round2(Math.max(0, num(addonRow?.addon_total)));
  const finalTotal = round2(baseAmount + approvedAddonAmount);
  const ratePct = resolveCommissionRatePct(prov?.commission_rate_pct);
  const breakdown = computeCommissionBreakdown(baseAmount, approvedAddonAmount, ratePct);

  await executeStmt(
    conn,
    `UPDATE bookings
     SET addon_total_amount = ?,
         final_total_amount = ?
     WHERE id = ?;`,
    [approvedAddonAmount, finalTotal, bookingId]
  );

  // Completion earns a pending credit. Only fully captured payments fund withdrawals.
  const collected=await queryOne(conn,`SELECT COALESCE(SUM(amount_inr),0) AS amount
    FROM payment_transactions WHERE booking_id=? AND transaction_type IN ('initial_booking','mid_visit_addon') AND status='captured'`,[bookingId]);
  const settlement = booking.payment_status==='paid' && finalTotal>0 &&
    round2(num(collected?.amount))===finalTotal ? 'AVAILABLE' : 'PENDING';
  await executeStmt(conn,`UPDATE booking_addon_requests SET status='EXPIRED',responded_at=NOW()
    WHERE booking_id=? AND status='PENDING_PATIENT'`,[bookingId]);

  const svcTitle = String(booking.service_name || 'Clinical Care Visit').trim();

  await executeStmt(
    conn,
    `INSERT IGNORE INTO provider_ledger_entries
       (provider_id, booking_id, entry_type, gross_amount, commission_rate_pct, net_amount, settlement_status, description, created_at)
     VALUES (?, ?, 'VISIT_CREDIT', ?, ?, ?, ?, ?, COALESCE(?, NOW()));`,
    [
      providerId,
      bookingId,
      breakdown.baseAmount,
      breakdown.commissionRatePct,
      breakdown.baseAmount,
      settlement,
      `Base visit fee — ${svcTitle}`,
      booking.completed_by_provider_at || booking.completed_by_patient_at || null,
    ]
  );

  if (breakdown.approvedAddonAmount > 0) {
    await executeStmt(
      conn,
      `INSERT IGNORE INTO provider_ledger_entries
         (provider_id, booking_id, entry_type, gross_amount, commission_rate_pct, net_amount, settlement_status, description, created_at)
       VALUES (?, ?, 'ADDON_CREDIT', ?, ?, ?, ?, ?, COALESCE(?, NOW()));`,
      [
        providerId,
        bookingId,
        breakdown.approvedAddonAmount,
        breakdown.commissionRatePct,
        breakdown.approvedAddonAmount,
        settlement,
      `Approved mid-visit add-ons — ${svcTitle}`,
        booking.completed_by_provider_at || booking.completed_by_patient_at || null,
      ]
    );
  }

  if (breakdown.commissionAmount > 0) {
    await executeStmt(
      conn,
      `INSERT IGNORE INTO provider_ledger_entries
         (provider_id, booking_id, entry_type, gross_amount, commission_rate_pct, net_amount, settlement_status, description, created_at)
       VALUES (?, ?, 'PLATFORM_COMMISSION', ?, ?, ?, ?, ?, COALESCE(?, NOW()));`,
      [
        providerId,
        bookingId,
        breakdown.grossAmount,
        breakdown.commissionRatePct,
        -breakdown.commissionAmount,
        settlement,
      `Platform commission (${breakdown.commissionRatePct}%)`,
        booking.completed_by_provider_at || booking.completed_by_patient_at || null,
      ]
    );
  }

  await executeStmt(conn,`UPDATE provider_ledger_entries SET settlement_status=?
    WHERE booking_id=? AND provider_id=? AND settlement_status IN ('PENDING','AVAILABLE')
    AND entry_type IN ('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION')`,[settlement,bookingId,providerId]);
  return {
    bookingId,
    providerId,
    ...breakdown,
  };
}

async function syncCompletedVisitsToLedgerInConn(
  conn: DbConnection,
  providerId: string
): Promise<void> {
  const missing = await queryAll(
    conn,
    `SELECT b.id
     FROM bookings b
     LEFT JOIN provider_ledger_entries ple
       ON ple.booking_id = b.id
      AND ple.provider_id = b.provider_id
      AND ple.entry_type = 'VISIT_CREDIT'
     WHERE b.provider_id = ?
       AND b.status = 'completed'
       AND (ple.id IS NULL OR (ple.settlement_status='PENDING' AND b.payment_status='paid'
         AND b.final_total_amount>0 AND b.final_total_amount=(SELECT SUM(pt.amount_inr) FROM payment_transactions pt
           WHERE pt.booking_id=b.id AND pt.transaction_type IN ('initial_booking','mid_visit_addon') AND pt.status='captured')))
     ORDER BY COALESCE(b.completed_by_provider_at, b.completed_by_patient_at, b.created_at) DESC
     LIMIT 100;`,
    [providerId]
  );

  for (const row of missing) {
    if (row.id) {
      await postVisitSettlementLedgerInConn(conn, String(row.id));
    }
  }
}

export async function getProviderVisitsPaginated(
  providerOrUserId: string,
  options: { status?: string; limit?: number; offset?: number; search?: string } = {}
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const rawStatus = String(options.status || 'active').trim().toLowerCase();
  const normStatus = ['active', 'completed', 'cancelled'].includes(rawStatus)
    ? rawStatus
    : 'active';
  const safeLimit = Math.max(1, Math.min(Number.parseInt(String(options.limit || 20), 10) || 20, 100));
  const safeOffset = Math.max(0, Number.parseInt(String(options.offset || 0), 10) || 0);
  const searchLike = options.search && options.search.trim() ? `%${options.search.trim()}%` : null;

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const providerId = String(prov.id);

    await syncCompletedVisitsToLedgerInConn(conn, providerId);

    const searchSql = searchLike
      ? ' AND (b.id LIKE ? OR b.service_name LIKE ? OR b.delivery_address LIKE ?)'
      : '';
    const searchParams = searchLike ? [searchLike, searchLike, searchLike] : [];

    const countRow =
      (await queryOne(
        conn,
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
            WHERE provider_id = ? AND status = 'completed') AS completed_cnt,
           (SELECT COUNT(*)
            FROM bookings
            WHERE provider_id = ? AND status = 'cancelled')
           +
           (SELECT COUNT(DISTINCT vda.visit_id)
            FROM visit_dispatch_attempts vda
            JOIN bookings b ON b.id = vda.visit_id
            WHERE vda.provider_id = ?
              AND vda.outcome IN ('declined', 'timed_out')
              AND (b.provider_id IS NULL OR b.provider_id <> ?)) AS cancelled_cnt;`,
        [providerId, providerId, providerId, providerId, providerId, providerId]
      )) || {};

    let rows: DbRow[] = [];
    if (normStatus === 'active') {
      rows = await queryAll(
        conn,
        `SELECT DISTINCT b.*,
                NULL AS vda_outcome,
                NULL AS vda_responded_at,
                vr.rating AS review_rating,
                vr.review_text AS review_text,
                (SELECT COALESCE(SUM(ple.net_amount), 0)
                 FROM provider_ledger_entries ple
                 WHERE ple.booking_id = b.id AND ple.provider_id = ?
                   AND ple.entry_type IN ('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION')) AS ledger_net
         FROM bookings b
         LEFT JOIN visit_dispatch_attempts vda_p
           ON vda_p.visit_id = b.id
          AND vda_p.provider_id = ?
          AND vda_p.outcome = 'pending'
          AND vda_p.expires_at > NOW()
         LEFT JOIN visit_reviews vr ON vr.booking_id = b.id
         WHERE b.status IN (${ACTIVE_VISIT_SQL_LIST})
           AND (b.provider_id = ? OR vda_p.id IS NOT NULL)
           ${searchSql}
         ORDER BY b.created_at DESC
         LIMIT ? OFFSET ?;`,
        [providerId, providerId, providerId, ...searchParams, safeLimit, safeOffset]
      );
    } else if (normStatus === 'completed') {
      rows = await queryAll(
        conn,
        `SELECT b.*,
                NULL AS vda_outcome,
                NULL AS vda_responded_at,
                vr.rating AS review_rating,
                vr.review_text AS review_text,
                (SELECT COALESCE(SUM(ple.net_amount), 0)
                 FROM provider_ledger_entries ple
                 WHERE ple.booking_id = b.id AND ple.provider_id = ?
                   AND ple.entry_type IN ('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION')) AS ledger_net
         FROM bookings b
         LEFT JOIN visit_reviews vr ON vr.booking_id = b.id
         WHERE b.provider_id = ?
           AND b.status = 'completed'
           ${searchSql}
         ORDER BY COALESCE(b.completed_by_provider_at, b.completed_by_patient_at, b.created_at) DESC
         LIMIT ? OFFSET ?;`,
        [providerId, providerId, ...searchParams, safeLimit, safeOffset]
      );
    } else {
      rows = await queryAll(
        conn,
        `SELECT * FROM (
           SELECT b.*,
                  NULL AS vda_outcome,
                  NULL AS vda_responded_at,
                  vr.rating AS review_rating,
                  vr.review_text AS review_text,
                  0 AS ledger_net,
                  COALESCE(b.cancelled_at, b.created_at) AS sort_ts
           FROM bookings b
           LEFT JOIN visit_reviews vr ON vr.booking_id = b.id
           WHERE b.provider_id = ?
             AND b.status = 'cancelled'
             ${searchSql}
           UNION ALL
           SELECT b.*,
                  vda.outcome AS vda_outcome,
                  vda.responded_at AS vda_responded_at,
                  NULL AS review_rating,
                  NULL AS review_text,
                  0 AS ledger_net,
                  COALESCE(vda.responded_at, b.created_at) AS sort_ts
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
         ) combined
         ORDER BY sort_ts DESC
         LIMIT ? OFFSET ?;`,
        [
          providerId,
          ...searchParams,
          providerId,
          providerId,
          providerId,
          ...searchParams,
          safeLimit,
          safeOffset,
        ]
      );
    }

    const ratePct = resolveCommissionRatePct(prov.commission_rate_pct);

    const items = rows.map((r) => {
      const statusLower = String(r.status || '').toLowerCase();
      const vdaOutcome = r.vda_outcome ? String(r.vda_outcome).toLowerCase() : null;
      const isCancelledDispatch = vdaOutcome === 'declined' || vdaOutcome === 'timed_out';
      const baseAmount = round2(num(r.total_amount || r.subtotal));
      const addonAmount = round2(num(r.addon_total_amount));
      const ledgerNet = round2(num(r.ledger_net));
      const estNet = computeCommissionBreakdown(baseAmount, addonAmount, ratePct).netPayout;
      const netPayoutEarned =
        isCancelledDispatch || statusLower === 'cancelled'
          ? 0
          : ledgerNet > 0
          ? ledgerNet
          : estNet;

      const localityAreaName = extractLocalityAreaName(r.delivery_address);
      const isRedacted =
        isCancelledDispatch ||
        ['requested', 'confirmed', 'searching', 'assigning', 'awaiting_provider_approval', 'reassigning'].includes(
          statusLower
        );

      return {
        bookingId: String(r.id),
        status: isCancelledDispatch ? 'cancelled' : String(r.status || 'requested'),
        dispatchOutcome: vdaOutcome || (statusLower === 'cancelled' ? 'cancelled' : null),
        scheduledOrCreatedAt: safeIsoUtc(r.completed_by_provider_at || r.completed_by_patient_at || r.scheduled_date || r.created_at),
        date: r.date || (r.scheduled_date ? String(r.scheduled_date).slice(0, 10) : ''),
        timeSlot: r.time_slot || 'Immediate',
        localityAreaName,
        patientDisplayName: isRedacted
          ? 'Verified Patient'
          : maskPatientDisplayName(r.patient_name),
        orderedServices: formatOrderedServices(r),
        serviceName: r.service_name || 'Clinical Care Visit',
        baseAmount,
        addonAmount,
        netPayoutEarned,
        patientRating:
          r.review_rating !== null && r.review_rating !== undefined
            ? Number(r.review_rating)
            : null,
        reviewSnippet: r.review_text || null,
        cancelReason: isCancelledDispatch
          ? vdaOutcome === 'declined'
            ? 'Declined by provider'
            : 'Missed dispatch window (timed out)'
          : r.cancel_reason || null,
        completedAt: safeIsoUtc(r.completed_by_provider_at || r.completed_by_patient_at),
      };
    });

    const counts = {
      active: Number(countRow.active_cnt || 0),
      completed: Number(countRow.completed_cnt || 0),
      cancelled: Number(countRow.cancelled_cnt || 0),
    };
    const total = counts[normStatus as keyof typeof counts] || 0;

    return {
      success: true,
      status: normStatus,
      visits: items,
      counts,
      pagination: {
        limit: safeLimit,
        offset: safeOffset,
        total,
        hasMore: safeOffset + items.length < total,
      },
    };
  });
}

export async function getProviderVisitAudit(
  bookingId: string,
  actorId: string,
  actorRole: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [
      bookingId,
    ]);
    if (!booking) {
      throw new HttpError(404, `Visit #${bookingId} not found.`);
    }

    let providerId = booking.provider_id ? String(booking.provider_id) : '';
    let provRow: DbRow | null = null;

    if (actorRole !== 'admin') {
      provRow = await resolveProviderRow(conn, actorId);
      if (!provRow) {
        throw new HttpError(403, 'Provider profile not found for authenticated account.');
      }
      const authProviderId = String(provRow.id);
      // Allow audit only if this provider owns the booking OR had a dispatch attempt on this booking (cancelled/missed view)
      if (providerId !== authProviderId) {
        const attempt = await queryOne(
          conn,
          'SELECT id, outcome, responded_at FROM visit_dispatch_attempts WHERE visit_id = ? AND provider_id = ? LIMIT 1;',
          [bookingId, authProviderId]
        );
        if (!attempt) {
          throw new HttpError(403, 'Access denied. You do not own this visit record.');
        }
      }
      providerId = authProviderId;
    } else if (providerId) {
      provRow = await queryOne(conn, 'SELECT * FROM providers WHERE id = ? LIMIT 1;', [providerId]);
    }

    if (
      booking.provider_id &&
      String(booking.provider_id) === providerId &&
      String(booking.status || '').toLowerCase() === 'completed'
    ) {
      await postVisitSettlementLedgerInConn(conn, bookingId);
    }

    const [
      statusHistory,
      otpLogs,
      addons,
      vitalsRows,
      escalations,
      reviewRow,
      ledgerRows,
      familyMemberRow,
    ] = await Promise.all([
      queryAll(
        conn,
        `SELECT id, from_status, to_status, changed_by_role, reason_notes, created_at
         FROM booking_status_history
         WHERE booking_id = ?
         ORDER BY created_at ASC, id ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, otp_purpose, is_verified, verified_at
         FROM booking_otp_logs
         WHERE booking_id = ? AND is_verified = 1
         ORDER BY verified_at ASC, id ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, service_id, service_name_snapshot, quantity, unit_price, total_price,
                clinical_reason, status, responded_at, created_at
         FROM booking_addon_requests
         WHERE booking_id = ?
         ORDER BY created_at ASC, id ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, blood_pressure_sys, blood_pressure_dia, heart_rate,
                temperature_c, spo2, glucose_mg_dl, notes, recorded_at
         FROM patient_vitals_history
         WHERE booking_id = ?
         ORDER BY recorded_at ASC;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, escalation_type, severity, provider_note, status,
                assigned_admin_or_doctor, resolved_at, created_at
         FROM visit_escalations
         WHERE booking_id = ?
         ORDER BY created_at ASC;`,
        [bookingId]
      ),
      queryOne(
        conn,
        `SELECT id, rating, tags, review_text, created_at
         FROM visit_reviews
         WHERE booking_id = ?
         LIMIT 1;`,
        [bookingId]
      ),
      queryAll(
        conn,
        `SELECT id, entry_type, gross_amount, commission_rate_pct, net_amount,
                settlement_status, description, created_at
         FROM provider_ledger_entries
         WHERE booking_id = ? AND provider_id = ?
         ORDER BY id ASC;`,
        [bookingId, providerId]
      ),
      booking.family_member_id
        ? queryOne(
            conn,
            'SELECT relationship_to_user AS relation_label, gender, date_of_birth FROM patients WHERE id = ? LIMIT 1;',
            [booking.family_member_id]
          )
        : Promise.resolve(null),
    ]);

    const statusLower = String(booking.status || '').toLowerCase();
    const isCancelledOrMissed = statusLower === 'cancelled' || String(booking.provider_id || '') !== providerId;

    const findMilestoneTs = (statuses: string[]): string | null => {
      const hit = statusHistory.find((h) => statuses.includes(String(h.to_status || '').toLowerCase()));
      return hit ? safeIsoUtc(hit.created_at) : null;
    };

    const checkinOtpLog = otpLogs.find(
      (l) => String(l.otp_purpose || '').toLowerCase() === 'start_service'
    );
    const checkoutOtpLog = otpLogs.find(
      (l) => String(l.otp_purpose || '').toLowerCase() === 'complete_service'
    );

    const acceptedAt =
      findMilestoneTs(['accepted', 'assigned']) || safeIsoUtc(booking.accepted_at);
    const enRouteAt =
      findMilestoneTs(['en_route', 'enroute', 'on_the_way']);
    const arrivedAt = findMilestoneTs(['arrived', 'arriving']);
    const checkinOtpVerifiedAt = safeIsoUtc(booking.checkin_otp_verified_at);
    const checkoutOtpVerifiedAt =
      safeIsoUtc(checkoutOtpLog?.verified_at) ||
      safeIsoUtc(booking.completed_by_provider_at) ||
      safeIsoUtc(booking.completed_by_patient_at);
    const completedAt =
      safeIsoUtc(booking.service_ended_at)||
      safeIsoUtc(booking.completed_by_provider_at) ||
      safeIsoUtc(booking.completed_by_patient_at) ||
      findMilestoneTs(['completed']);

    let durationMinutes: number | null = null;
    if (checkinOtpVerifiedAt && completedAt) {
      const diffMs = new Date(completedAt).getTime() - new Date(checkinOtpVerifiedAt).getTime();
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        durationMinutes = Math.max(1, Math.round(diffMs / 60000));
      }
    }

    // Financial breakdown from ledger when present, else computed cleanly from booking + approved add-ons
    const approvedAddonsSum = round2(
      addons
        .filter((a) => String(a.status || '').toUpperCase() === 'APPROVED')
        .reduce((acc, a) => acc + num(a.total_price), 0)
    );
    const baseAmount = round2(num(booking.total_amount || booking.subtotal));
    const ratePct = resolveCommissionRatePct(provRow?.commission_rate_pct);

    let financial: Record<string, any>;
    if (isCancelledOrMissed) {
      financial = {
        baseAmount: 0,
        approvedAddonAmount: 0,
        grossAmount: 0,
        commissionRatePct: ratePct,
        commissionAmount: 0,
        netPayout: 0,
        settlementStatus: 'CANCELLED',
        ledgerEntries: [],
      };
    } else if (ledgerRows.length > 0) {
      const visitCredit = ledgerRows
        .filter((e) => e.entry_type === 'VISIT_CREDIT')
        .reduce((sum, e) => sum + num(e.net_amount), 0);
      const addonCredit = ledgerRows
        .filter((e) => e.entry_type === 'ADDON_CREDIT')
        .reduce((sum, e) => sum + num(e.net_amount), 0);
      const commDebit = ledgerRows
        .filter((e) => e.entry_type === 'PLATFORM_COMMISSION')
        .reduce((sum, e) => sum + Math.abs(num(e.net_amount)), 0);
      const gross = round2(visitCredit + addonCredit);
      const net = round2(gross - commDebit);
      const commPct =
        ledgerRows.find((e) => Number(e.commission_rate_pct || 0) > 0)?.commission_rate_pct ??
        ratePct;
      const topStatus = ledgerRows[0]?.settlement_status || 'AVAILABLE';
      financial = {
        baseAmount: round2(visitCredit || baseAmount),
        approvedAddonAmount: round2(addonCredit),
        grossAmount: gross,
        commissionRatePct: round2(num(commPct)),
        commissionAmount: round2(commDebit),
        netPayout: round2(net),
        settlementStatus: String(topStatus),
        ledgerEntries: ledgerRows.map((e) => ({
          id: e.id,
          entryType: e.entry_type,
          grossAmount: round2(num(e.gross_amount)),
          commissionRatePct: round2(num(e.commission_rate_pct)),
          netAmount: round2(num(e.net_amount)),
          settlementStatus: e.settlement_status,
          description: e.description || '',
          createdAt: safeIsoUtc(e.created_at),
        })),
      };
    } else {
      const est = computeCommissionBreakdown(baseAmount, approvedAddonsSum, ratePct);
      financial = {
        ...est,
        settlementStatus: 'PENDING',
        ledgerEntries: [],
      };
    }

    const doctorConsults = escalations.filter(
      (e) => String(e.escalation_type || '').toUpperCase() === 'DOCTOR_CONSULT'
    );
    const sosEvents = escalations.filter(
      (e) => String(e.escalation_type || '').toUpperCase() === 'LONE_WORKER_SOS'
    );

    return {
      readOnly: true,
      bookingId: String(booking.id),
      status: String(booking.provider_id || '') !== providerId ? 'cancelled' : String(booking.status),
      assignmentMode: String(booking.assignment_mode || 'AUTO').toUpperCase(),
      serviceName: booking.service_name || 'Clinical Care Visit',
      orderedServices: formatOrderedServices(booking),
      date: booking.date || (booking.scheduled_date ? String(booking.scheduled_date).slice(0, 10) : ''),
      timeSlot: booking.time_slot || 'Immediate',
      localityAreaName: extractLocalityAreaName(booking.delivery_address),
      patientDisplayName: maskPatientDisplayName(booking.patient_name),
      familyRelation: familyMemberRow?.relation_label || null,
      cancelReason: booking.cancel_reason || null,
      cancelledBy: booking.cancelled_by || null,
      timeline: {
        createdAt: safeIsoUtc(booking.created_at),
        acceptedAt,
        enRouteAt,
        arrivedAt,
        checkinOtpVerifiedAt,
        checkoutOtpVerifiedAt,
        completedAt,
        cancelledAt: safeIsoUtc(booking.cancelled_at),
        durationMinutes,
        events: statusHistory.map((h) => ({
          id: h.id,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          actorRole: h.changed_by_role || 'system',
          notes: h.reason_notes || '',
          timestamp: safeIsoUtc(h.created_at),
        })),
      },
      addons: addons.map((a) => ({
        id: a.id,
        serviceId: a.service_id,
        serviceName: a.service_name_snapshot,
        quantity: Number(a.quantity || 1),
        unitPrice: round2(num(a.unit_price)),
        totalPrice: round2(num(a.total_price)),
        clinicalReason: a.clinical_reason || '',
        status: String(a.status || 'PENDING_PATIENT'),
        respondedAt: safeIsoUtc(a.responded_at),
        createdAt: safeIsoUtc(a.created_at),
      })),
      vitalsLog: vitalsRows.map((v) => ({
        id: v.id,
        bloodPressureSys: v.blood_pressure_sys ?? null,
        bloodPressureDia: v.blood_pressure_dia ?? null,
        heartRate: v.heart_rate ?? null,
        temperatureC: v.temperature_c ?? null,
        spO2: v.spo2 ?? null,
        glucoseMgDl: v.glucose_mg_dl ?? null,
        notes: v.notes || '',
        recordedAt: safeIsoUtc(v.recorded_at),
      })),
      observationNotes: booking.medical_notes || '',
      escalations: {
        doctorConsultCount: doctorConsults.length,
        sosCount: sosEvents.length,
        items: escalations.map((e) => ({
          id: e.id,
          escalationType: e.escalation_type,
          severity: e.severity,
          status: e.status,
          providerNote: e.provider_note || '',
          assignedAdminOrDoctor: e.assigned_admin_or_doctor || null,
          resolvedAt: safeIsoUtc(e.resolved_at),
          createdAt: safeIsoUtc(e.created_at),
        })),
      },
      review: reviewRow
        ? {
            id: reviewRow.id,
            rating: Number(reviewRow.rating || 5),
            tags: (safeJsonParse(reviewRow.tags) as string[] | null) || [],
            reviewText: reviewRow.review_text || '',
            createdAt: safeIsoUtc(reviewRow.created_at),
          }
        : null,
      financial,
    };
  });
}

async function computeBalancesInConn(conn: DbConnection, providerId: string, ratePct: number) {
  const ledgerAgg =
    (await queryOne(
      conn,
      `SELECT
         COALESCE(SUM(CASE WHEN payable=1 THEN net_amount ELSE 0 END),0) AS earned_available,
         COALESCE(SUM(CASE WHEN payable=0 THEN net_amount ELSE 0 END),0) AS pending_ledger
       FROM (
         SELECT l.net_amount, CASE WHEN l.settlement_status='PAID' OR
           (l.settlement_status='AVAILABLE' AND (l.booking_id IS NULL OR
             (b.status='completed' AND b.payment_status='paid' AND b.final_total_amount>0 AND
              b.final_total_amount=(SELECT SUM(pt.amount_inr) FROM payment_transactions pt
                WHERE pt.booking_id=b.id AND pt.transaction_type IN ('initial_booking','mid_visit_addon') AND pt.status='captured')))) THEN 1 ELSE 0 END AS payable
         FROM provider_ledger_entries l LEFT JOIN bookings b ON b.id=l.booking_id
         WHERE l.provider_id=? AND l.entry_type<>'PAYOUT_DEBIT' AND l.settlement_status<>'REVERSED'
       ) balances;`,
      [providerId]
    )) || {};

  const payoutAgg =
    (await queryOne(
      conn,
      `SELECT
         COALESCE(SUM(CASE WHEN status IN ('REQUESTED', 'PROCESSING', 'PAID') THEN amount ELSE 0 END), 0) AS committed_payouts,
         COALESCE(SUM(CASE WHEN status IN ('REQUESTED', 'PROCESSING') THEN amount ELSE 0 END), 0) AS in_flight_payouts,
         COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END), 0) AS paid_payouts
       FROM provider_payout_requests
       WHERE provider_id = ?;`,
      [providerId]
    )) || {};

  const awaitingAgg =
    (await queryOne(
      conn,
      `SELECT COALESCE(SUM(total_amount + addon_total_amount), 0) AS awaiting_gross
       FROM bookings
       WHERE provider_id = ? AND status = 'awaiting_completion_confirmation';`,
      [providerId]
    )) || {};

  const earnedAvailable = round2(num(ledgerAgg.earned_available));
  const committedPayouts = round2(num(payoutAgg.committed_payouts));
  const availableBalance = round2(Math.max(0, earnedAvailable - committedPayouts));
  const awaitingNet = round2((num(awaitingAgg.awaiting_gross) * (100 - ratePct)) / 100);
  const pendingSettlement = round2(Math.max(0, num(ledgerAgg.pending_ledger)) + awaitingNet);
  const totalWithdrawn = round2(num(payoutAgg.paid_payouts));
  const pendingWithdrawal = round2(num(payoutAgg.in_flight_payouts));

  return {
    availableBalance,
    pendingSettlement,
    totalWithdrawn,
    pendingWithdrawal,
  };
}

export async function getProviderEarningsSummary(
  providerOrUserId: string,
  rangeRaw = '7d'
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const rangeClean = String(rangeRaw || '7d').trim().toLowerCase();
  const rangeDays = rangeClean === '90d' ? 90 : rangeClean === '30d' ? 30 : 7;
  const rangeKey = `${rangeDays}d`;

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const providerId = String(prov.id);

    await syncCompletedVisitsToLedgerInConn(conn, providerId);

    const commissionRatePct = resolveCommissionRatePct(prov.commission_rate_pct);
    const balances = await computeBalancesInConn(conn, providerId, commissionRatePct);

    const periodAgg =
      (await queryOne(
        conn,
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type IN ('VISIT_CREDIT', 'ADDON_CREDIT') THEN net_amount ELSE 0 END), 0) AS period_gross,
           COALESCE(SUM(CASE WHEN entry_type = 'PLATFORM_COMMISSION' THEN ABS(net_amount) ELSE 0 END), 0) AS period_commission,
           COALESCE(SUM(CASE WHEN entry_type IN ('VISIT_CREDIT', 'ADDON_CREDIT', 'PLATFORM_COMMISSION') THEN net_amount ELSE 0 END), 0) AS period_net,
           COUNT(DISTINCT CASE WHEN entry_type = 'VISIT_CREDIT' THEN booking_id ELSE NULL END) AS period_visit_count
         FROM provider_ledger_entries
         WHERE provider_id = ?
           AND settlement_status <> 'REVERSED'
           AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY);`,
        [providerId, rangeDays - 1]
      )) || {};

    const dailyRows = await queryAll(
      conn,
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day_key,
              COALESCE(SUM(CASE WHEN entry_type IN ('VISIT_CREDIT', 'ADDON_CREDIT', 'PLATFORM_COMMISSION') THEN net_amount ELSE 0 END), 0) AS net_earned,
              COUNT(DISTINCT CASE WHEN entry_type = 'VISIT_CREDIT' THEN booking_id ELSE NULL END) AS visit_count
       FROM provider_ledger_entries
       WHERE provider_id = ?
         AND settlement_status <> 'REVERSED'
         AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
       ORDER BY day_key ASC;`,
      [providerId, rangeDays - 1]
    );

    const byDate = new Map<string, { netEarned: number; visitCount: number }>();
    for (const r of dailyRows) {
      const k = String(r.day_key || '');
      if (k) {
        byDate.set(k, {
          netEarned: round2(num(r.net_earned)),
          visitCount: Number(r.visit_count || 0),
        });
      }
    }

    const dailySeries: Array<{ date: string; label: string; netEarned: number; visitCount: number }> = [];
    const today = new Date();
    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
      const isoDate = d.toISOString().slice(0, 10);
      const label =
        rangeDays <= 7
          ? d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
          : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const entry = byDate.get(isoDate);
      dailySeries.push({
        date: isoDate,
        label,
        netEarned: entry ? entry.netEarned : 0,
        visitCount: entry ? entry.visitCount : 0,
      });
    }

    const bankRow = await queryOne(
      conn,
      `SELECT id, account_holder_name, bank_name, account_number_masked, ifsc_code, upi_id,
              penny_drop_status, verification_status
       FROM provider_bank_accounts
       WHERE provider_id = ?
       LIMIT 1;`,
      [providerId]
    );

    const hasBank = Boolean(bankRow?.account_number_masked && bankRow?.ifsc_code);
    const hasUpi = Boolean(bankRow?.upi_id);

    return {
      success: true,
      range: rangeKey,
      ...balances,
      minPayoutAmount: MIN_PAYOUT_AMOUNT_INR,
      commissionRatePct,
      periodGross: round2(num(periodAgg.period_gross)),
      periodCommission: round2(num(periodAgg.period_commission)),
      periodNet: round2(num(periodAgg.period_net)),
      periodVisitCount: Number(periodAgg.period_visit_count || 0),
      dailySeries,
      payoutDestination: bankRow
        ? {
            configured: hasBank || hasUpi,
            hasBank,
            hasUpi,
            accountHolderName: bankRow.account_holder_name || '',
            bankName: bankRow.bank_name || '',
            accountNumberMasked: bankRow.account_number_masked || null,
            ifscCode: bankRow.ifsc_code || null,
            upiId: bankRow.upi_id || '',
            verificationStatus:
              bankRow.penny_drop_status === 'verified'
                ? 'VERIFIED'
                : bankRow.penny_drop_status === 'failed'
                ? 'REJECTED'
                : bankRow.verification_status || 'PENDING_REVIEW',
          }
        : {
            configured: false,
            hasBank: false,
            hasUpi: false,
            accountHolderName: '',
            bankName: '',
            accountNumberMasked: null,
            ifscCode: null,
            upiId: '',
            verificationStatus: 'NOT_ADDED',
          },
    };
  });
}

export async function getProviderEarningsLedger(
  providerOrUserId: string,
  options: { limit?: number; offset?: number; filter?: string } = {}
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const safeLimit = Math.max(1, Math.min(Number.parseInt(String(options.limit || 30), 10) || 30, 100));
  const safeOffset = Math.max(0, Number.parseInt(String(options.offset || 0), 10) || 0);
  const rawFilter = String(options.filter || 'all').trim().toLowerCase();
  const filter = ['all', 'visits', 'payouts'].includes(rawFilter) ? rawFilter : 'all';

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const providerId = String(prov.id);

    await syncCompletedVisitsToLedgerInConn(conn, providerId);

    const visitSubSql = `
      SELECT
        CONCAT('visit-', b.id) AS row_key,
        'VISIT_SETTLEMENT' AS item_type,
        b.id AS booking_id,
        NULL AS payout_request_id,
        b.service_name AS title,
        b.delivery_address AS address,
        COALESCE(MAX(ple.created_at), b.completed_by_provider_at, b.completed_by_patient_at, b.created_at) AS event_at,
        COALESCE(SUM(CASE WHEN ple.entry_type = 'VISIT_CREDIT' THEN ple.net_amount ELSE 0 END), 0) AS base_amount,
        COALESCE(SUM(CASE WHEN ple.entry_type = 'ADDON_CREDIT' THEN ple.net_amount ELSE 0 END), 0) AS addon_amount,
        COALESCE(SUM(CASE WHEN ple.entry_type = 'PLATFORM_COMMISSION' THEN ABS(ple.net_amount) ELSE 0 END), 0) AS commission_amount,
        COALESCE(MAX(ple.commission_rate_pct), ?) AS commission_rate_pct,
        COALESCE(SUM(CASE WHEN ple.entry_type IN ('VISIT_CREDIT', 'ADDON_CREDIT', 'PLATFORM_COMMISSION') THEN ple.net_amount ELSE 0 END), 0) AS net_amount,
        COALESCE(MAX(ple.settlement_status), 'AVAILABLE') AS status,
        NULL AS payout_method,
        NULL AS destination_masked,
        NULL AS utr_reference,
        NULL AS failure_reason
      FROM provider_ledger_entries ple
      JOIN bookings b ON b.id = ple.booking_id
      WHERE ple.provider_id = ?
        AND ple.booking_id IS NOT NULL
        AND ple.entry_type IN ('VISIT_CREDIT', 'ADDON_CREDIT', 'PLATFORM_COMMISSION')
      GROUP BY b.id, b.service_name, b.delivery_address, b.completed_by_provider_at, b.completed_by_patient_at, b.created_at
    `;

    const payoutSubSql = `
      SELECT
        CONCAT('payout-', pr.id) AS row_key,
        'PAYOUT' AS item_type,
        NULL AS booking_id,
        pr.id AS payout_request_id,
        CASE WHEN pr.payout_method = 'UPI' THEN 'UPI Withdrawal' ELSE 'Bank Transfer Withdrawal' END AS title,
        NULL AS address,
        pr.requested_at AS event_at,
        0 AS base_amount,
        0 AS addon_amount,
        0 AS commission_amount,
        0 AS commission_rate_pct,
        -pr.amount AS net_amount,
        pr.status AS status,
        pr.payout_method AS payout_method,
        pr.destination_masked AS destination_masked,
        pr.utr_reference AS utr_reference,
        pr.failure_reason AS failure_reason
      FROM provider_payout_requests pr
      WHERE pr.provider_id = ?
    `;

    const ratePct = resolveCommissionRatePct(prov.commission_rate_pct);
    let rows: DbRow[] = [];
    let total = 0;

    if (filter === 'visits') {
      const cnt = await queryOne(
        conn,
        `SELECT COUNT(*) AS cnt FROM (
           SELECT DISTINCT booking_id FROM provider_ledger_entries
           WHERE provider_id = ? AND booking_id IS NOT NULL AND entry_type IN ('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION')
         ) t;`,
        [providerId]
      );
      total = Number(cnt?.cnt || 0);
      rows = await queryAll(
        conn,
        `${visitSubSql} ORDER BY event_at DESC LIMIT ? OFFSET ?;`,
        [ratePct, providerId, safeLimit, safeOffset]
      );
    } else if (filter === 'payouts') {
      const cnt = await queryOne(
        conn,
        'SELECT COUNT(*) AS cnt FROM provider_payout_requests WHERE provider_id = ?;',
        [providerId]
      );
      total = Number(cnt?.cnt || 0);
      rows = await queryAll(
        conn,
        `${payoutSubSql} ORDER BY event_at DESC LIMIT ? OFFSET ?;`,
        [providerId, safeLimit, safeOffset]
      );
    } else {
      const cnt = await queryOne(
        conn,
        `SELECT
           (SELECT COUNT(DISTINCT booking_id) FROM provider_ledger_entries
            WHERE provider_id = ? AND booking_id IS NOT NULL AND entry_type IN ('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION'))
           +
           (SELECT COUNT(*) FROM provider_payout_requests WHERE provider_id = ?) AS cnt;`,
        [providerId, providerId]
      );
      total = Number(cnt?.cnt || 0);
      rows = await queryAll(
        conn,
        `SELECT * FROM (${visitSubSql} UNION ALL ${payoutSubSql}) ledger_union
         ORDER BY event_at DESC
         LIMIT ? OFFSET ?;`,
        [ratePct, providerId, providerId, safeLimit, safeOffset]
      );
    }

    const items = rows.map((r) => {
      const isPayout = r.item_type === 'PAYOUT';
      const baseAmount = round2(num(r.base_amount));
      const addonAmount = round2(num(r.addon_amount));
      const commissionAmount = round2(num(r.commission_amount));
      const netAmount = round2(num(r.net_amount));
      return {
        rowKey: String(r.row_key),
        itemType: isPayout ? 'PAYOUT' : 'VISIT_SETTLEMENT',
        bookingId: r.booking_id ? String(r.booking_id) : null,
        payoutRequestId: r.payout_request_id ? Number(r.payout_request_id) : null,
        title: String(r.title || (isPayout ? 'Payout Withdrawal' : 'Clinical Care Visit')),
        localityAreaName: r.address ? extractLocalityAreaName(r.address) : null,
        eventAt: safeIsoUtc(r.event_at),
        baseAmount,
        addonAmount,
        grossAmount: round2(baseAmount + addonAmount),
        commissionRatePct: round2(num(r.commission_rate_pct)),
        commissionAmount,
        netAmount,
        status: String(r.status || 'AVAILABLE'),
        payoutMethod: r.payout_method || null,
        destinationMasked: r.destination_masked || null,
        utrReference: r.utr_reference || null,
        failureReason: r.failure_reason || null,
      };
    });

    return {
      success: true,
      filter,
      items,
      pagination: {
        limit: safeLimit,
        offset: safeOffset,
        total,
        hasMore: safeOffset + items.length < total,
      },
    };
  });
}

export async function requestProviderPayout(
  providerOrUserId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const amountRaw = Number(payload.amount);
  if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
    throw new HttpError(400, 'Enter a valid positive withdrawal amount.');
  }
  const amount = round2(amountRaw);
  if (amount < MIN_PAYOUT_AMOUNT_INR) {
    throw new HttpError(
      400,
      `Minimum withdrawal amount is ₹${MIN_PAYOUT_AMOUNT_INR.toFixed(0)}.`
    );
  }

  const reqMethod = String(payload.payoutMethod || payload.payout_method || '')
    .trim()
    .toUpperCase();

  return withTransaction(async (conn) => {
    const prov = await resolveProviderRow(conn, providerOrUserId);
    if (!prov) throw new HttpError(404, 'Provider profile not found.');
    const providerId = String(prov.id);

    await syncCompletedVisitsToLedgerInConn(conn, providerId);

    // Lock ledger & existing payout rows during withdrawal check to prevent double-spend races
    await queryAll(
      conn,
      'SELECT id FROM provider_ledger_entries WHERE provider_id = ? FOR UPDATE;',
      [providerId]
    );
    await queryAll(
      conn,
      'SELECT id FROM provider_payout_requests WHERE provider_id = ? FOR UPDATE;',
      [providerId]
    );

    const bankRow = await queryOne(
      conn,
      `SELECT id, account_holder_name, bank_name, account_number_masked, ifsc_code, upi_id,
              penny_drop_status, verification_status
       FROM provider_bank_accounts
       WHERE provider_id = ?
       LIMIT 1 FOR UPDATE;`,
      [providerId]
    );

    const hasBank = Boolean(bankRow?.account_number_masked && bankRow?.ifsc_code);
    const hasUpi = Boolean(bankRow?.upi_id && String(bankRow.upi_id).trim());
    if (!bankRow || (!hasBank && !hasUpi)) {
      throw new HttpError(
        400,
        'Add your Bank Account or UPI ID under My Profile -> Bank & Tax Details before requesting a payout.'
      );
    }

    let chosenMethod: 'UPI' | 'BANK_TRANSFER';
    if (reqMethod === 'UPI') {
      if (!hasUpi) {
        throw new HttpError(400, 'No UPI ID is saved on your payout profile.');
      }
      chosenMethod = 'UPI';
    } else if (reqMethod === 'BANK_TRANSFER' || reqMethod === 'BANK' || reqMethod === 'DIRECT_DEPOSIT') {
      if (!hasBank) {
        throw new HttpError(400, 'No Bank Account is saved on your payout profile.');
      }
      chosenMethod = 'BANK_TRANSFER';
    } else {
      chosenMethod = hasBank ? 'BANK_TRANSFER' : 'UPI';
    }

    const destinationMasked =
      chosenMethod === 'UPI'
        ? `UPI · ${String(bankRow.upi_id).trim()}`
        : `${bankRow.bank_name ? `${bankRow.bank_name} ` : ''}${bankRow.account_number_masked} (${bankRow.ifsc_code})`;

    const commissionRatePct = resolveCommissionRatePct(prov.commission_rate_pct);
    const balances = await computeBalancesInConn(conn, providerId, commissionRatePct);
    if (amount > balances.availableBalance) {
      throw new HttpError(
        400,
        `Requested amount (₹${amount.toFixed(2)}) exceeds available wallet balance (₹${balances.availableBalance.toFixed(2)}).`
      );
    }

    const [insertRes]: any = await conn.query(
      `INSERT INTO provider_payout_requests
         (provider_id, amount, payout_method, destination_masked, status, requested_at)
       VALUES (?, ?, ?, ?, 'REQUESTED', NOW());`,
      [providerId, amount, chosenMethod, destinationMasked]
    );

    const payoutRequestId = Number(insertRes?.insertId || 0);
    await executeStmt(
      conn,
      `INSERT INTO provider_ledger_entries
         (provider_id, booking_id, payout_request_id, entry_type, gross_amount, commission_rate_pct, net_amount, settlement_status, description, created_at)
       VALUES (?, NULL, ?, 'PAYOUT_DEBIT', ?, 0.00, ?, 'PENDING', ?, NOW());`,
      [
        providerId,
        payoutRequestId,
        amount,
        -amount,
        `${chosenMethod === 'UPI' ? 'UPI' : 'Bank'} payout request to ${destinationMasked}`,
      ]
    );

    const createdPayout = await queryOne(
      conn,
      'SELECT * FROM provider_payout_requests WHERE id = ? LIMIT 1;',
      [payoutRequestId]
    );
    const updatedBalances = await computeBalancesInConn(conn, providerId, commissionRatePct);

    return {
      success: true,
      payout: {
        id: payoutRequestId,
        providerId,
        amount,
        payoutMethod: chosenMethod,
        destinationMasked,
        status: createdPayout?.status || 'REQUESTED',
        utrReference: createdPayout?.utr_reference || null,
        requestedAt: safeIsoUtc(createdPayout?.requested_at),
      },
      summary: updatedBalances,
    };
  });
}
