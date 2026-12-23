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
export async function listAdminCatalog(opts: {
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { category = 'all', search = '', page = 1, limit = 50 } = opts;
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (category && category.toLowerCase() !== 'all') {
    clauses.push('sc.category_code = ?');
    params.push(category.trim());
  }
  if (search && search.trim()) {
    const like = `%${search.trim()}%`;
    clauses.push("(s.name LIKE ? OR COALESCE(s.layman_title,'') LIKE ? OR s.id LIKE ?)");
    params.push(like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  return withConnection(async (conn) => {
    const countRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS cnt FROM service_pricing s JOIN service_categories sc ON s.category_id = sc.id ${whereSql};`,
      params
    );
    const total = Number(countRow?.cnt || 0);
    const [rows, categories] = await Promise.all([
      queryAll(
        conn,
        `SELECT s.*, sc.category_code, sc.sub_category_name
         FROM service_pricing s
         JOIN service_categories sc ON s.category_id = sc.id
         ${whereSql}
         ORDER BY sc.id ASC, s.name ASC
         LIMIT ? OFFSET ?;`,
        [...params, limit, offset]
      ),
      queryAll(
        conn,
        'SELECT id, category_code, sub_category_name, consumer_group_title FROM service_categories ORDER BY id ASC;'
      ),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        categoryId: r.category_id,
        categoryCode: r.category_code,
        subCategoryName: r.sub_category_name,
        name: r.name,
        laymanTitle: r.layman_title || r.name,
        price: Number.parseInt(String(r.price || 0), 10) || 0,
        baseAmountLabel: r.base_amount_label || 'per visit',
        duration: r.duration || '45 mins',
        serviceType: r.service_type || 'Home Visit',
        description: r.description || '',
        requiresPrescription: Boolean(r.requires_prescription),
        popular: Boolean(r.popular),
      })),
      categories: categories.map((c) => ({
        id: c.id,
        categoryCode: c.category_code,
        subCategoryName: c.sub_category_name,
        consumerGroupTitle: c.consumer_group_title || c.sub_category_name,
      })),
      ...pagination(page, limit, total),
    };
  });
}

export async function createAdminService(
  admin: AdminPrincipal,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const name = String(payload.name || payload.title || '').trim();
  if (!name) throw new HttpError(400, 'Service name is required.');
  const price = Number.parseInt(String(Math.round(num(payload.price))), 10);
  if (price < 0) throw new HttpError(400, 'Price cannot be negative.');

  const sid = String(
    payload.id || `srv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`
  ).trim();
  let categoryId = payload.categoryId;

  await withTransaction(async (conn) => {
    if (!categoryId) {
      const catCode = String(payload.category || payload.categoryCode || '').trim();
      let catRow: DbRow | null = catCode
        ? await queryOne(conn, 'SELECT id FROM service_categories WHERE category_code = ? LIMIT 1;', [
            catCode,
          ])
        : null;
      if (!catRow) {
        catRow = await queryOne(conn, 'SELECT id FROM service_categories ORDER BY id ASC LIMIT 1;');
      }
      categoryId = catRow ? catRow.id : 1;
    }

    await executeStmt(
      conn,
      `INSERT INTO service_pricing
         (id, category_id, name, layman_title, layman_subtitle, price, base_amount_label,
          duration, service_type, description, popular, requires_prescription)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        sid,
        Number.parseInt(String(categoryId), 10) || 1,
        name,
        String(payload.laymanTitle || name).trim(),
        String(payload.laymanSubtitle || 'Home Visit').trim(),
        price,
        String(payload.baseAmountLabel || 'per visit').trim(),
        String(payload.duration || '45 mins').trim(),
        String(payload.serviceType || 'Home Visit').trim(),
        String(payload.description || 'Clinical home care procedure.').trim(),
        payload.popular ? 1 : 0,
        payload.requiresPrescription ? 1 : 0,
      ]
    );

    await writeAdminAuditLog(conn, {
      admin,
      action: 'CATALOG_SERVICE_CREATED',
      targetType: 'service_pricing',
      targetId: sid,
      afterState: { name, price, category_id: categoryId },
    });
  });

  return { success: true, id: sid, name, price };
}

export async function updateAdminService(
  admin: AdminPrincipal,
  serviceId: string,
  payload: Record<string, any>
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const existing = await queryOne(
      conn,
      'SELECT * FROM service_pricing WHERE id = ? LIMIT 1 FOR UPDATE;',
      [serviceId]
    );
    if (!existing) throw new HttpError(404, 'Service not found.');

    const nextPrice =
      payload.price !== null && payload.price !== undefined
        ? Number.parseInt(String(Math.round(num(payload.price))), 10)
        : Number.parseInt(String(existing.price), 10);
    if (nextPrice < 0) throw new HttpError(400, 'Price cannot be negative.');

    const nextLabel = String(
      payload.baseAmountLabel || existing.base_amount_label || 'per visit'
    ).trim();
    const nextDuration = String(payload.duration || existing.duration || '45 mins').trim();
    const nextRx =
      'requiresPrescription' in payload
        ? payload.requiresPrescription
          ? 1
          : 0
        : Number(existing.requires_prescription || 0);

    await executeStmt(
      conn,
      `UPDATE service_pricing
       SET price = ?,
           base_amount_label = ?,
           duration = ?,
           requires_prescription = ?
       WHERE id = ?;`,
      [nextPrice, nextLabel, nextDuration, nextRx, serviceId]
    );

    await writeAdminAuditLog(conn, {
      admin,
      action: 'CATALOG_SERVICE_UPDATED',
      targetType: 'service_pricing',
      targetId: serviceId,
      beforeState: {
        price: Number.parseInt(String(existing.price), 10),
        base_amount_label: existing.base_amount_label,
        duration: existing.duration,
        requires_prescription: Boolean(existing.requires_prescription),
      },
      afterState: {
        price: nextPrice,
        base_amount_label: nextLabel,
        duration: nextDuration,
        requires_prescription: Boolean(nextRx),
      },
    });

    return {
      success: true,
      id: serviceId,
      price: nextPrice,
      baseAmountLabel: nextLabel,
      duration: nextDuration,
      requiresPrescription: Boolean(nextRx),
    };
  });
}

export async function deleteAdminService(
  admin: AdminPrincipal,
  serviceId: string
): Promise<Record<string, any>> {
  await ensureAdminSchema();
  return withTransaction(async (conn) => {
    const existing = await queryOne(
      conn,
      'SELECT id, name, price FROM service_pricing WHERE id = ? LIMIT 1 FOR UPDATE;',
      [serviceId]
    );
    if (!existing) throw new HttpError(404, 'Service not found.');
    await executeStmt(conn, 'DELETE FROM service_pricing WHERE id = ?;', [serviceId]);
    await writeAdminAuditLog(conn, {
      admin,
      action: 'CATALOG_SERVICE_DELETED',
      targetType: 'service_pricing',
      targetId: serviceId,
      beforeState: {
        name: existing.name,
        price: Number.parseInt(String(existing.price || 0), 10),
      },
    });
    return { success: true, id: serviceId, deleted: true };
  });
}

export async function listAdminAuditLogs(opts: {
  targetType?: string;
  actionFilter?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    targetType = 'all',
    actionFilter = '',
    search = '',
    page = 1,
    limit = 30,
  } = opts;
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (targetType && targetType.toLowerCase() !== 'all') {
    clauses.push('l.target_type = ?');
    params.push(targetType.trim());
  }
  if (actionFilter && actionFilter.trim()) {
    clauses.push('l.action LIKE ?');
    params.push(`%${actionFilter.trim()}%`);
  }
  if (search && search.trim()) {
    const like = `%${search.trim()}%`;
    clauses.push(
      "(l.target_id LIKE ? OR l.action LIKE ? OR COALESCE(l.reason,'') LIKE ? OR COALESCE(u.email,'') LIKE ? OR COALESCE(u.name,'') LIKE ?)"
    );
    params.push(like, like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  return withConnection(async (conn) => {
    const countRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS cnt FROM admin_audit_logs l LEFT JOIN users u ON l.actor_user_id = u.uid ${whereSql};`,
      params
    );
    const total = Number(countRow?.cnt || 0);
    const rows = await queryAll(
      conn,
      `SELECT l.*, u.name AS actor_name, u.email AS actor_email
       FROM admin_audit_logs l
       LEFT JOIN users u ON l.actor_user_id = u.uid
       ${whereSql}
       ORDER BY l.created_at DESC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    return {
      items: rows.map((r) => ({
        id: r.id,
        actorUserId: r.actor_user_id ?? null,
        actorName: r.actor_name || 'System',
        actorEmail: r.actor_email || '',
        actorRole: r.actor_role || 'system',
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        beforeState: safeJsonParse(r.before_state),
        afterState: safeJsonParse(r.after_state),
        reason: r.reason ?? null,
        ipAddress: r.ip_address ?? null,
        createdAt: safeIsoUtc(r.created_at),
      })),
      ...pagination(page, limit, total),
    };
  });
}
