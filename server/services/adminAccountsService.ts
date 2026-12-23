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
export async function listAdminUsers(opts: {
  roleFilter?: string;
  statusFilter?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const {
    roleFilter = 'all',
    statusFilter = 'all',
    search = '',
    page = 1,
    limit = 20,
  } = opts;
  const clauses: string[] = [];
  const params: unknown[] = [];

  const normRole = (roleFilter || 'all').trim().toLowerCase();
  if (['patient', 'provider', 'admin'].includes(normRole)) {
    clauses.push('u.role = ?');
    params.push(normRole);
  }
  const normStatus = (statusFilter || 'all').trim().toLowerCase();
  if (VALID_USER_ACCOUNT_STATUSES.has(normStatus)) {
    clauses.push("COALESCE(u.account_status, 'active') = ?");
    params.push(normStatus);
  }
  const cleanSearch = (search || '').trim();
  if (cleanSearch) {
    const like = `%${cleanSearch}%`;
    clauses.push(
      "(u.name LIKE ? OR u.email LIKE ? OR COALESCE(u.phone, '') LIKE ? OR u.uid LIKE ?)"
    );
    params.push(like, like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  return withConnection(async (conn) => {
    const countRow = await queryOne(
      conn,
      `SELECT COUNT(*) AS cnt FROM users u ${whereSql};`,
      params
    );
    const total = Number(countRow?.cnt || 0);
    const rows = await queryAll(
      conn,
      `SELECT u.uid, u.email, u.name, u.phone, u.role, u.admin_role, u.account_status,
              u.is_2fa_enabled, u.suspended_reason, u.suspended_at, u.last_login_at, u.created_at,
              p.id AS provider_id, p.verification_status, p.title AS provider_title,
              (SELECT COUNT(*) FROM bookings b WHERE b.patient_id = u.uid OR b.patient_id IN (SELECT id FROM patients pt WHERE pt.user_id = u.uid)) AS patient_bookings_cnt,
              (SELECT COUNT(*) FROM bookings b2 WHERE b2.provider_id = p.id) AS provider_bookings_cnt
       FROM users u
       LEFT JOIN providers p ON p.user_id = u.uid
       ${whereSql}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?;`,
      [...params, limit, offset]
    );

    const items = rows.map((r) => ({
      uid: r.uid,
      name: r.name || '',
      email: r.email || '',
      phone: r.phone || '',
      role: r.role || 'patient',
      adminRole: r.admin_role ?? null,
      accountStatus: r.account_status || 'active',
      is2faEnabled: Boolean(r.is_2fa_enabled),
      suspendedReason: r.suspended_reason ?? null,
      suspendedAt: safeIsoUtc(r.suspended_at),
      lastLoginAt: safeIsoUtc(r.last_login_at),
      providerId: r.provider_id ?? null,
      providerVerificationStatus: r.verification_status ?? null,
      providerTitle: r.provider_title ?? null,
      bookingsCount:
        r.role === 'provider'
          ? Number(r.provider_bookings_cnt || 0)
          : Number(r.patient_bookings_cnt || 0),
      createdAt: safeIsoUtc(r.created_at),
    }));

    return { items, ...pagination(page, limit, total) };
  });
}

export async function updateUserAccountStatus(opts: {
  admin: AdminPrincipal;
  targetUid: string;
  accountStatus: string;
  reason?: string | null;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { admin, targetUid, accountStatus, reason = null } = opts;
  const nextStatus = (accountStatus || '').trim().toLowerCase();
  if (!VALID_USER_ACCOUNT_STATUSES.has(nextStatus)) {
    throw new HttpError(400, 'Invalid accountStatus.');
  }
  if (targetUid === admin.uid && nextStatus !== 'active') {
    throw new HttpError(400, 'You cannot suspend or deactivate your own active admin session.');
  }
  if (['suspended', 'deactivated'].includes(nextStatus) && !(reason || '').trim()) {
    throw new HttpError(400, 'A suspension or deactivation reason is required.');
  }
  const cleanReason = (reason || '').trim() || null;

  await withTransaction(async (conn) => {
    const user = await queryOne(
      conn,
      'SELECT uid, role, account_status FROM users WHERE uid = ? LIMIT 1 FOR UPDATE;',
      [targetUid]
    );
    if (!user) throw new HttpError(404, 'User not found.');
    const prevStatus = String(user.account_status || 'active');

    await executeStmt(
      conn,
      `UPDATE users
       SET account_status = ?,
           suspended_reason = ?,
           suspended_at = CASE WHEN ? IN ('suspended','deactivated') THEN NOW() ELSE NULL END
       WHERE uid = ?;`,
      [nextStatus, nextStatus !== 'active' ? cleanReason : null, nextStatus, targetUid]
    );

    if (user.role === 'provider' && nextStatus !== 'active') {
      await executeStmt(conn, 'UPDATE providers SET is_available = 0 WHERE user_id = ?;', [
        targetUid,
      ]);
    }

    await writeAdminAuditLog(conn, {
      admin,
      action: `USER_ACCOUNT_${nextStatus.toUpperCase()}`,
      targetType: 'user',
      targetId: targetUid,
      beforeState: { account_status: prevStatus },
      afterState: { account_status: nextStatus },
      reason: cleanReason,
    });
  });

  return { success: true, uid: targetUid, accountStatus: nextStatus };
}

export async function createOrUpdateAdminStaff(opts: {
  admin: AdminPrincipal;
  name: string;
  email: string;
  adminRole: string;
  password?: string | null;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const { admin, name, email, adminRole, password = null } = opts;
  const cleanName = (name || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanRole = (adminRole || '').trim().toLowerCase();
  if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
    throw new HttpError(400, 'Valid staff name and email are required.');
  }
  if (!ADMIN_ROLE_SET.has(cleanRole)) {
    throw new HttpError(400, `Invalid adminRole. Allowed: ${ADMIN_ROLES.join(', ')}`);
  }

  const uid = await withTransaction(async (conn) => {
    const existing = await queryOne(
      conn,
      'SELECT uid, role, admin_role FROM users WHERE LOWER(email) = ? LIMIT 1;',
      [cleanEmail]
    );
    let resolvedUid: string;
    let action: string;
    if (existing) {
      resolvedUid = String(existing.uid);
      if (password && password.trim()) {
        await executeStmt(
          conn,
          `UPDATE users SET name = ?, role = 'admin', admin_role = ?, account_status = 'active', password_hash = ? WHERE uid = ?;`,
          [cleanName, cleanRole, hashPassword(password.trim()), resolvedUid]
        );
      } else {
        await executeStmt(
          conn,
          `UPDATE users SET name = ?, role = 'admin', admin_role = ?, account_status = 'active' WHERE uid = ?;`,
          [cleanName, cleanRole, resolvedUid]
        );
      }
      action = 'ADMIN_STAFF_UPDATED';
    } else {
      if (!password || password.trim().length < 8) {
        throw new HttpError(400, 'Initial password (min 8 characters) is required for new staff.');
      }
      resolvedUid = `adm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const pwHash = hashPassword(password.trim());
      await executeStmt(
        conn,
        `INSERT INTO users (uid, email, name, role, admin_role, account_status, password_hash, created_at)
         VALUES (?, ?, ?, 'admin', ?, 'active', ?, NOW());`,
        [resolvedUid, cleanEmail, cleanName, cleanRole, pwHash]
      );
      action = 'ADMIN_STAFF_CREATED';
    }

    await writeAdminAuditLog(conn, {
      admin,
      action,
      targetType: 'user',
      targetId: resolvedUid,
      afterState: { email: cleanEmail, admin_role: cleanRole },
    });
    return resolvedUid;
  });

  return {
    success: true,
    staff: { uid, name: cleanName, email: cleanEmail, adminRole: cleanRole },
  };
}

