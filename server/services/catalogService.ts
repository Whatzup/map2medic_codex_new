import {saveVisitVitals} from './visitVitalsStore.ts';
import {dateOnly} from '../../shared/demographics.ts';
import {validateFeedbackCategories,readFeedbackCategories} from './feedbackCategories.ts';
import {clinicalWriteError} from './visitPolicy.ts';
import {normalizeVitals} from './clinicalVitals.ts';
import {HttpError} from './adminAuth.ts';
import { base36Now, randomInt, normalizeLast10Digits } from '../algorithms.ts';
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
  PROVIDER_EXCLUSIVITY_SQL,
  mapBookingRow,
  processExpiredDispatches,
  queryEligibleProvidersInDb,
  redactAndEnrichBooking,
} from './dispatchService.ts';

export async function getAllCategories(): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(conn, 'SELECT * FROM service_categories ORDER BY id ASC;');
    return rows.map((c) => ({
      id: c.id,
      categoryCode: c.category_code,
      subCategoryName: c.sub_category_name,
      consumerGroupTitle: c.consumer_group_title,
      consumerGroupSubtitle: c.consumer_group_subtitle,
      iconSlug: c.icon_slug,
      name: c.consumer_group_title,
      title: c.consumer_group_title,
      description: c.consumer_group_subtitle,
    }));
  });
}

export async function getAllCareDurations(): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      'SELECT * FROM care_duration_plans ORDER BY sort_order ASC;'
    );
    return rows.map((d) => ({
      id: d.id,
      durationName: d.duration_name,
      laymanLabel: d.layman_label,
      useCaseBadge: d.use_case_badge,
      pricingMode: d.pricing_mode,
      surchargeInr: num(d.surcharge_inr),
      discountPct: num(d.discount_pct),
      billingDaysMultiplier: d.billing_days_multiplier,
      sortOrder: d.sort_order,
      isActive: Boolean(d.is_active),
    }));
  });
}

export async function getAllServices(): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT s.*, sc.category_code, sc.sub_category_name,
              sc.consumer_group_title, sc.consumer_group_subtitle, sc.icon_slug
       FROM service_pricing s
       JOIN service_categories sc ON s.category_id = sc.id
       ORDER BY sc.id ASC, s.popular DESC;`
    );
    const incRows = await queryAll(
      conn,
      'SELECT service_id, included_item FROM service_includes ORDER BY id ASC;'
    );
    const includesMap: Record<string, string[]> = {};
    for (const ir of incRows) {
      const sid = String(ir.service_id || '');
      if (sid && ir.included_item) {
        if (!includesMap[sid]) includesMap[sid] = [];
        includesMap[sid].push(String(ir.included_item));
      }
    }

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      laymanTitle: r.layman_title || r.name,
      laymanSubtitle: r.layman_subtitle || r.sub_category_name,
      title: r.layman_title || r.name,
      subtitle: r.layman_subtitle || r.sub_category_name,
      price: num(r.price),
      baseAmountLabel: r.base_amount_label,
      duration: r.duration,
      serviceType: r.service_type,
      description: r.description,
      categoryId: r.category_id,
      categoryCode: r.category_code,
      category: r.category_code,
      subCategoryName: r.sub_category_name,
      consumerGroupTitle: r.consumer_group_title,
      consumerGroupSubtitle: r.consumer_group_subtitle,
      iconSlug: r.icon_slug,
      searchSynonyms: r.search_synonyms || '',
      popular: Boolean(r.popular),
      requiresPrescription: Boolean(r.requires_prescription),
      isPriceOnRequest: Boolean(r.is_price_on_request),
      priority: r.priority || 'Normal',
      includes: includesMap[r.id] || [],
    }));
  });
}

export async function getServiceById(serviceId: string): Promise<Record<string, any> | null> {
  return withConnection(async (conn) => {
    const r = await queryOne(
      conn,
      `SELECT s.*, sc.category_code, sc.sub_category_name,
              sc.consumer_group_title, sc.consumer_group_subtitle, sc.icon_slug
       FROM service_pricing s
       JOIN service_categories sc ON s.category_id = sc.id
       WHERE s.id = ?
       LIMIT 1;`,
      [serviceId]
    );
    if (!r) return null;
    const incRows = await queryAll(
      conn,
      'SELECT included_item FROM service_includes WHERE service_id = ? ORDER BY id ASC;',
      [serviceId]
    );
    const includes = incRows
      .map((ir) => ir.included_item)
      .filter(Boolean)
      .map(String);
    return {
      id: r.id,
      name: r.name,
      laymanTitle: r.layman_title || r.name,
      laymanSubtitle: r.layman_subtitle || r.sub_category_name,
      title: r.layman_title || r.name,
      subtitle: r.layman_subtitle || r.sub_category_name,
      price: num(r.price),
      baseAmountLabel: r.base_amount_label,
      duration: r.duration,
      serviceType: r.service_type,
      description: r.description,
      categoryId: r.category_id,
      categoryCode: r.category_code,
      category: r.category_code,
      subCategoryName: r.sub_category_name,
      consumerGroupTitle: r.consumer_group_title,
      consumerGroupSubtitle: r.consumer_group_subtitle,
      iconSlug: r.icon_slug,
      searchSynonyms: r.search_synonyms || '',
      popular: Boolean(r.popular),
      requiresPrescription: Boolean(r.requires_prescription),
      isPriceOnRequest: Boolean(r.is_price_on_request),
      priority: r.priority || 'Normal',
      includes,
    };
  });
}

export async function insertService(payload: Record<string, any>): Promise<Record<string, any>> {
  const sid = payload.id || `srv-${base36Now()}`;
  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO service_pricing
         (id, category_id, name, layman_title, layman_subtitle, price, base_amount_label, duration, service_type, description, popular)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE price = VALUES(price), name = VALUES(name);`,
      [
        sid,
        payload.categoryId || 'cat_nursing',
        payload.name || payload.title || 'Home Care Service',
        payload.laymanTitle || payload.title || payload.name,
        payload.laymanSubtitle || payload.subtitle || 'At Home',
        num(payload.price),
        payload.baseAmountLabel || 'per visit',
        payload.duration || '30 mins',
        payload.serviceType || 'Home Visit',
        payload.description || '',
        payload.popular ? 1 : 0,
      ]
    )
  );
  return { ...payload, id: sid };
}

export async function updateServiceRate(
  serviceId: string,
  price: number,
  label: string | null = null
): Promise<Record<string, any>> {
  await withConnection((conn) =>
    executeStmt(
      conn,
      'UPDATE service_pricing SET price = ?, base_amount_label = COALESCE(?, base_amount_label) WHERE id = ?;',
      [num(price), label, serviceId]
    )
  );
  return { id: serviceId, price, baseAmountLabel: label };
}

export async function deleteService(serviceId: string): Promise<Record<string, any>> {
  await withConnection((conn) =>
    executeStmt(conn, 'DELETE FROM service_pricing WHERE id = ?;', [serviceId])
  );
  return { id: serviceId, deleted: true };
}

export async function getDatabaseStats(): Promise<Record<string, number>> {
  return withConnection(async (conn) => {
    const srv = await queryOne(conn, 'SELECT COUNT(*) AS cnt FROM service_pricing;');
    const prov = await queryOne(conn, 'SELECT COUNT(*) AS cnt FROM providers;');
    return {
      services: Number(srv?.cnt || 0),
      providers: Number(prov?.cnt || 0),
    };
  });
}

export async function getAllProviders(availableOnly = false): Promise<Record<string, any>[]> {
  if (availableOnly) {
    await processExpiredDispatches(3000);
  }

  return withConnection(async (conn) => {
    const whereClause = availableOnly ? `WHERE ${PROVIDER_EXCLUSIVITY_SQL}` : '';
    const rows = await queryAll(
      conn,
      `SELECT p.id, p.user_id, p.title, p.avatar, p.profile_photo_url, p.experience_years, p.years_experience,
              p.distance_km, p.service_radius_km, p.eta_minutes, p.is_available, p.pause_new_requests, p.accept_queued_visits,
              p.base_latitude, p.base_longitude, p.base_locality_label,
              p.verification_status, p.is_dispatch_eligible,
              p.current_location_name, p.hourly_rate, p.bio, p.date_of_birth,
              pc.verification_status AS cred_verification_status,
              pc.expiry_date AS cred_expiry_date,
              DATEDIFF(pc.expiry_date, CURDATE()) AS cred_days_to_expiry,
              loc.latitude AS live_lat, loc.longitude AS live_lng,
              u.name, u.phone, u.email,
              CASE WHEN (${PROVIDER_EXCLUSIVITY_SQL}) THEN 1 ELSE 0 END AS effective_available
       FROM providers p
       LEFT JOIN users u ON p.user_id = u.uid
       LEFT JOIN provider_credentials pc ON pc.provider_id = p.id
       LEFT JOIN provider_live_locations loc ON loc.provider_id = p.id
       ${whereClause};`
    );

    if (!rows.length) return [];

    const provIds = rows.map((p) => String(p.id || '')).filter(Boolean);
    const ph = provIds.map(() => '?').join(', ');

    const docRows = await queryAll(
      conn,
      `SELECT id, provider_id, doc_type, file_name, uploaded_at, status, rejection_reason, expiry_date
       FROM provider_documents WHERE provider_id IN (${ph}) ORDER BY uploaded_at DESC;`,
      provIds
    );
    const badgeRows = await queryAll(
      conn,
      `SELECT provider_id, badge_name FROM provider_badges WHERE provider_id IN (${ph}) ORDER BY id ASC;`,
      provIds
    );
    const skillRows = await queryAll(
      conn,
      `SELECT ps.provider_id, cs.skill_name
       FROM provider_skills ps
       JOIN clinical_skills cs ON ps.skill_id = cs.id
       WHERE ps.provider_id IN (${ph}) AND ps.is_verified = 1;`,
      provIds
    );
    const statRows = await queryAll(
      conn,
      `SELECT provider_id,
              COUNT(*) AS completed_cnt,
              COALESCE(SUM(total_amount), 0) AS total_earned
       FROM bookings
       WHERE provider_id IN (${ph}) AND status = 'completed'
       GROUP BY provider_id;`,
      provIds
    );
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
       WHERE p.id IN (${ph});`,
      provIds
    );

    const docsByProv: Record<string, Record<string, any>[]> = {};
    for (const dr of docRows) {
      const pid = String(dr.provider_id || '');
      if (!pid) continue;
      if (!docsByProv[pid]) docsByProv[pid] = [];
      const upIso = safeIsoUtc(dr.uploaded_at);
      const expIso = safeIsoUtc(dr.expiry_date);
      docsByProv[pid].push({
        id: dr.id,
        docType: dr.doc_type || 'Medical License',
        fileName: dr.file_name || 'Credential.pdf',
        uploadedAt: upIso ? upIso.slice(0, 10) : '',
        status: dr.status || 'pending_review',
        rejectionReason: dr.rejection_reason ?? null,
        expiryDate: expIso ? expIso.slice(0, 10) : null,
      });
    }

    const badgesByProv: Record<string, string[]> = {};
    for (const br of badgeRows) {
      const pid = String(br.provider_id || '');
      if (pid && br.badge_name) {
        if (!badgesByProv[pid]) badgesByProv[pid] = [];
        badgesByProv[pid].push(String(br.badge_name));
      }
    }

    const skillsByProv: Record<string, string[]> = {};
    for (const sr of skillRows) {
      const pid = String(sr.provider_id || '');
      if (pid && sr.skill_name) {
        if (!skillsByProv[pid]) skillsByProv[pid] = [];
        skillsByProv[pid].push(String(sr.skill_name));
      }
    }

    const statsByProv: Record<string, { completedVisits: number; totalEarningsMonth: number }> = {};
    for (const st of statRows) {
      const pid = String(st.provider_id || '');
      if (pid) {
        statsByProv[pid] = {
          completedVisits: Number(st.completed_cnt || 0),
          totalEarningsMonth: num(st.total_earned),
        };
      }
    }

    const reviewsByProv: Record<string, { rating: number | null; reviewCount: number }> = {};
    for (const rr of reviewRows) {
      const pid = String(rr.provider_id || '');
      if (pid) {
        reviewsByProv[pid] = {
          rating: rr.avg_rating !== null && rr.avg_rating !== undefined ? num(rr.avg_rating) : null,
          reviewCount: Number(rr.review_count || 0),
        };
      }
    }

    return rows.map((p) => {
      const pid = String(p.id);
      const combinedBadges = Array.from(
        new Set([...(badgesByProv[pid] || []), ...(skillsByProv[pid] || [])])
      );
      const pStats = statsByProv[pid] || { completedVisits: 0, totalEarningsMonth: 0.0 };
      const pRev = reviewsByProv[pid] || { rating: null, reviewCount: 0 };
      const dobIso = dateOnly(p.date_of_birth);
      return {
        id: pid,
        userId: p.user_id || '',
        name: p.name || 'Care Specialist',
        title: p.title || 'Registered Nurse (RN)',
        rating: pRev.rating,
        reviewCount: pRev.reviewCount,
        experienceYears: Number.parseInt(String(p.years_experience || p.experience_years || 0), 10) || 0,
        yearsExperience: Number.parseInt(String(p.years_experience || p.experience_years || 0), 10) || 0,
        phone: p.phone || '',
        email: p.email || '',
        isAvailable: availableOnly ? Boolean(p.effective_available) : Boolean(p.is_available),
        pauseNewRequests: Boolean(p.pause_new_requests),
        acceptQueuedVisits:
          p.accept_queued_visits === null || p.accept_queued_visits === undefined
            ? true
            : Boolean(p.accept_queued_visits),
        serviceRadiusKm:
          p.service_radius_km !== null && p.service_radius_km !== undefined
            ? num(p.service_radius_km, 8.0)
            : 8.0,
        baseLatitude: p.base_latitude !== null && p.base_latitude !== undefined ? num(p.base_latitude) : null,
        baseLongitude: p.base_longitude !== null && p.base_longitude !== undefined ? num(p.base_longitude) : null,
        baseLocalityLabel: p.base_locality_label || p.current_location_name || '',
        isDispatchEligible: Boolean(p.is_dispatch_eligible),
        verificationStatus: p.verification_status || 'pending_review',
        credentialVerificationStatus: p.cred_verification_status || 'UNVERIFIED',
        daysToExpiry:
          p.cred_days_to_expiry !== null && p.cred_days_to_expiry !== undefined
            ? Number(p.cred_days_to_expiry)
            : null,
        avatar: p.avatar || p.profile_photo_url || '',
        profilePhotoUrl: p.profile_photo_url || p.avatar || null,
        vehicle: p.vehicle ?? null,
        plateNumber: p.plate_number ?? null,
        distanceKm: p.distance_km !== null && p.distance_km !== undefined ? num(p.distance_km) : null,
        etaMinutes:
          p.eta_minutes !== null && p.eta_minutes !== undefined
            ? Number.parseInt(String(p.eta_minutes), 10)
            : null,
        currentLocationName: p.current_location_name || '',
        latitude:
          p.live_lat !== null && p.live_lat !== undefined
            ? num(p.live_lat)
            : p.base_latitude !== null && p.base_latitude !== undefined
            ? num(p.base_latitude)
            : null,
        longitude:
          p.live_lng !== null && p.live_lng !== undefined
            ? num(p.live_lng)
            : p.base_longitude !== null && p.base_longitude !== undefined
            ? num(p.base_longitude)
            : null,
        hourlyRate: num(p.hourly_rate),
        bio: p.bio || '',
        dateOfBirth: dobIso ? dobIso.slice(0, 10) : null,
        badges: combinedBadges,
        skills: skillsByProv[pid] || [],
        documents: docsByProv[pid] || [],
        completedVisits: pStats.completedVisits,
        pendingPayout: 0.0,
        totalEarningsMonth: pStats.totalEarningsMonth,
      };
    });
  });
}

export async function toggleProviderAvailability(
  providerId: string,
  isAvailable: boolean
): Promise<Record<string, any>> {
  const { setProviderDutyStatus } = await import('./providerComplianceService.ts');
  return setProviderDutyStatus(providerId, isAvailable);
}

export async function cleanOperationalDatabase(): Promise<Record<string, any>> {
  const clearedTables: Record<string, number> = {};
  const operationalTables = [
    'visit_dispatch_attempts',
    'booking_requests',
    'booking_items',
    'booking_otp_logs',
    'booking_status_history',
    'booking_checklist_items',
    'patient_vitals_history',
    'care_messages',
    'visit_reviews',
    'reviews',
    'payment_transactions',
    'notifications',
    'payouts',
    'cart_items',
    'bookings',
  ];
  await withTransaction(async (conn) => {
    for (const table of operationalTables) {
      const row = await queryOne(conn, `SELECT COUNT(*) AS cnt FROM ${table};`);
      clearedTables[table] = Number(row?.cnt || 0);
      await executeStmt(conn, `DELETE FROM ${table};`);
    }
    await executeStmt(
      conn,
      'UPDATE providers SET is_available = 1, average_rating = NULL, total_reviews = 0;'
    );
    await executeStmt(
      conn,
      `UPDATE provider_live_locations
       SET active_booking_id = NULL,
           duty_status = CASE WHEN duty_status = 'offline' THEN 'offline' ELSE 'online_idle' END;`
    );
  });
  return {
    success: true,
    clearedTables,
    message: 'Operational bookings, dispatch logs, notifications, and payouts cleared from Hostinger MySQL.',
  };
}

export async function updateDocumentStatus(
  docId: string,
  status: string,
  rejectionReason: string | null = null
): Promise<Record<string, any>> {
  await withConnection((conn) =>
    executeStmt(
      conn,
      'UPDATE provider_documents SET status = ?, rejection_reason = ? WHERE id = ?;',
      [status, rejectionReason, docId]
    )
  );
  return { id: docId, status, rejectionReason };
}

export async function getBestAvailableProvider(): Promise<Record<string, any> | null> {
  return withConnection(async (conn) => {
    const eligible = await queryEligibleProvidersInDb(conn, []);
    return eligible[0] || null;
  });
}

export async function updateProviderProfile(
  providerId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  let resolvedProvId = providerId;
  await withTransaction(async (conn) => {
    const provRow = await queryOne(
      conn,
      'SELECT id, user_id, verification_status FROM providers WHERE id = ? OR user_id = ? LIMIT 1;',
      [providerId, providerId]
    );
    resolvedProvId = provRow?.id ? String(provRow.id) : providerId;

    const expVal =
      payload.yearsExperience !== undefined && payload.yearsExperience !== null
        ? Number.parseInt(String(payload.yearsExperience), 10)
        : payload.experienceYears !== undefined && payload.experienceYears !== null
        ? Number.parseInt(String(payload.experienceYears), 10)
        : null;
    const safeExp = expVal !== null && Number.isFinite(expVal) && expVal >= 0 ? expVal : null;
    const photoUrl =
      payload.profilePhotoUrl !== undefined
        ? payload.profilePhotoUrl
        : typeof payload.avatar === 'string' &&
          (payload.avatar.startsWith('http') || payload.avatar.startsWith('/'))
        ? payload.avatar
        : null;

    await executeStmt(
      conn,
      `UPDATE providers
       SET title = COALESCE(?, title),
           bio = COALESCE(?, bio),
           hourly_rate = COALESCE(?, hourly_rate),
           current_location_name = COALESCE(?, current_location_name),
           avatar = COALESCE(?, avatar),
           profile_photo_url = COALESCE(?, profile_photo_url),
           experience_years = COALESCE(?, experience_years),
           years_experience = COALESCE(?, years_experience)
       WHERE id = ?;`,
      [
        payload.title ?? null,
        payload.bio ?? null,
        payload.hourlyRate ?? null,
        payload.currentLocationName ?? null,
        payload.avatar ?? null,
        photoUrl,
        safeExp,
        safeExp,
        resolvedProvId,
      ]
    );

    if (provRow?.user_id && (payload.name || payload.phone || payload.email)) {
      await executeStmt(
        conn,
        `UPDATE users
         SET name = COALESCE(?, name),
             phone = COALESCE(?, phone),
             email = COALESCE(?, email)
         WHERE uid = ?;`,
        [payload.name ?? null, payload.phone ?? null, payload.email ?? null, provRow.user_id]
      );
    }

    if (Array.isArray(payload.badges)) {
      const seenLower = new Set<string>();
      const uniqueBadges: string[] = [];
      for (const bname of payload.badges) {
        const clean = String(bname || '').trim();
        const key = clean.toLowerCase();
        if (clean && !seenLower.has(key)) {
          seenLower.add(key);
          uniqueBadges.push(clean);
        }
      }

      await executeStmt(conn, 'DELETE FROM provider_badges WHERE provider_id = ?;', [resolvedProvId]);
      for (const clean of uniqueBadges) {
        await executeStmt(
          conn,
          'INSERT IGNORE INTO provider_badges (provider_id, badge_name) VALUES (?, ?);',
          [resolvedProvId, clean]
        );
      }

      const [clinicalSkillRows, serviceSkillRows] = await Promise.all([
        queryAll(conn, 'SELECT id, skill_name FROM clinical_skills;'),
        queryAll(
          conn,
          `SELECT srs.skill_id, sp.name, sp.layman_title
           FROM service_required_skills srs
           JOIN service_pricing sp ON srs.service_id = sp.id;`
        ),
      ]);

      const matchedSkillIds = new Set<string>();
      for (const cs of clinicalSkillRows) {
        const sname = String(cs.skill_name || '').trim().toLowerCase();
        if (sname && seenLower.has(sname) && cs.id) {
          matchedSkillIds.add(String(cs.id));
        }
      }
      for (const srs of serviceSkillRows) {
        const spName = String(srs.name || '').trim().toLowerCase();
        const spLayman = String(srs.layman_title || '').trim().toLowerCase();
        if (
          srs.skill_id &&
          ((spName && seenLower.has(spName)) || (spLayman && seenLower.has(spLayman)))
        ) {
          matchedSkillIds.add(String(srs.skill_id));
        }
      }

      if (matchedSkillIds.size === 0) {
        await executeStmt(conn, 'DELETE FROM provider_skills WHERE provider_id = ?;', [resolvedProvId]);
      } else {
        const skillIdList = Array.from(matchedSkillIds);
        const ph = skillIdList.map(() => '?').join(', ');
        await executeStmt(
          conn,
          `DELETE FROM provider_skills WHERE provider_id = ? AND skill_id NOT IN (${ph});`,
          [resolvedProvId, ...skillIdList]
        );
        for (const sid of skillIdList) {
          await executeStmt(
            conn,
            `INSERT IGNORE INTO provider_skills
               (provider_id, skill_id, proficiency_level, is_verified, verified_at)
             VALUES (?, ?, 'experienced', ?, ?);`,
            [resolvedProvId, sid, 0, null]
          );
        }
      }
    }
  });
  return { id: resolvedProvId, ...payload };
}

export async function addProviderDocument(
  providerId: string,
  docType: string,
  fileName: string
): Promise<Record<string, any>> {
  const docId = `doc-${base36Now()}`;
  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO provider_documents (id, provider_id, doc_type, file_name, status, uploaded_at, created_at)
       VALUES (?, ?, ?, ?, 'pending_review', NOW(), NOW());`,
      [docId, providerId, docType, fileName]
    )
  );
  return {
    id: docId,
    providerId,
    docType,
    fileName,
    status: 'pending_review',
    uploadedAt: new Date().toISOString().slice(0, 10),
  };
}

export async function getReviewsForProvider(providerId: string): Promise<DbRow[]> {
  return withConnection((conn) =>
    queryAll(
      conn,
      `SELECT r.id, r.booking_id, r.rating, r.comment, r.created_at, b.provider_id, b.patient_name
       FROM reviews r
       JOIN bookings b ON r.booking_id = b.id
       WHERE b.provider_id = ?
       ORDER BY r.created_at DESC;`,
      [providerId]
    )
  );
}

export async function createReview(payload: Record<string, any>): Promise<Record<string, any>> {
  const revId = `rev-${base36Now()}`;
  const bookingId = payload.bookingId || payload.booking_id;
  if (!bookingId) {
    throw new Error('bookingId is required to submit a review.');
  }
  const rating = Math.max(1, Math.min(5, Number.parseInt(String(payload.rating || 5), 10) || 5));
  const comment = payload.comment || '';
  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO reviews (id, booking_id, rating, comment, created_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment);`,
      [revId, bookingId, rating, comment]
    )
  );
  return { id: revId, bookingId, rating, comment };
}

async function resolvePatientRecordId(
  conn: DbConnection,
  patientOrUserId: string | null | undefined,
  bookingId: string | null | undefined
): Promise<string | null> {
  if (patientOrUserId) {
    const prow = await queryOne(
      conn,
      `SELECT id FROM patients
       WHERE id = ? OR user_id = ?
       ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END ASC,
                is_primary_profile DESC,
                CASE WHEN relationship_to_user = 'self' THEN 0 ELSE 1 END ASC,
                created_at ASC
       LIMIT 1;`,
      [patientOrUserId, patientOrUserId, patientOrUserId]
    );
    if (prow?.id) return String(prow.id);

    const urow = await queryOne(conn, 'SELECT uid, name, phone FROM users WHERE uid = ? LIMIT 1;', [
      patientOrUserId,
    ]);
    if (urow?.uid) {
      const newPatId = `pat-${urow.uid}`;
      await executeStmt(
        conn,
        `INSERT INTO patients (id, user_id, relationship_to_user, patient_full_name, emergency_contact_phone, is_primary_profile, created_at)
         VALUES (?, ?, 'self', ?, NULL, 1, NOW())
         ;`,
        [newPatId, urow.uid, urow.name || 'Patient']
      );
      return newPatId;
    }
  }
  if (bookingId) {
    const brow = await queryOne(conn, 'SELECT patient_id FROM bookings WHERE id = ? LIMIT 1;', [
      bookingId,
    ]);
    if (brow?.patient_id) return String(brow.patient_id);
  }
  return null;
}

export function extractDoctorAndNotes(
  rawInstructions: string | null | undefined,
  providerName: string | null | undefined = null
): [string, string] {
  const text = (rawInstructions || '').trim();
  let doctor = (providerName || '').trim();
  let notes = text;
  if (text.startsWith('Physician:')) {
    const body = text.slice('Physician:'.length).trim();
    const sepIdx = body.indexOf('|');
    if (sepIdx !== -1) {
      doctor = doctor || body.slice(0, sepIdx).trim();
      notes = body.slice(sepIdx + 1).trim();
    } else {
      doctor = doctor || body;
      notes = '';
    }
  }
  return [doctor || 'Attending Physician', notes];
}

export function extractFileUrlAndName(
  notes: string
): [string | null, string | null, string] {
  const m = notes.match(/\[File:\s*([^|\]]+)(?:\|([^\]]+))?\]/);
  if (m) {
    const fUrl = m[1].trim();
    const fName = (m[2] || '').trim() || null;
    const cleaned = notes.replace(/\[File:\s*[^\]]+\]/g, '').trim();
    return [fUrl, fName, cleaned];
  }
  return [null, null, notes];
}

function formatPrescriptionRow(r: DbRow): Record<string, any> {
  const issuedIso = safeIsoUtc(r.issued_at);
  const [doctor, notes] = extractDoctorAndNotes(r.instructions, r.provider_name);
  const [rawFUrl, rawFName, cleanedNotes] = extractFileUrlAndName(notes);
  const fUrl = r.file_url || rawFUrl || null;
  const fName = r.file_name || rawFName || null;
  const relationship = r.relationship_to_user || 'self';
  const isPrimaryProfile = r.is_primary_profile !== undefined ? Boolean(r.is_primary_profile) : relationship === 'self';
  const isSelf = isPrimaryProfile || relationship === 'self';
  return {
    id: r.id,
    bookingId: r.booking_id ?? null,
    patientId: r.patient_id,
    familyMemberId: isSelf ? null : r.patient_id,
    patientName: r.patient_full_name || '',
    relationship,
    isSelf,
    providerId: r.provider_id ?? null,
    medicationName: r.medication_name,
    name: r.medication_name,
    dosage: r.dosage || 'As directed',
    frequency: r.frequency || 'Once daily',
    doctor,
    instructions: cleanedNotes,
    fileUrl: fUrl,
    fileName: fName,
    durationDays: Number.parseInt(String(r.duration_days || 7), 10) || 7,
    issuedAt: issuedIso,
    date: issuedIso ? issuedIso.slice(0, 10) : new Date().toISOString().slice(0, 10),
  };
}

export async function getPrescriptions(
  patientId: string,
  familyMemberId?: string | null
): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const cleanMemberId = (familyMemberId || '').trim();
    const rows = cleanMemberId
      ? await queryAll(
          conn,
          `SELECT pr.id, pr.booking_id, pr.patient_id, pr.provider_id,
                  pr.medication_name, pr.dosage, pr.frequency,
                  pr.instructions, pr.file_url, pr.file_name, pr.duration_days, pr.issued_at,
                  pt.patient_full_name, pt.relationship_to_user, pt.is_primary_profile,
                  pvu.name AS provider_name
           FROM prescriptions pr
           JOIN patients pt ON pr.patient_id = pt.id
           LEFT JOIN providers pv ON pr.provider_id = pv.id
           LEFT JOIN users pvu ON pv.user_id = pvu.uid
           WHERE (pt.id = ? OR pt.user_id = ?) AND pr.patient_id = ?
           ORDER BY pr.issued_at DESC;`,
          [patientId, patientId, cleanMemberId]
        )
      : await queryAll(
          conn,
          `SELECT pr.id, pr.booking_id, pr.patient_id, pr.provider_id,
                  pr.medication_name, pr.dosage, pr.frequency,
                  pr.instructions, pr.file_url, pr.file_name, pr.duration_days, pr.issued_at,
                  pt.patient_full_name, pt.relationship_to_user, pt.is_primary_profile,
                  pvu.name AS provider_name
           FROM prescriptions pr
           JOIN patients pt ON pr.patient_id = pt.id
           LEFT JOIN providers pv ON pr.provider_id = pv.id
           LEFT JOIN users pvu ON pv.user_id = pvu.uid
           WHERE pt.id = ? OR pt.user_id = ?
           ORDER BY pr.issued_at DESC;`,
          [patientId, patientId]
        );
    return rows.map(formatPrescriptionRow);
  });
}

export async function createPrescription(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const rxId = `rx-${base36Now()}-${randomInt(100, 999)}`;
  const rawPatientId = payload.familyMemberId || payload.family_member_id || payload.patientId || payload.patient_id;
  const bookingId = payload.bookingId || payload.booking_id;
  const providerId = payload.providerId || payload.provider_id;
  const medicationName = String(
    payload.medicationName || payload.medication_name || payload.name || ''
  ).trim();
  if (!medicationName) {
    throw new Error('medicationName is required.');
  }
  const dosage = String(payload.dosage || 'As directed').trim();
  const frequency = String(payload.frequency || 'Once daily').trim();
  const doctor = String(payload.doctor || payload.orderingPhysician || '').trim();
  let rawNotes = String(payload.instructions || payload.notes || '').trim();
  const fileUrl = String(payload.fileUrl || payload.file_url || '').trim();
  const fileName = String(payload.fileName || payload.file_name || '').trim();
  if (fileUrl) {
    const fileTag = fileName ? `[File: ${fileUrl}|${fileName}]` : `[File: ${fileUrl}]`;
    rawNotes = `${fileTag} ${rawNotes}`.trim();
  }
  const instructions = doctor
    ? rawNotes
      ? `Physician: ${doctor} | ${rawNotes}`
      : `Physician: ${doctor}`
    : rawNotes;
  const durationDays = Number.parseInt(String(payload.durationDays || payload.duration_days || 7), 10) || 7;

  let resolvedPatientId: string | null = null;
  let validBookingId: string | null = null;
  let validProviderId: string | null = null;

  const saved = await withTransaction(async (conn) => {
    resolvedPatientId = await resolvePatientRecordId(conn, rawPatientId, bookingId);
    if (!resolvedPatientId) {
      throw new Error('Valid patientId (existing patient or user) is required.');
    }
    if (bookingId) {
      const brow = await queryOne(conn, 'SELECT id FROM bookings WHERE id = ? AND patient_id=? LIMIT 1;', [bookingId,resolvedPatientId]);
      if (!brow) throw new Error('Forbidden: booking does not belong to this profile');
      validBookingId = String(brow.id);
    }
    if (providerId) {
      const pvrow = await queryOne(conn, 'SELECT id FROM providers WHERE id = ? LIMIT 1;', [
        providerId,
      ]);
      if (pvrow) validProviderId = String(pvrow.id);
    }

    await executeStmt(
      conn,
      `INSERT INTO prescriptions
         (id, booking_id, patient_id, provider_id, medication_name, dosage, frequency, instructions, file_url, file_name, duration_days, issued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW());`,
      [
        rxId,
        validBookingId,
        resolvedPatientId,
        validProviderId,
        medicationName,
        dosage,
        frequency,
        instructions,
        fileUrl || null,
        fileName || null,
        durationDays,
      ]
    );
    return queryOne(
      conn,
      `SELECT pr.id, pr.booking_id, pr.patient_id, pr.provider_id,
              pr.medication_name, pr.dosage, pr.frequency,
              pr.instructions, pr.file_url, pr.file_name, pr.duration_days, pr.issued_at,
              pt.patient_full_name, pt.relationship_to_user, pt.is_primary_profile,
              pvu.name AS provider_name
       FROM prescriptions pr
       LEFT JOIN patients pt ON pr.patient_id = pt.id
       LEFT JOIN providers pv ON pr.provider_id = pv.id
       LEFT JOIN users pvu ON pv.user_id = pvu.uid
       WHERE pr.id = ? LIMIT 1;`,
      [rxId]
    );
  });

  if (saved) return formatPrescriptionRow(saved);
  const nowIso = new Date().toISOString();
  return {
    id: rxId,
    bookingId: validBookingId,
    patientId: resolvedPatientId,
    patientName: '',
    relationship: 'self',
    isSelf: true,
    providerId: validProviderId,
    medicationName,
    name: medicationName,
    dosage,
    frequency,
    doctor: doctor || 'Attending Physician',
    instructions: rawNotes,
    fileUrl: fileUrl || null,
    fileName: fileName || null,
    durationDays,
    issuedAt: nowIso,
    date: nowIso.slice(0, 10),
  };
}

export class LinkedPrescriptionError extends Error {}

export async function deletePrescription(
  rxId: string,
  requesterUid: string,
  isAdmin = false
): Promise<{ deleted: boolean; fileUrl: string | null }> {
  return withTransaction(async (conn) => {
    const row = await queryOne(
      conn,
      `SELECT pr.id, pr.file_url, pr.instructions, pr.booking_id, pt.user_id
       FROM prescriptions pr
       JOIN patients pt ON pr.patient_id = pt.id
       WHERE pr.id = ?
       LIMIT 1 FOR UPDATE;`,
      [rxId]
    );
    if (!row) return { deleted: false, fileUrl: null };
    if (!isAdmin && String(row.user_id || '') !== requesterUid) {
      throw new Error('Forbidden: You are not authorized to delete this prescription.');
    }
    if (row.booking_id) throw new LinkedPrescriptionError('Prescription is linked to a booking');
    const fUrl = row.file_url ? String(row.file_url) : null;
    const affected = await executeStmt(conn, 'DELETE FROM prescriptions WHERE id = ? AND booking_id IS NULL;', [rxId]);
    return { deleted: affected > 0, fileUrl: fUrl || null };
  });
}

function formatVitalsHistoryRow(r: DbRow): Record<string, any> {
  const bpSys =
    r.blood_pressure_sys !== null && r.blood_pressure_sys !== undefined
      ? Number.parseInt(String(r.blood_pressure_sys), 10)
      : null;
  const bpDia =
    r.blood_pressure_dia !== null && r.blood_pressure_dia !== undefined
      ? Number.parseInt(String(r.blood_pressure_dia), 10)
      : null;
  const tempC =
    r.temperature_c !== null && r.temperature_c !== undefined ? num(r.temperature_c) : null;
  const tempF =
    tempC !== null ? Math.round(((tempC * 9.0) / 5.0 + 32.0) * 10) / 10 : null;
  return {
    id: r.id,
    patientId: r.patient_id,
    bookingId: r.booking_id,
    bloodPressureSys: bpSys,
    bloodPressureDia: bpDia,
    bloodPressure:
      bpSys !== null && bpDia !== null
        ? `${bpSys}/${bpDia}`
        : bpSys !== null
        ? String(bpSys)
        : null,
    heartRate:
      r.heart_rate !== null && r.heart_rate !== undefined
        ? Number.parseInt(String(r.heart_rate), 10)
        : null,
    temperatureC: tempC,
    temperatureF: tempF,
    spO2:
      r.spo2 !== null && r.spo2 !== undefined ? Number.parseInt(String(r.spo2), 10) : null,
    glucoseMgDl:
      r.glucose_mg_dl !== null && r.glucose_mg_dl !== undefined
        ? Number.parseInt(String(r.glucose_mg_dl), 10)
        : null,
    notes: r.notes || '',
    recordedAt: safeIsoUtc(r.recorded_at),
    updatedAt: safeIsoUtc(r.updated_at), updated_at: safeIsoUtc(r.updated_at),
  };
}

export async function getVitalsHistory(patientId: string): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT vh.*
       FROM patient_vitals_history vh
       LEFT JOIN patients pt ON vh.patient_id = pt.id
       WHERE vh.patient_id = ? OR pt.user_id = ?
       ORDER BY vh.recorded_at DESC,vh.id DESC;`,
      [patientId, patientId]
    );
    return rows.map(formatVitalsHistoryRow);
  });
}

export async function recordVitals(payload: Record<string, any>): Promise<Record<string, any>> {

  const normalized=normalizeVitals(payload);
  const rawPatientId = payload.patientId || payload.patient_id;
  const bookingId = payload.bookingId || payload.booking_id || payload.visitId || payload.visit_id;
  if(typeof bookingId!=='string'||!bookingId.trim())throw new HttpError(400,'A booking or visit ID is required to record vitals');
  const savedVitals = await withTransaction(async (conn) => {
    const visit=await queryOne(conn,`SELECT b.patient_id,b.status,b.checkin_otp_verified_at,b.is_completed_by_patient,p.user_id FROM bookings b JOIN patients p ON p.id=b.patient_id
      WHERE b.id=? AND b.provider_id=? FOR UPDATE`,[bookingId,payload.providerId]);
    if(!visit || (rawPatientId && ![visit.patient_id,visit.user_id].includes(rawPatientId))) throw new NotFoundError('Active visit unavailable');
    const clinicalError=clinicalWriteError(visit);if(clinicalError)throw new HttpError(403,clinicalError);
    return formatVitalsHistoryRow(await saveVisitVitals(conn,visit.patient_id,bookingId,normalized));
  });
  emitRealtimeEvent('vitals_updated',{bookingId,patientId:savedVitals.patientId,providerId:payload.providerId});
  return savedVitals;
}

export async function getSchedules(providerId: string): Promise<DbRow[]> {
  return withConnection((conn) =>
    queryAll(conn, 'SELECT * FROM provider_schedules WHERE provider_id = ?;', [providerId])
  );
}

export async function updateSchedule(payload: Record<string, any>): Promise<Record<string, any>> {
  const schedId = payload.id || globalThis.crypto.randomUUID();
  const day=Number(payload.dayOfWeek);
  if(!Number.isInteger(day)||day<0||day>7) throw new Error('Invalid schedule day');
  const params=[day,payload.startTime || '08:00:00',payload.endTime || '20:00:00',payload.isActive===false?0:1,schedId,payload.providerId];
  await withTransaction(async conn=>{
    const row=await queryOne(conn,'SELECT provider_id FROM provider_schedules WHERE id=? FOR UPDATE',[schedId]);
    if(row && row.provider_id!==payload.providerId) throw new NotFoundError('Schedule unavailable');
    await executeStmt(conn,row?
      'UPDATE provider_schedules SET day_of_week=?,start_time=?,end_time=?,is_active=? WHERE id=? AND provider_id=?':
      'INSERT INTO provider_schedules(day_of_week,start_time,end_time,is_active,id,provider_id) VALUES(?,?,?,?,?,?)',params);
  });
  return { id: schedId, ...payload };
}

export async function getPayouts(providerId: string): Promise<DbRow[]> {
  return withConnection((conn) =>
    queryAll(conn, `
      SELECT id, provider_id, amount, status, payout_method, payout_date, transaction_ref
      FROM payouts WHERE provider_id = ?
      UNION ALL
      SELECT CONCAT('request-',id), provider_id, amount, status, payout_method, requested_at, utr_reference
      FROM provider_payout_requests WHERE provider_id = ?
      ORDER BY payout_date DESC`, [providerId, providerId])
  );
}

export async function getMessages(bookingId: string, uid:string): Promise<DbRow[]> {
  return withConnection(c=>queryAll(c,`SELECT m.* FROM care_messages m JOIN bookings b ON m.booking_id=b.id
    JOIN patients p ON p.id=b.patient_id LEFT JOIN providers v ON v.id=b.provider_id
    WHERE b.id=? AND ? IN (p.user_id,v.user_id) AND ? IN (m.sender_id,m.receiver_id) ORDER BY m.created_at`,[bookingId,uid,uid]));
}

export async function sendMessage(payload: Record<string, any>): Promise<Record<string, any>> {
  const msgId = 'msg-'+base36Now();
  const saved=await withConnection(c=>executeStmt(c,`INSERT INTO care_messages
    (id,booking_id,sender_id,receiver_id,message,is_read,created_at)
    SELECT ?,b.id,?,IF(p.user_id=?,v.user_id,p.user_id),?,0,NOW() FROM bookings b
    JOIN patients p ON p.id=b.patient_id JOIN providers v ON v.id=b.provider_id
    WHERE b.id=? AND ? IN(p.user_id,v.user_id)`,
    [msgId,payload.senderId,payload.senderId,payload.message||'',payload.bookingId,payload.senderId]));
  if(!saved) throw new NotFoundError('Conversation unavailable');
  return { id: msgId, ...payload };
}

async function resolveNotificationUserIds(
  conn: DbConnection,
  userOrProviderId: string
): Promise<string[]> {
  const ids = [userOrProviderId];
  if (userOrProviderId.startsWith('prov-')) {
    const prow = await queryOne(conn, 'SELECT user_id FROM providers WHERE id = ? LIMIT 1;', [
      userOrProviderId,
    ]);
    if (prow?.user_id) ids.push(String(prow.user_id));
  } else {
    const prow = await queryOne(conn, 'SELECT id FROM providers WHERE user_id = ? LIMIT 1;', [
      userOrProviderId,
    ]);
    if (prow?.id) ids.push(String(prow.id));
  }
  return Array.from(new Set(ids));
}

export async function getNotifications(userId: string): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const targetIds = await resolveNotificationUserIds(conn, userId);
    const ph = targetIds.map(() => '?').join(', ');
    const rows = await queryAll(
      conn,
      `SELECT id, user_id, title, body, type, is_read, created_at
       FROM notifications
       WHERE user_id IN (${ph})
       ORDER BY created_at DESC
       LIMIT 60;`,
      targetIds
    );
    const notifs: Record<string, any>[] = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title || 'Notification',
      body: r.body || '',
      type: r.type || 'general',
      isRead: Boolean(r.is_read),
      createdAt: safeIsoUtc(r.created_at),
    }));

    const provIds = targetIds.filter((tid) => tid.startsWith('prov-'));
    if (provIds.length) {
      const provId = provIds[0];
      const offerRows = await queryAll(
        conn,
        `SELECT vda.id, vda.visit_id, vda.outcome, vda.requested_at, vda.responded_at,
                b.service_name, b.patient_name, b.total_amount
         FROM visit_dispatch_attempts vda
         JOIN bookings b ON b.id = vda.visit_id
         WHERE vda.provider_id = ?
         ORDER BY vda.requested_at DESC
         LIMIT 15;`,
        [provId]
      );
      for (const orow of offerRows) {
        const vid = orow.visit_id;
        const outcome = String(orow.outcome || 'pending').toLowerCase();
        let title: string;
        let body: string;
        let isRead: boolean;
        if (outcome === 'pending') {
          title = `Urgent Dispatch Offer · #${vid}`;
          body = `${orow.service_name || 'Care Visit'} for ${orow.patient_name || 'Patient'} (₹${Math.round(num(orow.total_amount))}). Accept within 20s.`;
          isRead = false;
        } else if (outcome === 'accepted') {
          title = `Visit Accepted · #${vid}`;
          body = `You accepted ${orow.service_name || 'Care Visit'} for ${orow.patient_name || 'Patient'}.`;
          isRead = true;
        } else if (outcome === 'declined') {
          title = `Offer Declined · #${vid}`;
          body = `Dispatch offer for ${orow.service_name || 'Care Visit'} was declined and rerouted.`;
          isRead = true;
        } else {
          title = `Dispatch Timed Out · #${vid}`;
          body = `20-second acceptance window expired for ${orow.service_name || 'Care Visit'}.`;
          isRead = true;
        }

        notifs.push({
          id: `vda-notif-${orow.id}`,
          userId: provId,
          bookingId: vid,
          title,
          body,
          type: outcome === 'pending' || outcome === 'accepted' ? 'dispatch' : 'booking',
          isRead,
          createdAt: safeIsoUtc(orow.responded_at || orow.requested_at),
        });
      }
    }

    notifs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return notifs;
  });
}

export async function createNotification(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const notifId = `notif-${base36Now()}-${randomInt(100, 999)}`;
  const uid = String(payload.userId || 'usr-default');
  const title = payload.title || 'Alert';
  const body = payload.body || '';
  const ntype = payload.type || 'general';
  await withConnection(async (conn) => {
    const resolved = await resolveNotificationUserIds(conn, uid);
    const targetUid = resolved.find((x) => x.startsWith('usr-')) || uid;
    await executeStmt(
      conn,
      `INSERT INTO notifications (id, user_id, title, body, type, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, NOW());`,
      [notifId, targetUid, title, body, ntype]
    );
  });
  return {
    id: notifId,
    userId: uid,
    title,
    body,
    type: ntype,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
}

export async function markNotificationRead(notifId: string, uid:string): Promise<Record<string, any>> {
  if (!notifId.startsWith('vda-notif-')) {
    await withConnection((conn) =>
      executeStmt(conn, 'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?;', [notifId,uid])
    );
  }
  return { id: notifId, isRead: true };
}

export async function markAllNotificationsRead(userId: string): Promise<Record<string, any>> {
  await withConnection(async (conn) => {
    const targetIds = await resolveNotificationUserIds(conn, userId);
    const ph = targetIds.map(() => '?').join(', ');
    await executeStmt(
      conn,
      `UPDATE notifications SET is_read = 1 WHERE user_id IN (${ph});`,
      targetIds
    );
  });
  return { success: true };
}

export async function clearNotifications(userId: string): Promise<Record<string, any>> {
  await withConnection(async (conn) => {
    const targetIds = await resolveNotificationUserIds(conn, userId);
    const ph = targetIds.map(() => '?').join(', ');
    await executeStmt(
      conn,
      `DELETE FROM notifications WHERE user_id IN (${ph});`,
      targetIds
    );
  });
  return { success: true };
}

function formatCartRow(r: DbRow): Record<string, any> {
  return {
    revision:Number(r.revision),
    id: r.id,
    userId: r.user_id,
    serviceId: r.service_id,
    quantity: Number.parseInt(String(r.quantity || 1), 10) || 1,
    name: r.service_name || r.layman_title || '',
    laymanTitle: r.layman_title || r.service_name || '',
    laymanSubtitle: r.layman_subtitle || 'Home Visit',
    subtitle: r.layman_subtitle || 'Home Visit',
    category: r.category_code || 'injections',
    price: r.price !== null && r.price !== undefined ? num(r.price) : 0.0,
    duration: r.duration || '',
    baseAmountLabel: r.base_amount_label || 'per visit',
    createdAt: safeIsoUtc(r.created_at),
  };
}

export async function getCart(userId: string): Promise<Record<string, any>[]> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT ci.id, ci.user_id, ci.service_id, ci.quantity, ci.revision, ci.created_at,
              sp.name AS service_name, sp.layman_title, sp.layman_subtitle,
              sp.price, sp.duration, sp.base_amount_label,
              sc.category_code
       FROM cart_items ci
       JOIN service_pricing sp ON ci.service_id = sp.id
       LEFT JOIN service_categories sc ON sp.category_id = sc.id
       WHERE ci.user_id = ?
       ORDER BY ci.created_at ASC;`,
      [userId]
    );
    return rows.map(formatCartRow);
  });
}

export async function addCartItem(item: Record<string, any>): Promise<Record<string, any>> {
  let uid = String(item.userId || item.user_id || '').trim();
  const serviceId = String(item.serviceId || item.service_id || '').trim();
  if (!serviceId) {
    throw new Error('serviceId is required.');
  }
  const qty = Math.max(1, Number.parseInt(String(item.quantity || 1), 10) || 1);
  const itemId = 'cart-'+globalThis.crypto.randomUUID();

  const saved = await withTransaction(async (conn) => {
    if (!uid || !await queryOne(conn,'SELECT uid FROM users WHERE uid=?',[uid])) throw new Error('An active account is required');
    const svcRow = await queryOne(conn, 'SELECT id FROM service_pricing WHERE id = ? LIMIT 1;', [
      serviceId,
    ]);
    if (!svcRow) {
      throw new Error(`Service '${serviceId}' does not exist.`);
    }

    await executeStmt(
      conn,
      `INSERT INTO cart_items (id, user_id, service_id, quantity, created_at)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity), revision=revision+1;`,
      [itemId, uid, serviceId, qty]
    );

    return queryOne(
      conn,
      `SELECT ci.id, ci.user_id, ci.service_id, ci.quantity, ci.revision, ci.created_at,
              sp.name AS service_name, sp.layman_title, sp.layman_subtitle,
              sp.price, sp.duration, sp.base_amount_label,
              sc.category_code
       FROM cart_items ci
       JOIN service_pricing sp ON ci.service_id = sp.id
       LEFT JOIN service_categories sc ON sp.category_id = sc.id
       WHERE ci.user_id = ? AND ci.service_id = ?
       LIMIT 1;`,
      [uid, serviceId]
    );
  });

  return saved ? formatCartRow(saved) : { id: itemId, userId: uid, serviceId, quantity: qty };
}

export class NotFoundError extends Error {}

export async function updateCartItemQuantity(
  itemId: string,
  options: { delta?: number | null; quantity?: number | null; userId?: string | null } = {}
): Promise<Record<string, any>> {
  const { delta = null, quantity = null, userId = null } = options;
  return withTransaction(async (conn) => {
    const existing = userId
      ? await queryOne(
          conn,
          'SELECT id, quantity FROM cart_items WHERE user_id = ? AND (id = ? OR service_id = ?) LIMIT 1 FOR UPDATE;',
          [userId, itemId, itemId]
        )
      : await queryOne(
          conn,
          'SELECT id, quantity FROM cart_items WHERE id = ? OR service_id = ? LIMIT 1 FOR UPDATE;',
          [itemId, itemId]
        );
    if (!existing) {
      throw new NotFoundError(`Cart item '${itemId}' not found.`);
    }
    const actualId = String(existing.id);
    let newQty: number;
    if (quantity !== null && quantity !== undefined) {
      newQty = Math.max(1, Number.parseInt(String(quantity), 10) || 1);
    } else if (delta !== null && delta !== undefined) {
      newQty = Math.max(
        1,
        (Number.parseInt(String(existing.quantity || 1), 10) || 1) +
          (Number.parseInt(String(delta), 10) || 0)
      );
    } else {
      newQty = Math.max(1, (Number.parseInt(String(existing.quantity || 1), 10) || 1) + 1);
    }
    await executeStmt(conn, 'UPDATE cart_items SET quantity = ?,revision=revision+1 WHERE id = ?;', [
      newQty,
      actualId,
    ]);
    const updated = await queryOne(
      conn,
      `SELECT ci.id, ci.user_id, ci.service_id, ci.quantity, ci.revision, ci.created_at,
              sp.name AS service_name, sp.layman_title, sp.layman_subtitle,
              sp.price, sp.duration, sp.base_amount_label,
              sc.category_code
       FROM cart_items ci
       JOIN service_pricing sp ON ci.service_id = sp.id
       LEFT JOIN service_categories sc ON sp.category_id = sc.id
       WHERE ci.id = ?
       LIMIT 1;`,
      [actualId]
    );
    return updated ? formatCartRow(updated) : { id: actualId, quantity: newQty };
  });
}

export async function removeCartItem(
  itemId: string,
  userId: string | null = null
): Promise<Record<string, any>> {
  const affected = await withConnection((conn) =>
    userId
      ? executeStmt(
          conn,
          'DELETE FROM cart_items WHERE user_id = ? AND (id = ? OR service_id = ?);',
          [userId, itemId, itemId]
        )
      : executeStmt(conn, 'DELETE FROM cart_items WHERE id = ? OR service_id = ?;', [
          itemId,
          itemId,
        ])
  );
  return { success: true, id: itemId, deleted: affected > 0 };
}

export async function clearCart(userId: string): Promise<Record<string, any>> {
  const affected = await withConnection((conn) =>
    executeStmt(conn, 'DELETE FROM cart_items WHERE user_id = ?;', [userId])
  );
  return { success: true, deletedCount: affected };
}

function decodeConfigValue(rawVal: unknown): any {
  if (rawVal === null || rawVal === undefined) return null;
  const s = String(rawVal).trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s.startsWith('{') || s.startsWith('[')) {
    try {
      return JSON.parse(s);
    } catch {
      return rawVal;
    }
  }
  return rawVal;
}

function encodeConfigValue(val: unknown): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (val !== null && typeof val === 'object') return JSON.stringify(val);
  return val === null || val === undefined ? '' : String(val);
}

export async function getAppConfig(): Promise<Record<string, any>> {
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      "SELECT config_key, config_value FROM app_config WHERE config_key='maintenanceMode'"
    );
    const config: Record<string, any> = {};
    for (const r of rows) {
      if (r.config_key) {
        config.maintenanceMode = decodeConfigValue(r.config_value) === true;
      }
    }
    if (!('maintenanceMode' in config)) {
      config.maintenanceMode = false;
    }
    return config;
  });
}

export async function updateAppConfig(
  key: string,
  value: unknown
): Promise<Record<string, any>> {
  const encoded = encodeConfigValue(value);
  await withConnection((conn) =>
    executeStmt(
      conn,
      `INSERT INTO app_config (config_key, config_value, updated_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE config_value = VALUES(config_value), updated_at = NOW();`,
      [key, encoded]
    )
  );
  return { success: true, key, value };
}

export async function ipGeocode(): Promise<Record<string, any>> {
  try {
    const r = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const d = (await r.json()) as Record<string, any>;
      if (d?.success) {
        return {
          success: true,
          latitude: d.latitude,
          longitude: d.longitude,
          city: d.city,
          region: d.region,
          postal: d.postal,
          country: d.country,
        };
      }
    }
    const r2 = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(4000) });
    if (r2.ok) {
      const d = (await r2.json()) as Record<string, any>;
      if (d?.latitude) {
        return {
          success: true,
          latitude: d.latitude,
          longitude: d.longitude,
          city: d.city,
          region: d.region,
          postal: d.postal,
          country: d.country_name,
        };
      }
    }
  } catch {
    // Ignore outbound lookup timeout/errors
  }
  return {
    success: false,
    error: 'Unable to determine location from IP address',
  };
}

export async function getMyAppFeedback(
  userId: string,
  userRole?: string | null
): Promise<Record<string, any> | null> {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return null;
  const cleanRole = userRole ? String(userRole).trim().toLowerCase() : '';
  return withConnection(async (conn) => {
    const row =
      cleanRole === 'patient' || cleanRole === 'provider'
        ? await queryOne(
            conn,
            `SELECT af.id, af.user_id, af.user_role, af.rating, af.category, af.categories,
                    af.comment, af.app_version, af.created_at, af.updated_at,
                    u.name AS user_name
             FROM app_feedback af
             LEFT JOIN users u ON af.user_id = u.uid
             WHERE af.user_id = ? AND af.user_role = ?
             ORDER BY af.created_at DESC
             LIMIT 1;`,
            [cleanUid, cleanRole]
          )
        : await queryOne(
            conn,
            `SELECT af.id, af.user_id, af.user_role, af.rating, af.category, af.categories,
                    af.comment, af.app_version, af.created_at, af.updated_at,
                    u.name AS user_name
             FROM app_feedback af
             LEFT JOIN users u ON af.user_id = u.uid
             WHERE af.user_id = ?
             ORDER BY COALESCE(af.updated_at, af.created_at) DESC
             LIMIT 1;`,
            [cleanUid]
          );
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      userRole: row.user_role,
      userName: row.user_name || '',
      rating: Number.parseInt(String(row.rating || 0), 10) || 0,
      category: row.category || 'Other',
      categories: readFeedbackCategories(row.categories,row.category),
      comment: row.comment || '',
      appVersion: row.app_version || '',
      createdAt: safeIsoUtc(row.created_at),
      updatedAt: safeIsoUtc(row.updated_at) || safeIsoUtc(row.created_at),
    };
  });
}

export async function submitAppFeedback(
  payload: Record<string, any>
): Promise<Record<string, any>> {
  const userId = String(payload.userId || payload.user_id || '').trim();
  const userRole = String(payload.userRole || payload.user_role || '').trim().toLowerCase();
  const categories = validateFeedbackCategories(payload.categories ?? [String(payload.category || '').trim()]);
  const category = categories[0];
  const comment = String(payload.comment || '').trim() || null;
  const appVersion =
    String(payload.appVersion || payload.app_version || '1.0.0')
      .trim()
      .slice(0, 32) || null;

  if (!userId) throw new Error('userId is required.');
  if (userRole !== 'patient' && userRole !== 'provider') {
    throw new Error("userRole must be 'patient' or 'provider'.");
  }
  if (!category || category.length > 50) {
    throw new Error('category is required and must be 50 characters or fewer.');
  }
  const rating = Number.parseInt(String(payload.rating), 10);
  if (!Number.isFinite(rating) || String(payload.rating) === '' || rating < 1 || rating > 5) {
    throw new Error('rating must be between 1 and 5.');
  }

  const fbId = `afb-${base36Now()}-${randomInt(100, 999)}`;
  return withTransaction(async (conn) => {
    const uRow = await queryOne(
      conn,
      'SELECT uid, name, email, phone, role FROM users WHERE uid = ? LIMIT 1;',
      [userId]
    );
    if (!uRow) {
      throw new NotFoundError(`User '${userId}' not found.`);
    }
    const existing = await queryOne(
      conn,
      'SELECT id FROM app_feedback WHERE user_id = ? AND user_role = ? LIMIT 1;',
      [userId, userRole]
    );
    const isUpdated = Boolean(existing?.id);
    await executeStmt(
      conn,
      `INSERT INTO app_feedback (id, user_id, user_role, rating, category, categories, comment, app_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         rating = VALUES(rating),
         category = VALUES(category),
         categories = VALUES(categories),
         comment = VALUES(comment),
         app_version = VALUES(app_version),
         updated_at = NOW();`,
      [fbId, userId, userRole, rating, category, JSON.stringify(categories), comment, appVersion]
    );
    const saved = await queryOne(
      conn,
      'SELECT id, user_id, user_role, rating, category, categories, comment, app_version, created_at, updated_at FROM app_feedback WHERE user_id = ? AND user_role = ? LIMIT 1;',
      [userId, userRole]
    );
    return {
      id: saved?.id || fbId,
      userId,
      userRole,
      userName: uRow.name || '',
      rating,
      category,
      categories,
      comment: comment || '',
      appVersion: appVersion || '',
      isUpdated,
      createdAt: safeIsoUtc(saved?.created_at) || new Date().toISOString(),
      updatedAt: safeIsoUtc(saved?.updated_at) || safeIsoUtc(saved?.created_at) || new Date().toISOString(),
    };
  });
}

export async function listAdminAppFeedback(
  role?: string | null,
  rating?: number | null
): Promise<Record<string, any>> {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const cleanRole = role ? String(role).trim().toLowerCase() : '';
  if (cleanRole === 'patient' || cleanRole === 'provider') {
    clauses.push('af.user_role = ?');
    params.push(cleanRole);
  } else if (cleanRole && cleanRole !== 'all') {
    throw new Error("role filter must be 'patient' or 'provider'.");
  }

  if (rating !== null && rating !== undefined) {
    if (rating < 1 || rating > 5) {
      throw new Error('rating filter must be between 1 and 5.');
    }
    clauses.push('af.rating = ?');
    params.push(rating);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return withConnection(async (conn) => {
    const rows = await queryAll(
      conn,
      `SELECT af.id, af.user_id, af.user_role, af.rating, af.category, af.categories,
              af.comment, af.app_version, af.created_at,
              u.name AS user_name, u.email AS user_email, u.phone AS user_phone
       FROM app_feedback af
       LEFT JOIN users u ON af.user_id = u.uid
       ${whereSql}
       ORDER BY af.created_at DESC
       LIMIT 200;`,
      params
    );
    const statsRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS total_count,
              ROUND(AVG(af.rating), 2) AS avg_rating,
              SUM(CASE WHEN af.user_role = 'patient' THEN 1 ELSE 0 END) AS patient_count,
              SUM(CASE WHEN af.user_role = 'provider' THEN 1 ELSE 0 END) AS provider_count
       FROM app_feedback af
       ${whereSql};`,
      params
    );

    const items = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userRole: r.user_role,
      userName: r.user_name || 'User',
      userEmail: r.user_email || '',
      userPhone: r.user_phone || '',
      rating: Number.parseInt(String(r.rating || 0), 10) || 0,
      category: r.category || 'Other',
      categories: readFeedbackCategories(r.categories,r.category),
      comment: r.comment || '',
      appVersion: r.app_version || '',
      createdAt: safeIsoUtc(r.created_at),
    }));
    const totalCount = Number(statsRow?.total_count || 0);
    const avgRating =
      statsRow?.avg_rating !== null && statsRow?.avg_rating !== undefined
        ? num(statsRow.avg_rating)
        : null;
    const patientCount = Number(statsRow?.patient_count || 0);
    const providerCount = Number(statsRow?.provider_count || 0);
    return {
      feedback: items,
      total: totalCount,
      averageRating: avgRating,
      byRole: {
        patient: patientCount,
        provider: providerCount,
      },
      summary: {
        total: totalCount,
        averageRating: avgRating,
        patientCount,
        providerCount,
      },
    };
  });
}

export async function submitVisitReview(
  bookingId: string,
  payload: Record<string, any>,
  requesterId: string | null = null
): Promise<Record<string, any>> {
  const rating = Number.parseInt(String(payload.rating), 10);
  if (!Number.isFinite(rating) || String(payload.rating) === '' || rating < 1 || rating > 5) {
    return {
      success: false,
      httpStatus: 400,
      error: 'rating must be between 1 and 5.',
    };
  }

  const rawTags = payload.tags || [];
  let tagsList: string[] = [];
  if (typeof rawTags === 'string') {
    tagsList = rawTags
      .split(',')
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  } else if (Array.isArray(rawTags)) {
    tagsList = rawTags
      .map((t) => String(t).trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  }

  const reviewText =
    String(payload.reviewText || payload.review_text || payload.comment || '').trim() || null;
  const reqActor = String(
    requesterId ||
      payload.patientId ||
      payload.patient_id ||
      payload.userId ||
      payload.user_id ||
      ''
  ).trim();

  const txResult = await withTransaction(async (conn) => {
    const booking = await queryOne(conn, 'SELECT * FROM bookings WHERE id = ? FOR UPDATE;', [
      bookingId,
    ]);
    if (!booking) {
      await conn.rollback();
      return { success: false, httpStatus: 404, error: `Booking '${bookingId}' not found.` };
    }

    const statusLower = String(booking.status || '').toLowerCase();
    if (statusLower !== 'completed') {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 409,
        error: 'Visit reviews can only be submitted after the visit is completed.',
      };
    }

    const providerId = booking.provider_id;
    if (!providerId) {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 409,
        error: 'Cannot review a visit without an assigned care specialist.',
      };
    }

    const bookingPatientId = booking.patient_id;
    if (bookingPatientId) {
      if (!reqActor) {
        await conn.rollback();
        return {
          success: false,
          httpStatus: 403,
          error: 'You are not authorized to review this visit.',
        };
      }
      let matches =
        bookingPatientId === reqActor || bookingPatientId === `pat-${reqActor}`;
      if (!matches) {
        const patRow = await queryOne(
          conn,
          'SELECT id FROM patients WHERE id = ? AND (id = ? OR user_id = ?) LIMIT 1;',
          [bookingPatientId, reqActor, reqActor]
        );
        if (patRow) matches = true;
      }
      if (!matches && booking.patient_phone) {
        const normRow = normalizeLast10Digits(booking.patient_phone);
        const normReq = normalizeLast10Digits(reqActor);
        if (normRow && normReq && normRow === normReq) {
          matches = true;
        } else if (normRow) {
          const uRow = await queryOne(conn, 'SELECT phone FROM users WHERE uid = ? LIMIT 1;', [
            reqActor,
          ]);
          const normU = normalizeLast10Digits(uRow?.phone);
          if (normU && normU === normRow) matches = true;
        }
      }
      if (!matches) {
        await conn.rollback();
        return {
          success: false,
          httpStatus: 403,
          error: 'You are not authorized to review this visit.',
        };
      }
    }

    const existing = await queryOne(
      conn,
      'SELECT id FROM visit_reviews WHERE booking_id = ? FOR UPDATE;',
      [bookingId]
    );
    if (existing) {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 409,
        error: 'A review has already been submitted for this visit.',
      };
    }

    const resolvedPatientId =
      bookingPatientId || (await resolvePatientRecordId(conn, reqActor, bookingId));
    if (!resolvedPatientId) {
      await conn.rollback();
      return {
        success: false,
        httpStatus: 400,
        error: 'Unable to resolve patient profile for this review.',
      };
    }

    const revId = `vrev-${base36Now()}-${randomInt(100, 999)}`;
    try {
      await executeStmt(
        conn,
        `INSERT INTO visit_reviews (id, booking_id, patient_id, provider_id, rating, tags, review_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW());`,
        [
          revId,
          bookingId,
          resolvedPatientId,
          providerId,
          rating,
          JSON.stringify(tagsList),
          reviewText,
        ]
      );
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
        await conn.rollback();
        return {
          success: false,
          httpStatus: 409,
          error: 'A review has already been submitted for this visit.',
        };
      }
      throw err;
    }

    const statsRow = await queryOne(
      conn,
      'SELECT ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS cnt FROM visit_reviews WHERE provider_id = ?;',
      [providerId]
    );
    const avgRating =
      statsRow?.avg_rating !== null && statsRow?.avg_rating !== undefined
        ? num(statsRow.avg_rating)
        : rating;
    const totalReviews = Number(statsRow?.cnt || 1);
    await executeStmt(
      conn,
      'UPDATE providers SET average_rating = ?, total_reviews = ? WHERE id = ?;',
      [avgRating, totalReviews, providerId]
    );

    const createdRev = await queryOne(conn, 'SELECT * FROM visit_reviews WHERE id = ? LIMIT 1;', [
      revId,
    ]);
    const updatedBookingRow = await queryOne(
      conn,
      'SELECT * FROM bookings WHERE id = ? LIMIT 1;',
      [bookingId]
    );
    const enrichedBooking = updatedBookingRow
      ? await redactAndEnrichBooking(conn, mapBookingRow(updatedBookingRow))
      : null;

    const reviewDto = {
      id: revId,
      bookingId,
      patientId: resolvedPatientId,
      providerId,
      rating,
      tags: tagsList,
      reviewText: reviewText || '',
      createdAt: safeIsoUtc(createdRev?.created_at) || new Date().toISOString(),
    };
    return {
      success: true,
      httpStatus: 201,
      review: reviewDto,
      providerStats: {
        providerId,
        averageRating: avgRating,
        totalReviews,
      },
      booking: enrichedBooking,
    };
  });

  if (txResult.success && txResult.review) {
    emitRealtimeEvent('booking_reviewed', {
      bookingId,
      providerId: txResult.review.providerId,
      patientId: txResult.review.patientId,
      rating: txResult.review.rating,
      review: txResult.review,
      providerStats: txResult.providerStats,
      booking: txResult.booking,
    });
  }

  return txResult;
}
