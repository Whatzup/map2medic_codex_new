import {dateOnly, ageFromDob, familyRelationship, relationshipGender, validatedDob, validatedAge} from '../../shared/demographics.ts';
import {base36Now,normalizeLast10Digits,randomInt} from '../algorithms.ts';
import {executeStmt,num,queryAll,queryOne,withConnection,withTransaction,type DbConnection,type DbRow} from '../db.ts';
import {ensureAuthSchema} from './authSchema.ts';
import {ensureAdminSchema} from './adminSchema.ts';
import {normalizePhoneOptional} from '../utils/authHelpers.ts';
import {parseCoord} from './identityRules.ts';
function safeIsoUtc(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  const s = String(val).trim();
  if (!s) return null;
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'));
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

function computeAgeFromDob(dob: string | null): number | null { return ageFromDob(dob); }

async function lockFamilyAccount(conn: DbConnection, uid: string) {
  if (!await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? FOR UPDATE', [uid])) throw new Error('Account user not found.');
}
async function assertUniqueParent(conn: DbConnection, uid: string, relationship: string, memberId = '') {
  if (!['father', 'mother'].includes(relationship)) return;
  const duplicate = await queryOne(conn, `SELECT id FROM patients WHERE user_id = ? AND id <> ?
    AND is_primary_profile = 0 AND LOWER(TRIM(relationship_to_user)) = ? LIMIT 1 FOR UPDATE`, [uid, memberId, relationship]);
  if (duplicate) throw Object.assign(new Error(`A ${relationship === 'father' ? 'Father' : 'Mother'} profile already exists. Edit the existing profile instead.`), {statusCode: 409, code: 'FAMILY_RELATIONSHIP_EXISTS'});
}

async function fetchVisitMedicalHistory(
  conn: DbConnection,
  patientRecordId: string
): Promise<Record<string, any>[]> {
  const rows = await queryAll(
    conn,
    `SELECT b.id AS booking_id,
            b.service_name,
            b.scheduled_date,
            b.created_at,
            b.medical_notes,
            b.provider_name,
            b.status,
            vh.id AS vitals_id,
            vh.blood_pressure_sys,
            vh.blood_pressure_dia,
            vh.heart_rate,
            vh.temperature_c,
            vh.spo2,
            vh.glucose_mg_dl,
            vh.notes AS vitals_notes,
            vh.recorded_at
     FROM bookings b
     LEFT JOIN patient_vitals_history vh ON vh.booking_id = b.id
     WHERE b.patient_id = ?
       AND (
         (b.medical_notes IS NOT NULL AND TRIM(b.medical_notes) <> '')
         OR vh.id IS NOT NULL
       )
     ORDER BY COALESCE(vh.recorded_at, b.created_at) DESC
     LIMIT 30;`,
    [patientRecordId]
  );

  return rows.map((r) => {
    const bpSys =
      r.blood_pressure_sys !== null && r.blood_pressure_sys !== undefined
        ? Number(r.blood_pressure_sys)
        : null;
    const bpDia =
      r.blood_pressure_dia !== null && r.blood_pressure_dia !== undefined
        ? Number(r.blood_pressure_dia)
        : null;
    const tempC =
      r.temperature_c !== null && r.temperature_c !== undefined ? Number(r.temperature_c) : null;
    const tempF =
      tempC !== null ? Math.round(((tempC * 9.0) / 5.0 + 32.0) * 10) / 10 : null;
    const recIso = safeIsoUtc(r.recorded_at || r.created_at);
    const vitalsParts: string[] = [];
    if (bpSys !== null && bpDia !== null) {
      vitalsParts.push(`BP ${bpSys}/${bpDia} mmHg`);
    } else if (bpSys !== null) {
      vitalsParts.push(`BP ${bpSys} mmHg`);
    }
    if (r.heart_rate !== null && r.heart_rate !== undefined) {
      vitalsParts.push(`Pulse ${r.heart_rate} bpm`);
    }
    if (r.spo2 !== null && r.spo2 !== undefined) {
      vitalsParts.push(`SpO2 ${r.spo2}%`);
    }
    if (tempC !== null) {
      vitalsParts.push(`Temp ${tempC}°C`);
    }
    if (r.glucose_mg_dl !== null && r.glucose_mg_dl !== undefined) {
      vitalsParts.push(`Glucose ${r.glucose_mg_dl} mg/dL`);
    }
    const rawNote = String(r.vitals_notes || r.medical_notes || '').trim();
    const combinedNote = [vitalsParts.join(' • '), rawNote].filter(Boolean).join(' | ');

    return {
      id: r.vitals_id || `vmh-${r.booking_id}`,
      source: r.vitals_id ? 'vitals' : 'visit_note',
      bookingId: r.booking_id,
      serviceName: r.service_name || 'Clinical Visit',
      providerName: r.provider_name || 'Care Specialist',
      note: combinedNote || r.medical_notes || '',
      status: r.status || 'completed',
      visitDate: recIso ? recIso.slice(0, 10) : r.scheduled_date ? String(r.scheduled_date).slice(0, 10) : '',
      recordedAt: recIso,
      clinicianNotes: rawNote,
      bookingNotes: r.medical_notes || '',
      vitals: r.vitals_id
        ? {
            bloodPressure:
              bpSys !== null && bpDia !== null
                ? `${bpSys}/${bpDia} mmHg`
                : bpSys !== null
                ? `${bpSys} mmHg`
                : null,
            pulseRate:
              r.heart_rate !== null && r.heart_rate !== undefined ? `${r.heart_rate} bpm` : null,
            temperature: tempF !== null ? `${tempF} °F` : null,
            spO2: r.spo2 !== null && r.spo2 !== undefined ? `${r.spo2}%` : null,
            bloodSugar:
              r.glucose_mg_dl !== null && r.glucose_mg_dl !== undefined
                ? `${r.glucose_mg_dl} mg/dL`
                : null,
          }
        : null,
      readOnly: true,
    };
  });
}

export async function getPatientProfile(opts: {
  email?: string;
  phone?: string;
  uid?: string;
}): Promise<Record<string, any> | null> {
  let cleanUid = (opts.uid || '').trim();
  if (cleanUid === 'usr-patient-default' || cleanUid === 'usr-default') cleanUid = '';
  const cleanEmail = (opts.email || '').trim().toLowerCase();
  const cleanPhone = (opts.phone || '').trim();

  if (!cleanUid && !cleanEmail && !cleanPhone) return null;

  const baseSelect = `
    SELECT p.*, u.uid AS resolved_uid, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
    FROM patients p
    LEFT JOIN users u ON p.user_id = u.uid
  `;

  return withConnection(async (conn) => {
    let row: Record<string, any> | null = null;
    if (cleanUid) {
      row = await queryOne(
        conn,
        `${baseSelect}
         WHERE (p.user_id = ? OR u.uid = ? OR p.id = ?)
         ORDER BY p.is_primary_profile DESC, CASE WHEN p.relationship_to_user = 'self' THEN 0 ELSE 1 END ASC, p.created_at ASC
         LIMIT 1;`,
        [cleanUid, cleanUid, cleanUid]
      );
    }
    if (!row && cleanEmail) {
      row = await queryOne(
        conn,
        `${baseSelect}
         WHERE LOWER(u.email) = ?
         ORDER BY p.is_primary_profile DESC, CASE WHEN p.relationship_to_user = 'self' THEN 0 ELSE 1 END ASC, p.created_at ASC
         LIMIT 1;`,
        [cleanEmail]
      );
    }
    if (!row && cleanPhone) {
      const last10 = normalizeLast10Digits(cleanPhone);
      if (last10.length >= 10) {
        row = await queryOne(
          conn,
          `${baseSelect}
           WHERE u.phone = ? OR RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(u.phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ?
           ORDER BY p.is_primary_profile DESC, CASE WHEN p.relationship_to_user = 'self' THEN 0 ELSE 1 END ASC, p.created_at ASC
           LIMIT 1;`,
          [cleanPhone, last10]
        );
      } else {
        row = await queryOne(
          conn,
          `${baseSelect}
           WHERE u.phone = ?
           ORDER BY p.is_primary_profile DESC, CASE WHEN p.relationship_to_user = 'self' THEN 0 ELSE 1 END ASC, p.created_at ASC
           LIMIT 1;`,
          [cleanPhone]
        );
      }
    }

    if (!row) {
      let uRow: Record<string, any> | null = null;
      if (cleanUid) {
        uRow = await queryOne(conn, 'SELECT * FROM users WHERE uid = ? LIMIT 1;', [cleanUid]);
      }
      if (!uRow && cleanEmail) {
        uRow = await queryOne(conn, 'SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1;', [
          cleanEmail,
        ]);
      }
      if (!uRow && cleanPhone) {
        const last10 = normalizeLast10Digits(cleanPhone);
        if (last10.length >= 10) {
          uRow = await queryOne(
            conn,
            "SELECT * FROM users WHERE phone = ? OR RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ? LIMIT 1;",
            [cleanPhone, last10]
          );
        } else {
          uRow = await queryOne(conn, 'SELECT * FROM users WHERE phone = ? LIMIT 1;', [
            cleanPhone,
          ]);
        }
      }
      if (!uRow) return null;

      const addrRow = await queryOne(
        conn,
        'SELECT full_address, landmark, latitude, longitude FROM user_addresses WHERE user_id = ? ORDER BY is_primary DESC, is_default DESC, created_at ASC LIMIT 1;',
        [uRow.uid]
      );
      return {
        id: uRow.uid,
        patientRecordId: null,
        name: uRow.name || '',
        email: uRow.email || '',
        phone: uRow.phone || '',
        avatar: '',
        address: addrRow?.full_address || '',
        landmark: addrRow?.landmark || '',
        latitude: addrRow?.latitude != null ? Number(addrRow.latitude) : null,
        longitude: addrRow?.longitude != null ? Number(addrRow.longitude) : null,
        gender: '',
        dateOfBirth: null,
        bloodGroup: '',
        allergies: '',
        medicalHistory: '',
        visitMedicalHistory: [],
        emergencyContact: {
          name: '',
          relationship: '',
          phone: '',
        },
        insuranceProvider: '',
        insurancePolicyNumber: '',
      };
    }

    const resolvedUid = String(row.user_id || row.resolved_uid || row.id);
    const addrRow = await queryOne(
      conn,
      'SELECT full_address, landmark, latitude, longitude FROM user_addresses WHERE user_id = ? ORDER BY is_primary DESC, is_default DESC, created_at ASC LIMIT 1;',
      [resolvedUid]
    );

    const dob = row.date_of_birth;
    const dobStr = dateOnly(dob);
    const allergiesRows = await queryAll(
      conn,
      'SELECT allergen FROM patient_allergies WHERE patient_id = ? ORDER BY id ASC;',
      [row.id]
    );
    const allergiesStr = allergiesRows
      .map((a) => a.allergen)
      .filter(Boolean)
      .join(', ');

    const visitMedicalHistory = await fetchVisitMedicalHistory(conn, String(row.id));

    return {
      id: resolvedUid,
      patientRecordId: row.id,
      name: row.patient_full_name || row.user_name || '',
      email: row.user_email || '',
      phone: row.user_phone || '',
      avatar: row.avatar || '',
      address: addrRow?.full_address || '',
      landmark: addrRow?.landmark || '',
      latitude: addrRow?.latitude != null ? Number(addrRow.latitude) : null,
      longitude: addrRow?.longitude != null ? Number(addrRow.longitude) : null,
      gender: row.gender || '',
      dateOfBirth: dobStr,
      age: dobStr ? computeAgeFromDob(dobStr) : row.age_years == null ? null : Number(row.age_years),
      bloodGroup: row.blood_group || '',
      allergies: allergiesStr,
      medicalHistory: row.medical_notes || '',
      visitMedicalHistory,
      emergencyContact: {
        name: row.emergency_contact_name || '',
        relationship: row.emergency_contact_relationship || '',
        phone: row.emergency_contact_phone || '',
      },
      insuranceProvider: row.insurance_provider || '',
      insurancePolicyNumber: row.insurance_policy_number || '',
    };
  });
}

export async function updatePatientProfile(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const email = String(payload.email || '').trim().toLowerCase();
  const hasPhone = Object.prototype.hasOwnProperty.call(payload, 'phone');
  const rawPhone = hasPhone ? String(payload.phone || '').trim() : '';
  let phone = rawPhone;
  if (rawPhone) {
    try {
      phone = normalizePhoneOptional(rawPhone) || rawPhone;
    } catch {
      phone = rawPhone;
    }
  }
  const uid = String(payload.uid || payload.id || '').trim();
  const hasName = Object.prototype.hasOwnProperty.call(payload, 'name');
  const rawName = hasName ? String(payload.name || '').trim() : '';

  const hasEcObj = Boolean(payload.emergencyContact && typeof payload.emergencyContact === 'object');
  const ecObj = hasEcObj ? payload.emergencyContact : {};
  const hasEcName =
    Object.prototype.hasOwnProperty.call(payload, 'emergencyContactName') ||
    (hasEcObj && Object.prototype.hasOwnProperty.call(ecObj, 'name'));
  const hasEcRel =
    Object.prototype.hasOwnProperty.call(payload, 'emergencyContactRelationship') ||
    (hasEcObj && Object.prototype.hasOwnProperty.call(ecObj, 'relationship'));
  const hasEcPhone =
    Object.prototype.hasOwnProperty.call(payload, 'emergencyContactPhone') ||
    (hasEcObj && Object.prototype.hasOwnProperty.call(ecObj, 'phone'));

  const ecName = hasEcName
    ? String(
        payload.emergencyContactName !== undefined ? payload.emergencyContactName : ecObj.name || ''
      ).trim()
    : undefined;
  const ecRel = hasEcRel
    ? String(
        payload.emergencyContactRelationship !== undefined
          ? payload.emergencyContactRelationship
          : ecObj.relationship || ''
      ).trim()
    : undefined;
  const ecPhone = hasEcPhone
    ? String(
        payload.emergencyContactPhone !== undefined
          ? payload.emergencyContactPhone
          : ecObj.phone || ''
      ).trim()
    : undefined;

  const hasAvatar = Object.prototype.hasOwnProperty.call(payload, 'avatar');
  const avatarVal = hasAvatar ? String(payload.avatar || '') : null;
  const hasGender = Object.prototype.hasOwnProperty.call(payload, 'gender');
  const hasDob = Object.prototype.hasOwnProperty.call(payload, 'dateOfBirth');
  const hasBloodGroup = Object.prototype.hasOwnProperty.call(payload, 'bloodGroup');
  const hasMedicalHistory = Object.prototype.hasOwnProperty.call(payload, 'medicalHistory');
  const hasInsProvider = Object.prototype.hasOwnProperty.call(payload, 'insuranceProvider');
  const hasInsPolicy = Object.prototype.hasOwnProperty.call(payload, 'insurancePolicyNumber');

  return withTransaction(async (conn) => {
    let userRow: Record<string, any> | null = null;
    if (uid) userRow = await queryOne(conn, 'SELECT * FROM users WHERE uid = ? LIMIT 1;', [uid]);
    if (!userRow && email)
      userRow = await queryOne(conn, 'SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1;', [
        email,
      ]);
    if (!userRow && phone)
      userRow = await queryOne(conn, 'SELECT * FROM users WHERE phone = ? LIMIT 1;', [phone]);

    const resolvedUid = String(userRow?.uid || uid || `usr-${base36Now()}`);
    const resolvedName = rawName || String(userRow?.name || '').trim() || 'Patient';

    if (userRow) {
      if (hasName || hasPhone) {
        await executeStmt(
          conn,
          "UPDATE users SET name = COALESCE(NULLIF(?, ''), name), phone = CASE WHEN ? = 1 THEN NULLIF(?, '') ELSE phone END WHERE uid = ?;",
          [rawName, hasPhone ? 1 : 0, phone, resolvedUid]
        );
      }
    } else {
      const resolvedEmail = email || null;
      await executeStmt(
        conn,
        "INSERT INTO users (uid, email, name, phone, role, created_at) VALUES (?, ?, ?, ?, 'patient', NOW());",
        [resolvedUid, resolvedEmail, resolvedName, phone || null]
      );
    }

    const patRow = await queryOne(
      conn,
      `SELECT * FROM patients
       WHERE user_id = ?
       ORDER BY is_primary_profile DESC, CASE WHEN relationship_to_user = 'self' THEN 0 ELSE 1 END ASC, created_at ASC
       LIMIT 1;`,
      [resolvedUid]
    );
    const patId = patRow ? String(patRow.id) : `pat-${resolvedUid}`;

    const nextFullName = hasName
      ? resolvedName
      : String(patRow?.patient_full_name || resolvedName).trim();
    const nextGender = hasGender ? payload.gender || null : patRow?.gender ?? null;
    const existingDob = dateOnly(patRow?.date_of_birth);
    const nextDob = hasDob ? validatedDob(payload.dateOfBirth) : existingDob;
    const nextAge = nextDob ? null : Object.prototype.hasOwnProperty.call(payload, 'age') ? validatedAge(payload.age) : hasDob ? null : patRow?.age_years ?? null;
    const nextBloodGroup = hasBloodGroup ? payload.bloodGroup || null : patRow?.blood_group ?? null;
    const nextEcName = hasEcName ? ecName || null : patRow?.emergency_contact_name ?? null;
    const nextEcRel = hasEcRel ? ecRel || null : patRow?.emergency_contact_relationship ?? null;
    const nextEcPhone = hasEcPhone ? ecPhone || null : patRow?.emergency_contact_phone ?? null;
    const nextMedNotes = hasMedicalHistory
      ? payload.medicalHistory || null
      : patRow?.medical_notes ?? null;
    const nextInsProv = hasInsProvider
      ? payload.insuranceProvider || null
      : patRow?.insurance_provider ?? null;
    const nextInsPol = hasInsPolicy
      ? payload.insurancePolicyNumber || null
      : patRow?.insurance_policy_number ?? null;

    if (patRow) {
      await executeStmt(
        conn,
        `UPDATE patients
         SET patient_full_name = ?,
             avatar = CASE WHEN ? = 1 THEN ? ELSE avatar END,
             gender = ?,
             date_of_birth = ?,
             age_years = ?,
             blood_group = ?,
             relationship_to_user = 'self',
             is_primary_profile = 1,
             emergency_contact_name = ?,
             emergency_contact_relationship = ?,
             emergency_contact_phone = ?,
             medical_notes = ?,
             insurance_provider = ?,
             insurance_policy_number = ?
         WHERE id = ?;`,
        [
          nextFullName,
          hasAvatar ? 1 : 0,
          avatarVal,
          nextGender,
          nextDob,
          nextAge,
          nextBloodGroup,
          nextEcName,
          nextEcRel,
          nextEcPhone,
          nextMedNotes,
          nextInsProv,
          nextInsPol,
          patId,
        ]
      );
    } else {
      await executeStmt(
        conn,
        `INSERT INTO patients
          (id, user_id, relationship_to_user, patient_full_name, avatar, gender, date_of_birth, age_years,
           blood_group, emergency_contact_name, emergency_contact_relationship, emergency_contact_phone,
           medical_notes, insurance_provider, insurance_policy_number, is_primary_profile, created_at)
         VALUES (?, ?, 'self', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW());`,
        [
          patId,
          resolvedUid,
          nextFullName,
          avatarVal,
          nextGender,
          nextDob,
          nextAge,
          nextBloodGroup,
          nextEcName,
          nextEcRel,
          nextEcPhone,
          nextMedNotes,
          nextInsProv,
          nextInsPol,
        ]
      );
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'allergies')) {
      const rawAllergies = String(payload.allergies || '').trim();
      await executeStmt(conn, 'DELETE FROM patient_allergies WHERE patient_id = ?;', [patId]);
      if (rawAllergies) {
        for (const item of rawAllergies.split(',')) {
          const cleaned = item.trim();
          if (cleaned) {
            await executeStmt(
              conn,
              'INSERT IGNORE INTO patient_allergies (patient_id, allergen) VALUES (?, ?);',
              [patId, cleaned.slice(0, 255)]
            );
          }
        }
      }
    }

    const addrLat = parseCoord(payload.latitude ?? payload.lat);
    const addrLng = parseCoord(payload.longitude ?? payload.lng);
    if (payload.address) {
      const defAddr = await queryOne(
        conn,
        'SELECT id FROM user_addresses WHERE user_id = ? ORDER BY is_primary DESC, is_default DESC, created_at ASC LIMIT 1;',
        [resolvedUid]
      );
      if (defAddr) {
        await executeStmt(
          conn,
          `UPDATE user_addresses
           SET full_address = ?,
               landmark = COALESCE(?, landmark),
               latitude = COALESCE(?, latitude),
               longitude = COALESCE(?, longitude)
           WHERE id = ?;`,
          [payload.address, payload.landmark ?? null, addrLat, addrLng, defAddr.id]
        );
      } else {
        await executeStmt(
          conn,
          `INSERT INTO user_addresses (id, user_id, label, full_address, landmark, latitude, longitude, is_default, is_primary, created_at)
           VALUES (?, ?, 'HOME', ?, ?, ?, ?, 1, 1, NOW());`,
          [
            `addr-${base36Now()}`,
            resolvedUid,
            payload.address,
            payload.landmark || '',
            addrLat,
            addrLng,
          ]
        );
      }
    }

    return {
      success: true,
      uid: resolvedUid,
      id: resolvedUid,
      patientRecordId: patId,
      avatar: hasAvatar ? avatarVal : null,
      message: 'Profile updated in Hostinger MySQL database',
    };
  });
}

function formatFamilyMemberRow(
  r: DbRow,
  allergiesList: string[] = []
): Record<string, any> {
  const dobStr = dateOnly(r.date_of_birth);
  const age = dobStr ? computeAgeFromDob(dobStr) : r.age_years == null ? null : Number(r.age_years);
  return {
    id: r.id,
    userId: r.user_id,
    name: r.patient_full_name || '',
    relationship: familyRelationship(r.relationship_to_user).toLowerCase(),
    gender: relationshipGender(r.relationship_to_user) || r.gender || '',
    dateOfBirth: dobStr,
    age,
    bloodGroup: r.blood_group || '',
    allergies: allergiesList.join(', '),
    medicalHistory: r.medical_notes || '',
    createdAt: safeIsoUtc(r.created_at),
  };
}

export async function getFamilyMembers(uid: string): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT * FROM patients
       WHERE user_id = ?
         AND is_primary_profile = 0
         AND relationship_to_user <> 'self'
       ORDER BY created_at ASC;`,
      [uid]
    );
    if (!rows.length) return [];
    const ids = rows.map((r) => String(r.id));
    const ph = ids.map(() => '?').join(', ');
    const allergyRows = await queryAll(
      conn,
      `SELECT patient_id, allergen FROM patient_allergies WHERE patient_id IN (${ph}) ORDER BY id ASC;`,
      ids
    );
    const allergiesByPat: Record<string, string[]> = {};
    for (const ar of allergyRows) {
      const pid = String(ar.patient_id || '');
      if (pid && ar.allergen) {
        if (!allergiesByPat[pid]) allergiesByPat[pid] = [];
        allergiesByPat[pid].push(String(ar.allergen));
      }
    }
    return rows.map((r) => formatFamilyMemberRow(r, allergiesByPat[String(r.id)] || []));
  });
}

export async function createFamilyMember(
  uid: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const name = String(payload.name || payload.patientFullName || '').trim();
  if (!name) {
    throw new Error('Family member name is required.');
  }
  const relationship = familyRelationship(payload.relationship).toLowerCase();
  const gender = relationshipGender(payload.relationship) || String(payload.gender || '').trim() || null;
  const dobVal = validatedDob(payload.dateOfBirth);
  const ageYears = dobVal ? null : validatedAge(payload.age);
  const bloodGroup = String(payload.bloodGroup || '').trim() || null;
  const medicalNotes = String(payload.medicalHistory || payload.medicalNotes || '').trim() || null;
  const rawAllergies = String(payload.allergies || '').trim();
  const memberId = `fam-${base36Now()}-${randomInt(100, 999)}`;

  await withTransaction(async (conn) => {
    await lockFamilyAccount(conn, uid);
    await assertUniqueParent(conn, uid, relationship);
    await executeStmt(
      conn,
      `INSERT INTO patients
         (id, user_id, relationship_to_user, patient_full_name, gender, date_of_birth, age_years,
          blood_group, medical_notes, is_primary_profile, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NOW());`,
      [memberId, uid, relationship, name, gender, dobVal, ageYears, bloodGroup, medicalNotes]
    );
    if (rawAllergies) {
      for (const item of rawAllergies.split(',')) {
        const cleaned = item.trim();
        if (cleaned) {
          await executeStmt(
            conn,
            'INSERT IGNORE INTO patient_allergies (patient_id, allergen) VALUES (?, ?);',
            [memberId, cleaned.slice(0, 255)]
          );
        }
      }
    }
  });

  const members = await getFamilyMembers(uid);
  const created = members.find((m) => m.id === memberId);
  if (created) return created;
  return {
    id: memberId,
    userId: uid,
    name,
    relationship,
    gender: gender || '',
    dateOfBirth: dobVal,
    age: dobVal ? computeAgeFromDob(dobVal) : ageYears,
    bloodGroup: bloodGroup || '',
    allergies: rawAllergies,
    medicalHistory: medicalNotes || '',
    createdAt: new Date().toISOString(),
  };
}

export async function updateFamilyMember(
  uid: string,
  memberId: string,
  payload: Record<string, any>
): Promise<Record<string, any> | null> {
  return withTransaction(async (conn) => {
    await lockFamilyAccount(conn, uid);
    const existing = await queryOne(
      conn,
      "SELECT * FROM patients WHERE id = ? AND user_id = ? AND is_primary_profile = 0 AND relationship_to_user <> 'self' LIMIT 1 FOR UPDATE;",
      [memberId, uid]
    );
    if (!existing) return null;

    const name = Object.prototype.hasOwnProperty.call(payload, 'name')
      ? String(payload.name || '').trim()
      : String(existing.patient_full_name || '');
    if (!name) {
      throw new Error('Family member name is required.');
    }
    const relationship = Object.prototype.hasOwnProperty.call(payload, 'relationship')
      ? familyRelationship(payload.relationship).toLowerCase()
      : familyRelationship(existing.relationship_to_user).toLowerCase();
    await assertUniqueParent(conn, uid, relationship, memberId);
    const gender = relationshipGender(payload.relationship ?? existing.relationship_to_user) ||
      (Object.prototype.hasOwnProperty.call(payload, 'gender') ? String(payload.gender || '').trim() || null : existing.gender ?? null);
    const existingDob = dateOnly(existing.date_of_birth);
    const hasDob = Object.prototype.hasOwnProperty.call(payload, 'dateOfBirth');
    const dobVal = hasDob ? validatedDob(payload.dateOfBirth) : existingDob;
    const ageYears = dobVal ? null : Object.prototype.hasOwnProperty.call(payload, 'age') ? validatedAge(payload.age) : hasDob ? null : existing.age_years;
    const bloodGroup = Object.prototype.hasOwnProperty.call(payload, 'bloodGroup')
      ? String(payload.bloodGroup || '').trim() || null
      : existing.blood_group ?? null;
    const medicalNotes =
      Object.prototype.hasOwnProperty.call(payload, 'medicalHistory') ||
      Object.prototype.hasOwnProperty.call(payload, 'medicalNotes')
        ? String(payload.medicalHistory ?? payload.medicalNotes ?? '').trim() || null
        : existing.medical_notes ?? null;

    await executeStmt(
      conn,
      `UPDATE patients
       SET patient_full_name = ?,
           relationship_to_user = ?,
           gender = ?,
           date_of_birth = ?,
           age_years = ?,
           blood_group = ?,
           medical_notes = ?
       WHERE id = ? AND user_id = ?;`,
      [name, relationship, gender, dobVal, ageYears, bloodGroup, medicalNotes, memberId, uid]
    );

    if (Object.prototype.hasOwnProperty.call(payload, 'allergies')) {
      const rawAllergies = String(payload.allergies || '').trim();
      await executeStmt(conn, 'DELETE FROM patient_allergies WHERE patient_id = ?;', [memberId]);
      if (rawAllergies) {
        for (const item of rawAllergies.split(',')) {
          const cleaned = item.trim();
          if (cleaned) {
            await executeStmt(
              conn,
              'INSERT IGNORE INTO patient_allergies (patient_id, allergen) VALUES (?, ?);',
              [memberId, cleaned.slice(0, 255)]
            );
          }
        }
      }
    }

    const updated = await queryOne(conn, 'SELECT * FROM patients WHERE id = ? LIMIT 1;', [memberId]);
    const allergyRows = await queryAll(
      conn,
      'SELECT allergen FROM patient_allergies WHERE patient_id = ? ORDER BY id ASC;',
      [memberId]
    );
    return updated
      ? formatFamilyMemberRow(
          updated,
          allergyRows.map((a) => String(a.allergen)).filter(Boolean)
        )
      : null;
  });
}

export async function deleteFamilyMember(uid: string, memberId: string): Promise<boolean> {
  const affected = await withConnection((conn) =>
    executeStmt(
      conn,
      "DELETE FROM patients WHERE id = ? AND user_id = ? AND is_primary_profile = 0 AND relationship_to_user <> 'self';",
      [memberId, uid]
    )
  );
  return affected > 0;
}

export async function getUserAddresses(uid: string): Promise<Record<string, any>[]> {
  const rows = await withConnection((conn) =>
    queryAll(
      conn,
      'SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_primary DESC, is_default DESC, created_at ASC;',
      [uid]
    )
  );
  return rows.map((r) => {
    const primary = Boolean(r.is_primary) || Boolean(r.is_default);
    return {
      id: r.id,
      label: r.label || 'HOME',
      address: r.full_address || '',
      fullAddress: r.full_address || '',
      landmark: r.landmark || '',
      latitude: r.latitude != null ? Number(r.latitude) : null,
      longitude: r.longitude != null ? Number(r.longitude) : null,
      isDefault: primary,
      isPrimary: primary,
    };
  });
}

export async function addUserAddress(
  uid: string,
  data: Record<string, any>
): Promise<Record<string, any>> {
  const newId = `addr-${base36Now()}`;
  const addrText = String(data.address || data.fullAddress || '').trim();
  const label = String(data.label || 'HOME').trim() || 'HOME';
  const landmark = String(data.landmark || '').trim();
  const requestedPrimary = Boolean(
    data.isPrimary ?? data.is_primary ?? data.isDefault ?? data.is_default
  );
  const lat = parseCoord(data.latitude ?? data.lat);
  const lng = parseCoord(data.longitude ?? data.lng);
  let finalPrimary = requestedPrimary;

  await withTransaction(async (conn) => {
    const uExists = await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? LIMIT 1;', [uid]);
    if (!uExists) {
      await executeStmt(
        conn,
        "INSERT INTO users (uid, email, name, phone, role, created_at) VALUES (?, NULL, 'Patient User', '', 'patient', NOW());",
        [uid]
      );
    }
    const existingCountRow = await queryOne(
      conn,
      'SELECT COUNT(*) AS cnt FROM user_addresses WHERE user_id = ?;',
      [uid]
    );
    const hasExisting = Number(existingCountRow?.cnt || 0) > 0;
    if (!hasExisting) {
      finalPrimary = true;
    }
    if (finalPrimary) {
      await executeStmt(
        conn,
        'UPDATE user_addresses SET is_default = 0, is_primary = 0 WHERE user_id = ?;',
        [uid]
      );
    }
    await executeStmt(
      conn,
      `INSERT INTO user_addresses (id, user_id, label, full_address, landmark, latitude, longitude, is_default, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW());`,
      [newId, uid, label, addrText, landmark, lat, lng, finalPrimary ? 1 : 0, finalPrimary ? 1 : 0]
    );
  });

  return {
    id: newId,
    label,
    address: addrText,
    fullAddress: addrText,
    landmark,
    latitude: lat,
    longitude: lng,
    isDefault: finalPrimary,
    isPrimary: finalPrimary,
  };
}

export async function setDefaultUserAddress(
  uid: string,
  addressId: string
): Promise<boolean> {
  return withTransaction(async (conn) => {
    const target = await queryOne(
      conn,
      'SELECT id FROM user_addresses WHERE user_id = ? AND id = ? LIMIT 1;',
      [uid, addressId]
    );
    if (!target) return false;
    await executeStmt(
      conn,
      'UPDATE user_addresses SET is_default = 0, is_primary = 0 WHERE user_id = ?;',
      [uid]
    );
    await executeStmt(
      conn,
      'UPDATE user_addresses SET is_default = 1, is_primary = 1 WHERE user_id = ? AND id = ?;',
      [uid, addressId]
    );
    return true;
  });
}

export const setPrimaryUserAddress = setDefaultUserAddress;

export async function deleteUserAddress(uid: string, addressId: string): Promise<boolean> {
  return withTransaction(async (conn) => {
    const existing = await queryOne(
      conn,
      'SELECT id, is_primary, is_default FROM user_addresses WHERE user_id = ? AND id = ? LIMIT 1;',
      [uid, addressId]
    );
    if (!existing) return false;
    await executeStmt(conn, 'DELETE FROM user_addresses WHERE user_id = ? AND id = ?;', [
      uid,
      addressId,
    ]);
    if (Boolean(existing.is_primary) || Boolean(existing.is_default)) {
      const nextAddr = await queryOne(
        conn,
        'SELECT id FROM user_addresses WHERE user_id = ? ORDER BY created_at ASC LIMIT 1;',
        [uid]
      );
      if (nextAddr?.id) {
        await executeStmt(
          conn,
          'UPDATE user_addresses SET is_default = 1, is_primary = 1 WHERE id = ?;',
          [nextAddr.id]
        );
      }
    }
    return true;
  });
}
