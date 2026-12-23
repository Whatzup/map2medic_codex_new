import {ageFromDob, dateOnly} from '../../shared/demographics.ts';
import {eligibleForServices} from './eligibility.ts';
import {notify, enqueueSafety} from './notificationService.ts';
import { base36Now } from '../algorithms.ts';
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
import { ensureAdminSchema } from './adminSchema.ts';
import { HttpError } from './adminAuth.ts';
import { getSingleBooking } from './bookingService.ts';
import { extractDoctorAndNotes, extractFileUrlAndName } from './catalogService.ts';
import { formatVitalsRow } from './dispatchService.ts';
import { resolveProviderRow } from './providerComplianceService.ts';

function computeAgeFromDob(value: unknown): number | null { return ageFromDob(dateOnly(value)); }

const BRIEFING_ALLOWED_STATUSES = new Set([
  'accepted',
  'assigned',
  'confirmed',
  'enroute',
  'en_route',
  'on_the_way',
  'arrived',
  'arriving',
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
  'completed',
]);

const ADDON_ALLOWED_STATUSES = new Set([
  'arrived',
  'arriving',
  'in_progress',
  'service_started',
]);

const BASE_KIT_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'ppe_gloves_mask', label: 'Sterile Nitrile Gloves & Surgical Mask' },
  { key: 'sterile_swabs', label: 'Alcohol Prep Swabs & Sterile Gauze' },
  { key: 'sealed_syringes', label: 'Factory-Sealed Disposable Syringes' },
  { key: 'sharps_container', label: 'Biohazard Sharps Disposal Container' },
];

function buildKitItemsForBooking(booking: DbRow): Array<{ key: string; label: string }> {
  const items = [...BASE_KIT_ITEMS];
  const serviceText = [
    String(booking.service_name || ''),
    String(booking.category || ''),
    String(booking.booking_items || ''),
  ]
    .join(' ')
    .toLowerCase();

  if (
    /iv|infusion|drip|cannula|blood|phlebotomy|venipuncture|hydration|injection|vaccine/.test(
      serviceText
    )
  ) {
    items.splice(3, 0, {
      key: 'cannula_iv_set',
      label: 'Sterile IV Cannula, Vacutainer & Tourniquet Set',
    });
  } else if (/wound|dressing|suture|stitch|ulcer|catheter/.test(serviceText)) {
    items.splice(3, 0, {
      key: 'sterile_dressing_pack',
      label: 'Sealed Sterile Dressing & Forceps Pack',
    });
  } else {
    items.splice(3, 0, {
      key: 'calibrated_vitals_kit',
      label: 'Calibrated BP Cuff, Pulse Oximeter & Thermometer',
    });
  }
  return items;
}

async function resolveProviderIdForActor(
  conn: DbConnection,
  actorId: string,
  role: string,
  bookingProviderId?: string | null
): Promise<string> {
  if (role === 'admin' && bookingProviderId) {
    return String(bookingProviderId);
  }
  const prov = await resolveProviderRow(conn, actorId);
  if (prov?.id) return String(prov.id);
  if (role === 'admin') return bookingProviderId ? String(bookingProviderId) : actorId;
  throw new HttpError(403, 'Provider profile not found for authenticated user.');
}

async function assertBookingOwnedByProvider(
  conn: DbConnection,
  bookingId: string,
  actorId: string,
  role: string
): Promise<{ booking: DbRow; providerId: string }> {
  const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [bookingId]);
  if (!booking) {
    throw new HttpError(404, `Booking #${bookingId} not found.`);
  }
  const providerId = await resolveProviderIdForActor(
    conn,
    actorId,
    role,
    booking.provider_id ? String(booking.provider_id) : null
  );
  if (role !== 'admin') {
    if (!booking.provider_id || String(booking.provider_id) !== providerId) {
      throw new HttpError(403, 'You are not assigned to this visit.');
    }
  }
  return { booking, providerId };
}

async function assertBookingOwnedByPatient(
  conn: DbConnection,
  bookingId: string,
  actorUid: string,
  role: string
): Promise<DbRow> {
  const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? LIMIT 1;', [bookingId]);
  if (!booking) {
    throw new HttpError(404, `Booking #${bookingId} not found.`);
  }
  if (role === 'admin') return booking;

  const patId = booking.patient_id ? String(booking.patient_id) : '';
  const famId = booking.family_member_id ? String(booking.family_member_id) : '';
  if (patId === actorUid || famId === actorUid) return booking;

  const patOwner = await queryOne(
    conn,
    `SELECT id FROM patients WHERE (id = ? OR id = ?) AND (user_id = ? OR id = ?) LIMIT 1;`,
    [patId || '__none__', famId || '__none__', actorUid, actorUid]
  );
  if (!patOwner) {
    throw new HttpError(403, 'Access denied for this booking.');
  }
  return booking;
}

async function ensureKitChecklistRows(
  conn: DbConnection,
  booking: DbRow,
  providerId: string
): Promise<DbRow[]> {
  const existing = await queryAll(
    conn,
    `SELECT id, booking_id, provider_id, item_key, item_label, is_confirmed, confirmed_at
     FROM booking_kit_checks
     WHERE booking_id = ?
     ORDER BY id ASC;`,
    [booking.id]
  );
  if (existing.length > 0) return existing;

  const template = buildKitItemsForBooking(booking);
  for (const item of template) {
    await executeStmt(
      conn,
      `INSERT IGNORE INTO booking_kit_checks
         (booking_id, provider_id, item_key, item_label, is_confirmed, confirmed_at)
       VALUES (?, ?, ?, ?, 0, NULL);`,
      [booking.id, providerId, item.key, item.label]
    );
  }

  return queryAll(
    conn,
    `SELECT id, booking_id, provider_id, item_key, item_label, is_confirmed, confirmed_at
     FROM booking_kit_checks
     WHERE booking_id = ?
     ORDER BY id ASC;`,
    [booking.id]
  );
}

function formatKitChecklist(rows: DbRow[]) {
  return rows.map((r) => ({
    id: Number(r.id),
    bookingId: String(r.booking_id),
    providerId: String(r.provider_id),
    itemKey: String(r.item_key),
    itemLabel: String(r.item_label),
    isConfirmed: Boolean(r.is_confirmed),
    confirmedAt: safeIsoUtc(r.confirmed_at),
  }));
}

function formatAddonRow(r: DbRow) {
  return {
    id: Number(r.id),
    bookingId: String(r.booking_id),
    requestedByProviderId: String(r.requested_by_provider_id),
    serviceId: String(r.service_id),
    serviceName: String(r.service_name_snapshot),
    quantity: Number(r.quantity || 1),
    unitPrice: num(r.unit_price),
    totalPrice: num(r.total_price),
    clinicalReason: r.clinical_reason ? String(r.clinical_reason) : '',
    status: String(r.status || 'PENDING_PATIENT'),
    respondedAt: safeIsoUtc(r.responded_at),
    createdAt: safeIsoUtc(r.created_at),
  };
}

function formatEscalationRow(r: DbRow) {
  return {
    id: Number(r.id),
    bookingId: String(r.booking_id),
    providerId: String(r.provider_id),
    escalationType: String(r.escalation_type),
    severity: String(r.severity || 'URGENT'),
    vitalsSnapshot: safeJsonParse(r.vitals_snapshot_json),
    providerNote: r.provider_note ? String(r.provider_note) : '',
    latitude: r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null,
    longitude: r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null,
    status: String(r.status || 'OPEN'),
    assignedAdminOrDoctor: r.assigned_admin_or_doctor ? String(r.assigned_admin_or_doctor) : null,
    resolvedAt: safeIsoUtc(r.resolved_at),
    createdAt: safeIsoUtc(r.created_at),
  };
}

async function resolveNotificationUid(
  conn: DbConnection,
  entityId: string | null | undefined,
  kind: 'patient' | 'provider'
): Promise<string | null> {
  if (!entityId) return null;
  if (kind === 'provider') {
    const r = await queryOne(conn, 'SELECT user_id FROM providers WHERE id = ? LIMIT 1;', [
      entityId,
    ]);
    return r?.user_id ? String(r.user_id) : String(entityId);
  }
  const r = await queryOne(conn, 'SELECT user_id FROM patients WHERE id = ? LIMIT 1;', [entityId]);
  return r?.user_id ? String(r.user_id) : String(entityId);
}

export async function getProviderVisitBriefing(
  bookingId: string,
  actorId: string,
  role: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    const { booking, providerId } = await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    const statusLower = String(booking.status || '').toLowerCase();
    if (!BRIEFING_ALLOWED_STATUSES.has(statusLower)) {
      throw new HttpError(
        409,
        'Clinical briefing unlocks once the visit is accepted.'
      );
    }

    // Strict member scoping: family_member_id if booked for family member, otherwise booking.patient_id
    const scopedMemberId = booking.family_member_id
      ? String(booking.family_member_id)
      : booking.patient_id
      ? String(booking.patient_id)
      : null;

    let memberRow: DbRow | null = null;
    if (scopedMemberId) {
      memberRow = await queryOne(
        conn,
        `SELECT p.*, u.name AS user_name
         FROM patients p
         LEFT JOIN users u ON p.user_id = u.uid
         WHERE p.id = ?
         LIMIT 1;`,
        [scopedMemberId]
      );
    }

    const allergiesRows = scopedMemberId
      ? await queryAll(
          conn,
          'SELECT allergen FROM patient_allergies WHERE patient_id = ? ORDER BY id ASC;',
          [scopedMemberId]
        )
      : [];
    const allergies = allergiesRows
      .map((r) => String(r.allergen || '').trim())
      .filter(Boolean);

    const medicalConditions: string[] = [];
    if (memberRow?.recently_discharged && String(memberRow.recently_discharged).trim()) {
      medicalConditions.push(`Recently Discharged: ${String(memberRow.recently_discharged).trim()}`);
    }
    if (memberRow?.mobility_status && String(memberRow.mobility_status).trim()) {
      medicalConditions.push(`Mobility: ${String(memberRow.mobility_status).trim()}`);
    }
    if (memberRow?.medical_notes && String(memberRow.medical_notes).trim()) {
      for (const part of String(memberRow.medical_notes).split(/[;\n]+/)) {
        const cleaned = part.trim();
        if (cleaned) medicalConditions.push(cleaned);
      }
    }
    if (booking.intake_intent && String(booking.intake_intent).trim()) {
      medicalConditions.push(`Intake: ${String(booking.intake_intent).trim()}`);
    }

    // Strict member-scoped prescriptions (never leak other family members' Rx)
    const rxRows = scopedMemberId
      ? await queryAll(
          conn,
          `SELECT id, booking_id, patient_id, medication_name, dosage, frequency, instructions,
                  file_url, file_name, duration_days, issued_at
           FROM prescriptions
           WHERE patient_id = ? AND booking_id = ?
           ORDER BY issued_at DESC
           LIMIT 20;`,
          [scopedMemberId, bookingId]
        )
      : await queryAll(
          conn,
          `SELECT id, booking_id, patient_id, medication_name, dosage, frequency, instructions,
                  file_url, file_name, duration_days, issued_at
           FROM prescriptions
           WHERE booking_id = ?
           ORDER BY issued_at DESC
           LIMIT 20;`,
          [bookingId]
        );

    const uploadedPrescriptions = rxRows
      .filter((rx) => !scopedMemberId || !rx.patient_id || String(rx.patient_id) === scopedMemberId)
      .map((rx) => {
        const [doctor, notes] = extractDoctorAndNotes(rx.instructions, null);
        const [rawUrl, rawName] = extractFileUrlAndName(notes);
        return {
          id: String(rx.id),
          bookingId: rx.booking_id ? String(rx.booking_id) : null,
          fileUrl: (rx.file_url||rawUrl)?'/api/bookings/'+encodeURIComponent(bookingId)+'/prescriptions/'+encodeURIComponent(String(rx.id))+'/file':null,
          fileName: rx.file_name || rawName || rx.medication_name || 'Prescription',
          medicationName: String(rx.medication_name || 'Clinical Prescription'),
          dosage: String(rx.dosage || 'As directed'),
          doctor,
          issuedAt: safeIsoUtc(rx.issued_at),
        };
      });

    const ecPhone = memberRow?.emergency_contact_phone
      ? String(memberRow.emergency_contact_phone).trim()
      : '';
    const ecName = memberRow?.emergency_contact_name
      ? String(memberRow.emergency_contact_name).trim()
      : '';
    const ecRel = memberRow?.emergency_contact_relationship
      ? String(memberRow.emergency_contact_relationship).trim()
      : '';

    const emergencyContact =
      ecPhone || ecName
        ? {
            name: ecName || 'Emergency Contact',
            relationship: ecRel || 'Next of Kin',
            phone: ecPhone,
          }
        : null;

    const parsedItems = safeJsonParse(booking.booking_items);
    const orderedServices = Array.isArray(parsedItems) && parsedItems.length > 0
      ? parsedItems.map((it: any) => ({
          serviceId: String(it.serviceId || it.id || ''),
          name: String(it.title || it.serviceName || it.name || booking.service_name || 'Service'),
          quantity: Math.max(1, Number(it.quantity || 1) || 1),
          price: num(it.price ?? it.unitPrice ?? 0),
        }))
      : [
          {
            serviceId: '',
            name: String(booking.service_name || 'Healthcare Visit'),
            quantity: 1,
            price: num(booking.subtotal || booking.total_amount),
          },
        ];

    const kitRows = await ensureKitChecklistRows(conn, booking, providerId);
    const kitChecklist = formatKitChecklist(kitRows);
    const confirmedCount = kitChecklist.filter((k) => k.isConfirmed).length;

    const isSelf =
      !memberRow ||
      Boolean(memberRow.is_primary_profile) ||
      String(memberRow.relationship_to_user || 'self').toLowerCase() === 'self';

    const dobRaw = memberRow?.date_of_birth;
    const relRaw = String(memberRow?.relationship_to_user || 'self');
    const relationshipLabel = isSelf
      ? 'Self'
      : relRaw.charAt(0).toUpperCase() + relRaw.slice(1);

    return {
      success: true,
      bookingId: String(booking.id),
      scopedMemberId,
      patientDisplayName:
        memberRow?.patient_full_name || booking.patient_name || memberRow?.user_name || 'Patient',
      age: dobRaw ? computeAgeFromDob(dobRaw) : memberRow?.age_years == null ? null : Number(memberRow.age_years),
      gender: memberRow?.gender || null,
      bloodGroup: memberRow?.blood_group || null,
      relationshipLabel,
      allergies,
      medicalConditions,
      uploadedPrescriptions,
      emergencyContact,
      orderedServices,
      kitChecklist,
      kitConfirmedCount: confirmedCount,
      kitTotalCount: kitChecklist.length,
    };
  });
}

export async function toggleKitChecklistItem(
  bookingId: string,
  itemKey: string,
  actorId: string,
  role: string,
  explicitConfirmed?: boolean
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const { booking, providerId } = await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    await ensureKitChecklistRows(conn, booking, providerId);

    const existing = await queryOne(
      conn,
      `SELECT id, is_confirmed FROM booking_kit_checks
       WHERE booking_id = ? AND item_key = ?
       LIMIT 1;`,
      [bookingId, itemKey]
    );
    if (!existing) {
      throw new HttpError(404, `Sterile kit item '${itemKey}' not found for this visit.`);
    }

    const nextConfirmed =
      typeof explicitConfirmed === 'boolean' ? explicitConfirmed : !Boolean(existing.is_confirmed);

    await executeStmt(
      conn,
      `UPDATE booking_kit_checks
       SET is_confirmed = ?,
           confirmed_at = CASE WHEN ? = 1 THEN NOW() ELSE NULL END
       WHERE booking_id = ? AND item_key = ?;`,
      [nextConfirmed ? 1 : 0, nextConfirmed ? 1 : 0, bookingId, itemKey]
    );

    const allRows = await queryAll(
      conn,
      `SELECT id, booking_id, provider_id, item_key, item_label, is_confirmed, confirmed_at
       FROM booking_kit_checks
       WHERE booking_id = ?
       ORDER BY id ASC;`,
      [bookingId]
    );
    const kitChecklist = formatKitChecklist(allRows);
    const updatedItem = kitChecklist.find((k) => k.itemKey === itemKey) || null;
    const confirmedCount = kitChecklist.filter((k) => k.isConfirmed).length;

    return {
      success: true,
      bookingId,
      item: updatedItem,
      kitChecklist,
      confirmedCount,
      totalCount: kitChecklist.length,
    };
  });
}

export async function getAddonCatalog(bookingId?: string | null): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT s.id, s.name, s.layman_title, s.layman_subtitle, s.price, s.duration,
              s.service_type, s.requires_prescription, s.is_price_on_request,
              sc.category_code, sc.sub_category_name
       FROM service_pricing s
       JOIN service_categories sc ON s.category_id = sc.id
       WHERE COALESCE(s.is_price_on_request, 0) = 0
         AND s.price > 0
       ORDER BY s.popular DESC, sc.id ASC, s.name ASC;`
    );

    return {
      success: true,
      bookingId: bookingId || null,
      services: rows.map((r) => ({
        id: String(r.id),
        name: String(r.layman_title || r.name),
        clinicalName: String(r.name),
        subtitle: String(r.layman_subtitle || r.sub_category_name || ''),
        categoryCode: String(r.category_code || ''),
        subCategoryName: String(r.sub_category_name || ''),
        price: num(r.price),
        duration: String(r.duration || '20 mins'),
        serviceType: String(r.service_type || 'Home Care'),
        requiresPrescription: Boolean(r.requires_prescription),
      })),
    };
  });
}

async function validateAddon(conn:DbConnection,booking:DbRow,serviceId:string) {
  if(!ADDON_ALLOWED_STATUSES.has(String(booking.status).toLowerCase()) || !booking.provider_id)
    throw new HttpError(409,'Visit no longer accepts add-ons');
  const svc=await queryOne(conn,`SELECT id,name,layman_title,price,is_price_on_request,requires_prescription
    FROM service_pricing WHERE id=? FOR UPDATE`,[serviceId]);
  if(!svc) throw new HttpError(404,'Unknown service');
  if(Number(svc.is_price_on_request) || num(svc.price)<=0) throw new HttpError(409,'A fixed price is required');
  if(Number(svc.requires_prescription) && !await queryOne(conn,
    "SELECT id FROM prescriptions WHERE booking_id=? AND patient_id=? AND NULLIF(TRIM(file_url),'') IS NOT NULL LIMIT 1 FOR UPDATE",
    [booking.id,booking.patient_id])) throw new HttpError(409,'Prescription required for this patient');
  if(!await eligibleForServices(conn,booking.provider_id,[serviceId]))
    throw new HttpError(409,'Provider is not qualified for this service');
  return svc;
}

export async function requestBookingAddon(
  bookingId: string,
  actorId: string,
  role: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const serviceId = String(payload.serviceId || payload.service_id || '').trim();
  const quantity = Math.max(1, Math.min(20, Number.parseInt(String(payload.quantity || 1), 10) || 1));
  const clinicalReason = String(
    payload.clinicalReason || payload.clinical_reason || payload.reason || ''
  )
    .trim()
    .slice(0, 255);

  if (!serviceId) {
    throw new HttpError(400, 'serviceId is required.');
  }

  let patientUid: string | null = null;
  let patId: string | null = null;
  let provId = '';

  const addon = await withTransaction(async (conn) => {
    await queryOne(conn,'SELECT id FROM bookings WHERE id=? FOR UPDATE',[bookingId]);
    const { booking, providerId } = await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    provId = providerId;
    patId = booking.patient_id ? String(booking.patient_id) : null;

    const svc=await validateAddon(conn,booking,serviceId);
    const unitPrice = Number(num(svc.price).toFixed(2));
    if (unitPrice <= 0) {
      throw new HttpError(400, 'Selected service does not have a valid fixed add-on price.');
    }
    const totalPrice = Number((unitPrice * quantity).toFixed(2));
    const snapshotName = String(svc.layman_title || svc.name).slice(0, 160);

    const [insertRes] = await conn.execute<any>(
      `INSERT INTO booking_addon_requests
         (booking_id, requested_by_provider_id, service_id, service_name_snapshot,
          quantity, unit_price, total_price, clinical_reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PATIENT', NOW());`,
      [
        bookingId,
        providerId,
        serviceId,
        snapshotName,
        quantity,
        unitPrice,
        totalPrice,
        clinicalReason || null,
      ]
    );
    const addonId = Number(insertRes?.insertId);
    const createdRow = await queryOne(
      conn,
      'SELECT * FROM booking_addon_requests WHERE id = ? LIMIT 1;',
      [addonId]
    );

    patientUid = await resolveNotificationUid(conn, patId, 'patient');
    if (patientUid) {
      await notify(conn,
          patientUid,
          'Add-On Service Request',
          `${snapshotName} (₹${totalPrice}) recommended by your clinician. Tap to review and approve.`,
          'addon_requested',
      );
    }

    return formatAddonRow(createdRow!);
  });

  emitRealtimeEvent('addon_requested', {
    bookingId,
    patientId: patId,
    providerId: provId,
    addon,
  });

  return { success: true, addon };
}

export async function getBookingAddons(
  bookingId: string,
  actorId: string,
  role: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    const normRole = (role || '').toLowerCase();
    let booking: DbRow;
    if (normRole === 'provider') {
      ({ booking } = await assertBookingOwnedByProvider(conn, bookingId, actorId, normRole));
    } else {
      booking = await assertBookingOwnedByPatient(conn, bookingId, actorId, normRole);
    }

    const rows = await queryAll(
      conn,
      `SELECT * FROM booking_addon_requests
       WHERE booking_id = ?
       ORDER BY created_at DESC, id DESC;`,
      [bookingId]
    );
    const baseTotalAmount = num(booking.total_amount);
    const addonTotalAmount = num(booking.addon_total_amount);
    const finalTotalAmount =
      booking.final_total_amount !== null && booking.final_total_amount !== undefined
        ? num(booking.final_total_amount)
        : baseTotalAmount + addonTotalAmount;

    return {
      success: true,
      bookingId,
      baseTotalAmount,
      addonTotalAmount,
      finalTotalAmount,
      addons: rows.map(formatAddonRow),
    };
  });
}

export async function respondToBookingAddon(
  bookingId: string,
  addonId: number,
  actorId: string,
  role: string,
  decisionRaw: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const decision = String(decisionRaw || '').trim().toUpperCase();
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    throw new HttpError(400, "decision must be 'APPROVED' or 'REJECTED'.");
  }

  let providerId: string | null = null;
  let patientId: string | null = null;

  const txRes = await withTransaction(async (conn) => {
    await queryOne(conn,'SELECT id FROM bookings WHERE id=? FOR UPDATE',[bookingId]);
    const booking = await assertBookingOwnedByPatient(conn, bookingId, actorId, role);
    providerId = booking.provider_id ? String(booking.provider_id) : null;
    patientId = booking.patient_id ? String(booking.patient_id) : null;

    const addonRow = await queryOne(
      conn,
      `SELECT * FROM booking_addon_requests
       WHERE id = ? AND booking_id = ?
       FOR UPDATE;`,
      [addonId, bookingId]
    );
    if (!addonRow) {
      throw new HttpError(404, `Add-on request #${addonId} not found.`);
    }
    if (String(addonRow.status || '').toUpperCase() !== 'PENDING_PATIENT') {
      throw new HttpError(
        409,
        `Add-on request is already ${String(addonRow.status || '').toLowerCase()}.`
      );
    }

    if (!ADDON_ALLOWED_STATUSES.has(String(booking.status).toLowerCase()) ||
        booking.provider_id!==addonRow.requested_by_provider_id)
      throw new HttpError(409,'Visit no longer accepts this request');
    if(decision==='APPROVED') {
      if(role!=='patient') throw new HttpError(403,'Patient approval required');
      await validateAddon(conn,booking,addonRow.service_id);
    }

    await executeStmt(
      conn,
      `UPDATE booking_addon_requests
       SET status = ?, responded_at = NOW()
       WHERE id = ?;`,
      [decision, addonId]
    );

    const sumRow = await queryOne(
      conn,
      `SELECT COALESCE(SUM(total_price), 0) AS approved_sum
       FROM booking_addon_requests
       WHERE booking_id = ? AND status = 'APPROVED';`,
      [bookingId]
    );
    const addonTotalAmount = Number(num(sumRow?.approved_sum).toFixed(2));
    const baseTotalAmount = Number(num(booking.total_amount).toFixed(2));
    const finalTotalAmount = Number((baseTotalAmount + addonTotalAmount).toFixed(2));

    await executeStmt(
      conn,
      `UPDATE bookings
       SET addon_total_amount = ?,
           final_total_amount = ?
       WHERE id = ?;`,
      [addonTotalAmount, finalTotalAmount, bookingId]
    );

    const provUid = await resolveNotificationUid(conn, providerId, 'provider');
    if (provUid) {
      await notify(conn,
          provUid,
          decision === 'APPROVED' ? 'Add-On Approved by Patient' : 'Add-On Declined by Patient',
          `${addonRow.service_name_snapshot} (₹${num(addonRow.total_price)}) was ${
            decision === 'APPROVED' ? 'approved and added to the visit bill' : 'declined'
          }.`,
          'addon_responded',
      );
    }

    const updatedRow = await queryOne(
      conn,
      'SELECT * FROM booking_addon_requests WHERE id = ? LIMIT 1;',
      [addonId]
    );

    return {
      addon: formatAddonRow(updatedRow!),
      baseTotalAmount,
      addonTotalAmount,
      finalTotalAmount,
    };
  });

  const updatedBooking = await getSingleBooking(bookingId);
  emitRealtimeEvent('addon_responded', {
    bookingId,
    patientId,
    providerId,
    decision,
    addon: txRes.addon,
    baseTotalAmount: txRes.baseTotalAmount,
    addonTotalAmount: txRes.addonTotalAmount,
    finalTotalAmount: txRes.finalTotalAmount,
    booking: updatedBooking,
  });
  emitRealtimeEvent('booking_status_updated', {
    bookingId,
    patientId,
    providerId,
    bookingStatus: updatedBooking?.status || 'in_progress',
    booking: updatedBooking,
  });

  return {
    success: true,
    ...txRes,
    booking: updatedBooking,
  };
}

export async function escalateVisitToDoctor(
  bookingId: string,
  actorId: string,
  role: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const rawSeverity = String(payload.severity || 'URGENT').trim().toUpperCase();
  const severity: 'ROUTINE' | 'URGENT' | 'CRITICAL' =
    rawSeverity === 'ROUTINE' || rawSeverity === 'CRITICAL' ? rawSeverity : 'URGENT';
  const note = String(payload.note || payload.providerNote || '').trim();

  let provId = '';
  let patId: string | null = null;

  const escalation = await withTransaction(async (conn) => {
    const { booking, providerId } = await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    provId = providerId;
    patId = booking.patient_id ? String(booking.patient_id) : null;

    let vitalsSnapshot = payload.currentVitals || payload.current_vitals || null;
    if (!vitalsSnapshot || typeof vitalsSnapshot !== 'object') {
      const latestVitals = await queryOne(
        conn,
        `SELECT * FROM patient_vitals_history
         WHERE booking_id = ?
         ORDER BY recorded_at DESC
         LIMIT 1;`,
        [bookingId]
      );
      vitalsSnapshot = latestVitals ? formatVitalsRow(latestVitals) : null;
    }

    const [insRes] = await conn.execute<any>(
      `INSERT INTO visit_escalations
         (booking_id, provider_id, escalation_type, severity, vitals_snapshot_json,
          provider_note, status, created_at)
       VALUES (?, ?, 'DOCTOR_CONSULT', ?, ?, ?, 'OPEN', NOW());`,
      [
        bookingId,
        providerId,
        severity,
        vitalsSnapshot ? JSON.stringify(vitalsSnapshot) : null,
        note || null,
      ]
    );
    const escId = Number(insRes?.insertId);
    const createdRow = await queryOne(
      conn,
      'SELECT * FROM visit_escalations WHERE id = ? LIMIT 1;',
      [escId]
    );

    await enqueueSafety(conn, escId);
    return formatEscalationRow(createdRow!);
  });

  emitRealtimeEvent('visit_escalation_created', {
    bookingId,
    patientId: patId,
    providerId: provId,
    escalation: {id:escalation.id,status:escalation.status},
  });

  return {
    success: true,
    escalation,
    helplineNumber: configuredHelpline(),
  };
}

export async function triggerLoneWorkerSos(
  bookingId: string,
  actorId: string,
  role: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const latRaw = payload.latitude ?? payload.lat;
  const lngRaw = payload.longitude ?? payload.lng;
  const lat =
    latRaw !== null && latRaw !== undefined && Number.isFinite(Number(latRaw))
      ? Number(Number(latRaw).toFixed(7))
      : null;
  const lng =
    lngRaw !== null && lngRaw !== undefined && Number.isFinite(Number(lngRaw))
      ? Number(Number(lngRaw).toFixed(7))
      : null;
  const note = String(payload.note || payload.providerNote || 'Lone-Worker SOS Alert triggered from active visit').trim();

  let provId = '';
  let patId: string | null = null;

  const escalation = await withTransaction(async (conn) => {
    const { booking, providerId } = await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    provId = providerId;
    patId = booking.patient_id ? String(booking.patient_id) : null;

    const latestVitals = await queryOne(
      conn,
      `SELECT * FROM patient_vitals_history
       WHERE booking_id = ?
       ORDER BY recorded_at DESC
       LIMIT 1;`,
      [bookingId]
    );
    const vitalsSnapshot = latestVitals ? formatVitalsRow(latestVitals) : null;

    const [insRes] = await conn.execute<any>(
      `INSERT INTO visit_escalations
         (booking_id, provider_id, escalation_type, severity, vitals_snapshot_json,
          provider_note, latitude, longitude, status, created_at)
       VALUES (?, ?, 'LONE_WORKER_SOS', 'CRITICAL', ?, ?, ?, ?, 'OPEN', NOW());`,
      [
        bookingId,
        providerId,
        vitalsSnapshot ? JSON.stringify(vitalsSnapshot) : null,
        note,
        lat,
        lng,
      ]
    );
    const escId = Number(insRes?.insertId);
    const createdRow = await queryOne(
      conn,
      'SELECT * FROM visit_escalations WHERE id = ? LIMIT 1;',
      [escId]
    );

    await enqueueSafety(conn, escId);
    return formatEscalationRow(createdRow!);
  });

  emitRealtimeEvent('lone_worker_sos', {
    bookingId,
    patientId: patId,
    providerId: provId,
    escalation: {id:escalation.id,status:escalation.status},
  });

  return {
    success: true,
    escalation,
    helplineNumber: configuredHelpline(),
  };
}

export async function getVisitEscalations(
  bookingId: string,
  actorId: string,
  role: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withConnection(async (conn) => {
    await assertBookingOwnedByProvider(conn, bookingId, actorId, role);
    const rows = await queryAll(
      conn,
      `SELECT * FROM visit_escalations
       WHERE booking_id = ?
       ORDER BY created_at DESC, id DESC;`,
      [bookingId]
    );
    return {
      success: true,
      bookingId,
      escalations: rows.map(formatEscalationRow),
    };
  });
}

function configuredHelpline() {
  const number=process.env.CLINICAL_HELPLINE_NUMBER?.trim() || '';
  return /^\+?[0-9][0-9 -]{5,20}$/.test(number) ? number : null;
}
