import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { executeStmt, queryAll, queryOne, withConnection, withTransaction } from '../db.ts';
import type { DbConnection } from '../db.ts';
import { ensureAdminSchema } from './adminSchema.ts';
import { ensureAuthSchema } from './authSchema.ts';
import { requestOtp as requestMultiChannelOtp, verifyOtpRecord } from './authService.ts';
import { normalizeEmailOptional, normalizePhoneOptional } from '../utils/authHelpers.ts';

export const ADMIN_ROLES = [
  'super_admin',
  'clinical_verifier',
  'dispatch_ops',
  'finance_admin',
  'support_agent',
] as const;

const ADMIN_ROLE_SET = new Set<string>(ADMIN_ROLES);
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('base64url');
const ACCESS_TOKEN_EXPIRE_MINUTES = 30;
const CHALLENGE_TOKEN_EXPIRE_MINUTES = 5;

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getJwtSecret(): string {
  const envSecret = (process.env.ADMIN_JWT_SECRET || process.env.SECRET_KEY || '').trim();
  if (envSecret && envSecret !== 'super-secret-key-change-this-in-production') {
    return envSecret;
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export const getAdminJwtSecret = getJwtSecret;

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_ACCESS_PASSCODE || '').trim();
}

export function hashPassword(password: string): string {
  if (!password || password.length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }
  return bcrypt.hashSync(password, 12);
}

export function verifyPassword(password: string, hashed: string): boolean {
  if (!password || !hashed) return false;
  try {
    return bcrypt.compareSync(password, hashed);
  } catch {
    return false;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.trim().toUpperCase().replace(/[\s=]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function buildTotpUri(
  email: string,
  secret: string,
  issuer = 'Map2Medic Admin'
): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&digits=6&period=30`;
}

function totpAt(secret: string, counter: number): string {
  const key = decodeBase32(secret);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const digest = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const codeInt =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string, window = 1): boolean {
  const cleanCode = (code || '').trim().replace(/\s+/g, '');
  if (!secret || !/^\d{6}$/.test(cleanCode)) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -window; offset <= window; offset++) {
    const expected = totpAt(secret, currentStep + offset);
    if (
      expected.length === cleanCode.length &&
      crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(expected))
    ) {
      return true;
    }
  }
  return false;
}

function createToken(payload: Record<string, any>, expiresMinutes: number): string {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: `${expiresMinutes}m`,
  });
}

export function createAdminAccessToken(user: Record<string, any>): string {
  return createToken(
    {
      sub: user.uid,
      email: user.email,
      name: user.name,
      role: 'admin',
      adminRole: user.admin_role || 'super_admin',
      jti: crypto.randomUUID(),
      type: 'admin_access',
    },
    ACCESS_TOKEN_EXPIRE_MINUTES
  );
}

export function create2faChallengeToken(user: Record<string, any>): string {
  return createToken(
    {
      sub: user.uid,
      email: user.email,
      type: 'admin_2fa_challenge',
    },
    CHALLENGE_TOKEN_EXPIRE_MINUTES
  );
}

export function decodeToken(token: string, expectedType: string): Record<string, any> {
  let payload: any;
  try {
    payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Invalid or expired admin session token.');
  }
  if (!payload || payload.type !== expectedType) {
    throw new HttpError(401, 'Invalid token scope for this operation.');
  }
  return payload;
}

export interface AdminPrincipal {
  uid: string;
  email: string;
  name: string;
  adminRole: string;
  is2faEnabled: boolean;
  permissions: Set<string>;
  ipAddress: string;
  userAgent: string;
}

export function hasAdminPermission(
  admin: AdminPrincipal,
  resource: string,
  action: string
): boolean {
  if (admin.adminRole === 'super_admin') return true;
  return admin.permissions.has(`${resource}:${action}`);
}

async function loadPermissionsForRole(
  conn: DbConnection,
  roleName: string
): Promise<Set<string>> {
  const rows = await queryAll(
    conn,
    'SELECT resource, action FROM admin_permissions WHERE role_name = ?;',
    [roleName]
  );
  return new Set(rows.map((r) => `${r.resource}:${r.action}`));
}

export interface AdminRequest extends Request {
  admin?: AdminPrincipal;
}

export async function getCurrentAdmin(req: Request): Promise<AdminPrincipal> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    throw new HttpError(401, 'Admin authentication required.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new HttpError(401, 'Admin authentication token missing.');
  }

  const payload = decodeToken(token, 'admin_access');
  const uid = String(payload.sub || '').trim();
  if (!uid) {
    throw new HttpError(401, 'Malformed admin session token.');
  }
  await ensureAdminSchema();

  return withConnection(async (conn) => {
    const revoked = await queryOne(conn, 'SELECT 1 FROM revoked_sessions WHERE digest=UNHEX(SHA2(?,256))', [token]);
    if (revoked) throw new HttpError(401, 'Admin session expired.');
    const user = await queryOne(conn,
      'SELECT uid,email,name,role,admin_role,account_status,is_2fa_enabled FROM users WHERE uid=? LIMIT 1', [uid]);
    if (!user || user.role !== 'admin') {
      throw new HttpError(403, 'Admin role privileges required.');
    }
    if ((user.account_status || 'active') !== 'active') {
      throw new HttpError(403, 'Admin account is suspended or deactivated.');
    }
    const adminRole = String(user.admin_role || '');
    if (!ADMIN_ROLE_SET.has(adminRole)) {
      throw new HttpError(403, 'Invalid administrative sub-role.');
    }
    const perms = await loadPermissionsForRole(conn, adminRole);
    return {
      uid: String(user.uid),
      email: String(user.email),
      name: String(user.name),
      adminRole,
      is2faEnabled: Boolean(user.is_2fa_enabled),
      permissions: perms,
      ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 255),
    };
  });
}

export function requireAdminAuth() {
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    try {
      req.admin = await getCurrentAdmin(req);
      next();
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.statusCode).json({ success: false, detail: err.message, error: err.message });
        return;
      }
      next(err);
    }
  };
}

export function requirePermission(resource: string, action: string) {
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    try {
      const admin = await getCurrentAdmin(req);
      if (!hasAdminPermission(admin, resource, action)) {
        res.status(403).json({
          success: false,
          detail: `Missing required permission: ${resource}:${action}.`,
          error: `Missing required permission: ${resource}:${action}.`,
        });
        return;
      }
      req.admin = admin;
      next();
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.statusCode).json({ success: false, detail: err.message, error: err.message });
        return;
      }
      next(err);
    }
  };
}

export function requireAdminRole(allowedRoles: string[]) {
  const allowed = new Set(allowedRoles);
  return async (req: AdminRequest, res: Response, next: NextFunction) => {
    try {
      const admin = await getCurrentAdmin(req);
      if (admin.adminRole !== 'super_admin' && !allowed.has(admin.adminRole)) {
        res.status(403).json({
          success: false,
          detail: `Role '${admin.adminRole}' is not authorized for this action.`,
          error: `Role '${admin.adminRole}' is not authorized for this action.`,
        });
        return;
      }
      req.admin = admin;
      next();
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.statusCode).json({ success: false, detail: err.message, error: err.message });
        return;
      }
      next(err);
    }
  };
}

export async function writeAdminAuditLog(
  conn: DbConnection,
  opts: {
    admin: AdminPrincipal | null;
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    targetType: string;
    targetId: string;
    beforeState?: Record<string, any> | null;
    afterState?: Record<string, any> | null;
    reason?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<string> {
  const logId = `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const resolvedActor = opts.actorUserId ?? opts.admin?.uid ?? null;
  const resolvedRole = opts.actorRole ?? opts.admin?.adminRole ?? 'system';
  const resolvedIp = opts.ipAddress ?? opts.admin?.ipAddress ?? null;
  const resolvedUa = String(opts.userAgent ?? opts.admin?.userAgent ?? '').slice(0, 255) || null;

  await executeStmt(
    conn,
    `INSERT INTO admin_audit_logs
      (id, actor_user_id, actor_role, action, target_type, target_id,
       before_state, after_state, reason, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW());`,
    [
      logId,
      resolvedActor,
      resolvedRole,
      opts.action,
      opts.targetType,
      opts.targetId,
      opts.beforeState ? JSON.stringify(opts.beforeState) : null,
      opts.afterState ? JSON.stringify(opts.afterState) : null,
      opts.reason ?? null,
      resolvedIp,
      resolvedUa,
    ]
  );
  return logId;
}

export async function getBootstrapStatus(): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const row = await withConnection((conn) =>
    queryOne(
      conn,
      `SELECT COUNT(*) AS cnt
       FROM users
       WHERE role = 'admin'
         AND account_status = 'active'
         AND password_hash IS NOT NULL
         AND password_hash <> '';`
    )
  );
  const hasAdmin = Number(row?.cnt || 0) > 0;
  return {
    bootstrapRequired: !hasAdmin,
    passcodeConfigured: Boolean(getEnvAdminPasscode()),
  };
}

export async function bootstrapFirstAdmin(opts: {
  name: string;
  email: string;
  password: string;
  passcode?: string | null;
  enable2fa?: boolean;
  ipAddress?: string;
  userAgent?: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const cleanName = (opts.name || '').trim();
  const cleanEmail = (opts.email || '').trim().toLowerCase();
  if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
    throw new HttpError(400, 'Valid full name and work email are required.');
  }

  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const provided = Buffer.from((opts.passcode || '').trim());
    const expected = Buffer.from(envPasscode);
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      throw new HttpError(403, 'Invalid admin setup passcode.');
    }
  }

  const pwHash = hashPassword(opts.password);
  const enable2fa = Boolean(opts.enable2fa);
  const totpSecret = enable2fa ? generateTotpSecret() : null;

  const uid = await withTransaction(async (conn) => {
    const existingClaimed = await queryOne(
      conn,
      `SELECT uid FROM users
       WHERE role = 'admin' AND password_hash IS NOT NULL AND password_hash <> ''
       LIMIT 1 FOR UPDATE;`
    );
    if (existingClaimed) {
      throw new HttpError(
        409,
        'Primary Super Admin has already been claimed. Please sign in with your admin credentials.'
      );
    }

    const existingUser = await queryOne(
      conn,
      'SELECT uid, role FROM users WHERE LOWER(email) = ? LIMIT 1;',
      [cleanEmail]
    );

    let resolvedUid: string;
    if (existingUser) {
      resolvedUid = String(existingUser.uid);
      await executeStmt(
        conn,
        `UPDATE users
         SET name = ?,
             role = 'admin',
             admin_role = 'super_admin',
             account_status = 'active',
             password_hash = ?,
             totp_secret = COALESCE(?, totp_secret),
             is_2fa_enabled = ?,
             last_login_at = NOW()
         WHERE uid = ?;`,
        [cleanName, pwHash, totpSecret, enable2fa ? 1 : 0, resolvedUid]
      );
    } else {
      resolvedUid = `adm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      await executeStmt(
        conn,
        `INSERT INTO users
          (uid, email, name, role, admin_role, account_status, password_hash, totp_secret, is_2fa_enabled, last_login_at, created_at)
         VALUES (?, ?, ?, 'admin', 'super_admin', 'active', ?, ?, ?, NOW(), NOW());`,
        [resolvedUid, cleanEmail, cleanName, pwHash, totpSecret, enable2fa ? 1 : 0]
      );
    }

    await writeAdminAuditLog(conn, {
      admin: null,
      actorUserId: resolvedUid,
      actorRole: 'super_admin',
      action: 'ADMIN_BOOTSTRAP_CLAIMED',
      targetType: 'user',
      targetId: resolvedUid,
      afterState: { email: cleanEmail, admin_role: 'super_admin', is_2fa_enabled: enable2fa },
      reason: 'Initial Super Admin account setup',
      ipAddress: opts.ipAddress || 'unknown',
      userAgent: opts.userAgent || '',
    });

    return resolvedUid;
  });

  const token = createAdminAccessToken({
    uid,
    email: cleanEmail,
    name: cleanName,
    admin_role: 'super_admin',
  });

  const result: Record<string, any> = {
    success: true,
    accessToken: token,
    tokenType: 'Bearer',
    expiresInSeconds: ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    admin: {
      uid,
      email: cleanEmail,
      name: cleanName,
      adminRole: 'super_admin',
      is2faEnabled: enable2fa,
      permissions: ['all:*'],
    },
  };
  if (enable2fa && totpSecret) {
    result.totpSetup = {
      secret: totpSecret,
      otpauthUri: buildTotpUri(cleanEmail, totpSecret),
    };
  }
  return result;
}

export async function loginAdminCredentials(opts: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<Record<string, any>> {
  await Promise.all([ensureAdminSchema(), ensureAuthSchema()]);
  const rawIdent = (opts.email || '').trim();
  const cleanIdent = rawIdent.toLowerCase();
  if (!cleanIdent || !opts.password) {
    throw new HttpError(400, 'Username, email, or mobile number and password are required.');
  }

  let normalizedPhone: string | null = null;
  if (!cleanIdent.includes('@') && /[0-9]{6,}/.test(cleanIdent)) {
    try {
      normalizedPhone = normalizePhoneOptional(rawIdent);
    } catch {
      normalizedPhone = null;
    }
  }

  return withConnection(async (conn) => {
    const user = await queryOne(
      conn,
      `SELECT uid, email, name, phone, role, admin_role, account_status, password_hash,
              totp_secret, is_2fa_enabled, failed_login_attempts, locked_until
       FROM users
       WHERE (LOWER(email) = ? OR LOWER(name) = ? OR (? IS NOT NULL AND phone = ?))
         AND role = 'admin'
       ORDER BY (LOWER(email) = ?) DESC
       LIMIT 1;`,
      [cleanIdent, cleanIdent, normalizedPhone, normalizedPhone, cleanIdent]
    );
    const envPasscode = getEnvAdminPasscode();
    if (!user) {
      throw new HttpError(401, 'Invalid admin credentials.');
    }
    if ((user.account_status || 'active') !== 'active') {
      throw new HttpError(403, 'This admin account is suspended.');
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new HttpError(
        429,
        'Admin account temporarily locked due to multiple failed attempts. Try again in 15 minutes.'
      );
    }

    const storedHash = String(user.password_hash || '');
    let pwOk = storedHash ? verifyPassword(opts.password, storedHash) : false;
    if (!pwOk && envPasscode) {
      const provided = Buffer.from(opts.password);
      const expected = Buffer.from(envPasscode);
      if (provided.length === expected.length && crypto.timingSafeEqual(provided, expected)) {
        pwOk = true;
      }
    }
    if (!pwOk) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await executeStmt(
        conn,
        'UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE uid = ?;',
        [attempts, lockUntil, user.uid]
      );
      if (lockUntil) {
        throw new HttpError(
          429,
          'Admin account temporarily locked for 15 minutes due to 5 failed attempts.'
        );
      }
      throw new HttpError(401, 'Invalid admin credentials.');
    }

    await executeStmt(
      conn,
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE uid = ?;',
      [user.uid]
    );

    const adminRole = String(user.admin_role || '');
    if (Boolean(user.is_2fa_enabled) && user.totp_secret) {
      const challengeToken = create2faChallengeToken(user);
      return {
        success: true,
        requires2fa: true,
        challengeToken,
        message: 'Enter the 6-digit authenticator code to complete sign-in.',
      };
    }

    await executeStmt(conn, 'UPDATE users SET last_login_at = NOW() WHERE uid = ?;', [user.uid]);
    const perms = await loadPermissionsForRole(conn, adminRole);
    await writeAdminAuditLog(conn, {
      admin: null,
      actorUserId: String(user.uid),
      actorRole: adminRole,
      action: 'ADMIN_LOGIN',
      targetType: 'user',
      targetId: String(user.uid),
      afterState: { method: 'password' },
      ipAddress: opts.ipAddress || 'unknown',
      userAgent: opts.userAgent || '',
    });

    const token = createAdminAccessToken({ ...user, admin_role: adminRole });
    return {
      success: true,
      requires2fa: false,
      accessToken: token,
      tokenType: 'Bearer',
      expiresInSeconds: ACCESS_TOKEN_EXPIRE_MINUTES * 60,
      admin: {
        uid: user.uid,
        email: user.email,
        name: user.name,
        adminRole,
        is2faEnabled: Boolean(user.is_2fa_enabled),
        permissions: Array.from(perms).sort(),
      },
    };
  });
}

export async function requestAdminEmailOtp(rawEmail: string): Promise<Record<string, any>> {
  await Promise.all([ensureAdminSchema(), ensureAuthSchema()]);
  const normalizedEmail = normalizeEmailOptional(rawEmail);
  if (!normalizedEmail) {
    throw new HttpError(400, 'A valid administrator work email address is required.');
  }
  const result = await requestMultiChannelOtp(normalizedEmail, 'email', { adminOnly: true });
  if (!result.success) {
    throw new HttpError(Number(result.httpStatus || 400), String(result.error || 'Unable to dispatch Admin Email OTP.'));
  }
  return result;
}

export async function verifyAdminEmailOtp(opts: {
  email: string;
  code: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<Record<string, any>> {
  await Promise.all([ensureAdminSchema(), ensureAuthSchema()]);
  const normalizedEmail = normalizeEmailOptional(opts.email);
  if (!normalizedEmail) {
    throw new HttpError(400, 'Administrator email is required.');
  }
  const check = await verifyOtpRecord(normalizedEmail, opts.code, 'email');
  if (!check.ok) {
    throw new HttpError(check.httpStatus, check.error);
  }

  return withConnection(async (conn) => {
    const user = await queryOne(
      conn,
      `SELECT uid, email, name, role, admin_role, account_status, totp_secret, is_2fa_enabled
       FROM users
       WHERE LOWER(email) = ? AND role = 'admin'
       LIMIT 1;`,
      [normalizedEmail]
    );
    if (!user) {
      throw new HttpError(403, 'Administrator account not found.');
    }
    if ((user.account_status || 'active') !== 'active') {
      throw new HttpError(403, 'This admin account is suspended.');
    }

    const adminRole = String(user.admin_role || '');
    if (Boolean(user.is_2fa_enabled) && user.totp_secret) {
      const challengeToken = create2faChallengeToken(user);
      return {
        success: true,
        requires2fa: true,
        challengeToken,
        message: 'Email OTP verified. Enter your 6-digit authenticator code to complete sign-in.',
      };
    }

    await executeStmt(
      conn,
      'UPDATE users SET is_email_verified = 1, last_login_at = NOW() WHERE uid = ?;',
      [user.uid]
    );
    const perms = await loadPermissionsForRole(conn, adminRole);
    await writeAdminAuditLog(conn, {
      admin: null,
      actorUserId: String(user.uid),
      actorRole: adminRole,
      action: 'ADMIN_LOGIN_EMAIL_OTP',
      targetType: 'user',
      targetId: String(user.uid),
      afterState: { method: 'email_otp' },
      ipAddress: opts.ipAddress || 'unknown',
      userAgent: opts.userAgent || '',
    });

    const token = createAdminAccessToken({ ...user, admin_role: adminRole });
    return {
      success: true,
      requires2fa: false,
      accessToken: token,
      tokenType: 'Bearer',
      expiresInSeconds: ACCESS_TOKEN_EXPIRE_MINUTES * 60,
      admin: {
        uid: user.uid,
        email: user.email,
        name: user.name,
        adminRole,
        is2faEnabled: Boolean(user.is_2fa_enabled),
        permissions: Array.from(perms).sort(),
      },
    };
  });
}

export async function verifyAdmin2faChallenge(opts: {
  challengeToken: string;
  code: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<Record<string, any>> {
  await ensureAdminSchema();
  const payload = decodeToken(opts.challengeToken, 'admin_2fa_challenge');
  const uid = String(payload.sub || '').trim();

  return withConnection(async (conn) => {
    const user = await queryOne(
      conn,
      `SELECT uid, email, name, role, admin_role, account_status, totp_secret, is_2fa_enabled
       FROM users
       WHERE uid = ? AND role = 'admin'
       LIMIT 1;`,
      [uid]
    );
    if (!user || (user.account_status || 'active') !== 'active') {
      throw new HttpError(403, 'Admin account unavailable.');
    }
    if (!verifyTotpCode(String(user.totp_secret || ''), opts.code)) {
      throw new HttpError(401, 'Invalid or expired 6-digit authenticator code.');
    }

    const adminRole = String(user.admin_role || '');
    await executeStmt(conn, 'UPDATE users SET last_login_at = NOW() WHERE uid = ?;', [uid]);
    const perms = await loadPermissionsForRole(conn, adminRole);
    await writeAdminAuditLog(conn, {
      admin: null,
      actorUserId: uid,
      actorRole: adminRole,
      action: 'ADMIN_LOGIN_2FA',
      targetType: 'user',
      targetId: uid,
      afterState: { method: 'password+totp' },
      ipAddress: opts.ipAddress || 'unknown',
      userAgent: opts.userAgent || '',
    });

    const token = createAdminAccessToken({ ...user, admin_role: adminRole });
    return {
      success: true,
      accessToken: token,
      tokenType: 'Bearer',
      expiresInSeconds: ACCESS_TOKEN_EXPIRE_MINUTES * 60,
      admin: {
        uid: user.uid,
        email: user.email,
        name: user.name,
        adminRole,
        is2faEnabled: true,
        permissions: Array.from(perms).sort(),
      },
    };
  });
}

export async function setup2faForAdmin(admin: AdminPrincipal): Promise<Record<string, any>> {
  const secret = generateTotpSecret();
  await withConnection((conn) =>
    executeStmt(conn, 'UPDATE users SET totp_secret = ? WHERE uid = ?;', [secret, admin.uid])
  );
  return {
    success: true,
    secret,
    otpauthUri: buildTotpUri(admin.email, secret),
    issuer: 'Map2Medic Admin',
  };
}

export async function enable2faForAdmin(
  admin: AdminPrincipal,
  code: string
): Promise<Record<string, any>> {
  await withConnection(async (conn) => {
    const row = await queryOne(conn, 'SELECT totp_secret FROM users WHERE uid = ? LIMIT 1;', [
      admin.uid,
    ]);
    const secret = String(row?.totp_secret || '');
    if (!secret || !verifyTotpCode(secret, code)) {
      throw new HttpError(400, 'Verification code did not match. Please try again.');
    }
    await executeStmt(conn, 'UPDATE users SET is_2fa_enabled = 1 WHERE uid = ?;', [admin.uid]);
    await writeAdminAuditLog(conn, {
      admin,
      action: 'ADMIN_2FA_ENABLED',
      targetType: 'user',
      targetId: admin.uid,
      afterState: { is_2fa_enabled: true },
    });
  });
  return { success: true, is2faEnabled: true };
}

export async function disable2faForAdmin(
  admin: AdminPrincipal,
  code: string
): Promise<Record<string, any>> {
  await withConnection(async (conn) => {
    const row = await queryOne(
      conn,
      'SELECT totp_secret, is_2fa_enabled FROM users WHERE uid = ? LIMIT 1;',
      [admin.uid]
    );
    const secret = String(row?.totp_secret || '');
    if (Boolean(row?.is_2fa_enabled) && !verifyTotpCode(secret, code)) {
      throw new HttpError(400, 'Enter a valid current 2FA code to disable 2FA.');
    }
    await executeStmt(
      conn,
      'UPDATE users SET is_2fa_enabled = 0, totp_secret = NULL WHERE uid = ?;',
      [admin.uid]
    );
    await writeAdminAuditLog(conn, {
      admin,
      action: 'ADMIN_2FA_DISABLED',
      targetType: 'user',
      targetId: admin.uid,
      afterState: { is_2fa_enabled: false },
    });
  });
  return { success: true, is2faEnabled: false };
}
