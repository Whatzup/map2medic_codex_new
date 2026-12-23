import {validatedDob} from '../../shared/demographics.ts';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { base36Now, normalizeLast10Digits, randomInt } from '../algorithms.ts';
import {
  executeStmt,
  num,
  queryAll,
  queryOne,
  withConnection,
  withTransaction,
  type DbConnection,
  type DbRow,
} from '../db.ts';
import { ensureAdminSchema } from './adminSchema.ts';
import { ensureAuthSchema } from './authSchema.ts';
import { isWhatsAppConfigured, sendWhatsAppOtp } from './whatsappService.ts';
import {
  normalizeEmailOptional,
  normalizeIdentifier,
  normalizePhoneOptional,
  signUserToken,
} from '../utils/authHelpers.ts';

const BCRYPT_ROUNDS = 12;
const OTP_TTL_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export type OtpChannel = 'email' | 'whatsapp' | 'sms';

import {isSmtpConfigured,getMailTransporter,resolveSmtpFrom} from './messagingService.ts';
function isFirebaseAdminConfigured(): boolean {
  return Boolean(
    (process.env.FIREBASE_PROJECT_ID || '').trim() &&
      (process.env.FIREBASE_CLIENT_EMAIL || '').trim() &&
      (process.env.FIREBASE_PRIVATE_KEY || '').trim()
  );
}

function getFirebaseAdminApp(): App {
  if (!isFirebaseAdminConfigured()) {
    throw new Error(
      'Firebase Admin verification is not configured on the server (missing FIREBASE_* credentials).'
    );
  }
  if (!getApps().length) {
    initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_PROJECT_ID!.trim(),
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL!.trim(),
        privateKey: process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g, '\n'),
      }),
    });
  }
  return getApp();
}

export function getAuthCapabilities() {
  const smsProvider = (process.env.SMS_PROVIDER || 'firebase').trim().toLowerCase();
  return {
    emailPassword: true,
    mobilePassword: true,
    emailOtp: isSmtpConfigured(),
    whatsappOtp: isWhatsAppConfigured(),
    smsProvider: smsProvider === 'msg91' ? 'msg91' : 'firebase',
    msg91Configured: Boolean(
      smsProvider === 'msg91' &&
        (process.env.MSG91_AUTH_KEY || '').trim() &&
        (process.env.MSG91_TEMPLATE_ID || '').trim()
    ),
    firebaseAdminConfigured: isFirebaseAdminConfigured(),
  };
}

function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

function verifyPassword(password: string, hashed: string): boolean {
  if (!password || !hashed) return false;
  try {
    return bcrypt.compareSync(password, hashed);
  } catch {
    return false;
  }
}

import {parseCoord} from './identityRules.ts';
async function fetchProviderMeta(
  conn: Parameters<Parameters<typeof withConnection>[0]>[0],
  uid: string,
  userRow?: Record<string, any> | null
): Promise<Record<string, any> | null> {
  let prow = await queryOne(
    conn,
    `SELECT id, title, avatar, experience_years, hourly_rate, is_available,
            current_location_name, verification_status, average_rating, total_reviews
     FROM providers WHERE user_id = ? LIMIT 1;`,
    [uid]
  );
  if (!prow) {
    const provId = `prov-${uid.slice(-12)}`;
    await executeStmt(
      conn,
      `INSERT IGNORE INTO providers
        (id, user_id, title, experience_years, hourly_rate, is_available, current_location_name, verification_status, created_at)
       VALUES (?, ?, 'Registered Nurse (RN)', 2, 55, 1, 'Delhi NCR', 'pending_review', NOW());`,
      [provId, uid]
    );
    prow = await queryOne(
      conn,
      `SELECT id, title, avatar, experience_years, hourly_rate, is_available,
              current_location_name, verification_status, average_rating, total_reviews
       FROM providers WHERE user_id = ? OR id = ? LIMIT 1;`,
      [uid, provId]
    );
  }
  if (!prow) return null;
  return {
    id: prow.id,
    name: userRow?.name || '',
    email: userRow?.email || '',
    phone: userRow?.phone || '',
    title: prow.title,
    avatar: prow.avatar || '',
    experienceYears: Number(prow.experience_years || 1),
    hourlyRate: Number(prow.hourly_rate || 50),
    isAvailable: Boolean(prow.is_available),
    currentLocationName: prow.current_location_name || '',
    verificationStatus: prow.verification_status || 'pending_review',
    rating: Number(prow.average_rating || 0),
    reviewCount: Number(prow.total_reviews || 0),
  };
}

async function recordLoginAudit(
  conn: Parameters<Parameters<typeof withConnection>[0]>[0],
  uid: string,
  status: string,
  ipAddress?: string,
  userAgent?: string
): Promise<void> {
  await executeStmt(
    conn,
    `INSERT INTO user_logins (id, user_id, login_at, ip_address, user_agent, status)
     VALUES (?, ?, NOW(), ?, ?, ?);`,
    [
      `lgn-${base36Now()}-${randomInt(100, 999)}`,
      uid,
      String(ipAddress || 'web-client').slice(0, 95),
      String(userAgent || 'Map2Medic-Web').slice(0, 250),
      status.slice(0, 48),
    ]
  );
}

function formatUserResponse(
  user: Record<string, any>,
  providerMeta?: Record<string, any> | null,
  extra?: Record<string, any>
): Record<string, any> {
  const uid = String(user.uid || user.id);
  const rawRole = String(user.role || 'patient').toLowerCase();
  const role: 'patient' | 'provider' | 'admin' =
    rawRole === 'admin'
      ? 'admin'
      : rawRole === 'provider' || rawRole === 'service_provider'
      ? 'provider'
      : 'patient';

  const userObj: Record<string, any> = {
    id: uid,
    uid,
    name: user.name || '',
    fullName: user.name || '',
    email: user.email || null,
    phone: user.phone || null,
    role,
    is_email_verified: Boolean(user.is_email_verified),
    is_phone_verified: Boolean(user.is_phone_verified),
    is_verified: Boolean(user.is_email_verified || user.is_phone_verified),
    whatsapp_opt_in: user.whatsapp_opt_in === undefined ? true : Boolean(user.whatsapp_opt_in),
    account_status: user.account_status || 'active',
    ...(extra || {}),
  };

  if (providerMeta) {
    userObj.provider = providerMeta;
    userObj.verification_status = providerMeta.verificationStatus || 'pending_review';
  }
  return userObj;
}

// ---------------------------------------------------------------------------
// 1. FULL SIGNUP (Patient or Provider ONLY — Admin self-assignment blocked)
// ---------------------------------------------------------------------------
export async function signupUser(
  payload: Record<string, any>,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<Record<string, any>> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);

  const name = String(payload.fullName || payload.name || '').trim();
  if (!name || name.length < 2) {
    return { success: false, httpStatus: 400, error: 'Full name is required.' };
  }

  let normalizedEmail: string | null = null;
  let normalizedPhone: string | null = null;
  try {
    normalizedEmail = normalizeEmailOptional(payload.email);
    normalizedPhone = normalizePhoneOptional(payload.phone);
  } catch (err: any) {
    return { success: false, httpStatus: 400, error: err?.message || 'Invalid email or mobile number.' };
  }

  if (!normalizedEmail && !normalizedPhone) {
    return {
      success: false,
      httpStatus: 400,
      error: 'At least a valid email address or mobile number is required.',
    };
  }

  const password = String(payload.password || '');
  if (!password || password.length < 8) {
    return {
      success: false,
      httpStatus: 400,
      error: 'Password must be at least 8 characters long.',
    };
  }

  // Strictly block client-supplied role='admin' escalation
  const requestedRole = String(payload.role || 'patient').trim().toLowerCase();
  const role: 'patient' | 'provider' =
    requestedRole === 'provider' || requestedRole === 'service_provider' ? 'provider' : 'patient';

  const licenceNumber = String(payload.licenseNumber || payload.licenceNumber || '').trim();
  if (role === 'provider' && !licenceNumber) {
    return {
      success: false,
      httpStatus: 400,
      error: 'Medical / Nursing license registration number is required for provider accounts.',
    };
  }

  const profession = String(payload.profession || payload.title || 'Registered Nurse (RN)').trim();
  const title = String(payload.title || profession || 'Registered Nurse (RN)').trim();
  const issuingBody = String(payload.issuingBody || '').trim();
  const qualifications = String(payload.qualifications || '').trim();
  const expYears = Math.max(0, Number.parseInt(String(payload.experienceYears || 2), 10) || 2);
  const hourlyRate = Math.max(0, num(payload.hourlyRate, 55));
  const credentialDocUrl = String(payload.credentialDocUrl || '').trim();
  const address = String(payload.address || payload.currentLocationName || '').trim();
  const avatar = String(payload.avatar || '').trim();
  const dob = validatedDob(payload.dateOfBirth);
  const gender = payload.gender ? String(payload.gender).trim() : null;
  const lat = parseCoord(payload.latitude ?? payload.lat);
  const lng = parseCoord(payload.longitude ?? payload.lng);

  const userId = `usr-${crypto.randomUUID()}`;
  const passwordHash = hashPassword(password);
  let providerMeta: Record<string, any> | null = null;

  try {
    providerMeta = await withTransaction<Record<string, any> | null>(async (conn) => {
      if (normalizedEmail) {
        const dupEmail = await queryOne(
          conn,
          'SELECT uid FROM users WHERE LOWER(email) = ? LIMIT 1;',
          [normalizedEmail]
        );
        if (dupEmail) {
          throw new Error('DUPLICATE_ACCOUNT');
        }
      }
      if (normalizedPhone) {
        const dupPhone = await queryOne(
          conn,
          'SELECT uid FROM users WHERE phone = ? LIMIT 1;',
          [normalizedPhone]
        );
        if (dupPhone) {
          throw new Error('DUPLICATE_ACCOUNT');
        }
      }

      await executeStmt(
        conn,
        `INSERT INTO users
          (uid, email, name, phone, whatsapp_opt_in, role, account_status, password_hash,
           is_email_verified, is_phone_verified, last_login_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 0, 0, NOW(), NOW());`,
        [
          userId,
          normalizedEmail,
          name,
          normalizedPhone,
          payload.whatsappOptIn === false ? 0 : 1,
          role,
          passwordHash,
        ]
      );

      if (role === 'patient') {
        const patId = `pat-${userId}`;
        await executeStmt(
          conn,
          `INSERT INTO patients
            (id, user_id, relationship_to_user, patient_full_name, avatar, gender, date_of_birth,
             emergency_contact_phone, is_primary_profile, created_at)
           VALUES (?, ?, 'self', ?, ?, ?, ?, ?, 1, NOW());`,
          [
            patId,
            userId,
            name,
            avatar || null,
            gender,
            dob || null,
            normalizePhoneOptional(payload.emergencyContactPhone) || null,
          ]
        );
        if (address) {
          await executeStmt(
            conn,
            `INSERT INTO user_addresses
              (id, user_id, label, full_address, landmark, latitude, longitude, is_default, is_primary, created_at)
             VALUES (?, ?, 'HOME', ?, '', ?, ?, 1, 1, NOW());`,
            [`addr-${base36Now()}`, userId, address, lat, lng]
          );
        }
      } else {
        const provId = `prov-${userId.slice(-12)}`;
        const profId = `prof-${base36Now()}`;
        await executeStmt(
          conn,
          `INSERT INTO providers
            (id, user_id, title, avatar, experience_years, is_available, current_location_name,
             hourly_rate, date_of_birth, verification_status, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 'pending_review', NOW());`,
          [
            provId,
            userId,
            title,
            avatar || null,
            expYears,
            address || 'Delhi NCR',
            hourlyRate,
            dob || null,
          ]
        );
        await executeStmt(
          conn,
          `INSERT INTO provider_profiles
            (id, user_id, profession, licence_number, issuing_body, qualifications,
             years_of_experience, credential_doc_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW());`,
          [
            profId,
            userId,
            profession,
            licenceNumber,
            issuingBody,
            qualifications,
            expYears,
            credentialDocUrl,
          ]
        );
        const txProviderMeta: Record<string, any> = {
          id: provId,
          name,
          email: normalizedEmail || '',
          phone: normalizedPhone || '',
          title,
          avatar,
          experienceYears: expYears,
          hourlyRate,
          isAvailable: true,
          currentLocationName: address || 'Delhi NCR',
          verificationStatus: 'pending_review',
          rating: 0,
          reviewCount: 0,
        };
        await recordLoginAudit(conn, userId, 'signup_success', reqMeta?.ipAddress, reqMeta?.userAgent);
        return txProviderMeta;
      }

      await recordLoginAudit(conn, userId, 'signup_success', reqMeta?.ipAddress, reqMeta?.userAgent);
      return null;
    });
  } catch (err: any) {
    if (err?.message === 'DUPLICATE_ACCOUNT') {
      return {
        success: false,
        httpStatus: 409,
        error: 'An account with this email or mobile number already exists.',
      };
    }
    throw err;
  }

  const user = formatUserResponse(
    {
      uid: userId,
      name,
      email: normalizedEmail,
      phone: normalizedPhone,
      role,
      account_status: 'active',
      is_email_verified: 0,
      is_phone_verified: 0,
    },
    providerMeta,
    { address }
  );

  const token = signUserToken({
    uid: userId,
    role,
    email: normalizedEmail,
    name,
    providerId: providerMeta?.id || null,
  });

  return {
    success: true,
    httpStatus: 201,
    token,
    user,
    role,
    account_status: 'active',
    verification_status: role === 'provider' ? 'pending_review' : 'verified',
    message:
      role === 'provider'
        ? 'Account registered successfully. Your clinical credentials are queued for administrative verification.'
        : 'Account created successfully! Welcome to Map2Medic.',
  };
}

// ---------------------------------------------------------------------------
// 2. PASSWORD LOGIN (Email or E.164 Mobile, 5-attempt / 15-min lockout)
// ---------------------------------------------------------------------------
export async function loginWithPassword(
  rawIdentifier: string,
  password: string,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<Record<string, any>> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);

  if (!rawIdentifier || !password) {
    return {
      success: false,
      httpStatus: 400,
      error: 'Email/Mobile and password are required.',
    };
  }

  let normalized;
  try {
    normalized = normalizeIdentifier(rawIdentifier);
  } catch (err: any) {
    return {
      success: false,
      httpStatus: 400,
      error: err?.message || 'Enter a valid email address or mobile number.',
    };
  }

  return withConnection(async (conn) => {
    let user: Record<string, any> | null = null;
    if (normalized.type === 'email') {
      user = await queryOne(
        conn,
        'SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1;',
        [normalized.value]
      );
    } else {
      const last10 = normalizeLast10Digits(normalized.value);
      user = await queryOne(
        conn,
        `SELECT * FROM users
         WHERE phone = ?
            OR (LENGTH(?) >= 10 AND RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ?)
         LIMIT 1;`,
        [normalized.value, last10, last10]
      );
    }

    if (!user || !user.password_hash) {
      return {
        success: false,
        httpStatus: 401,
        error: 'Invalid credentials. Please check your details or use OTP sign-in.',
      };
    }

    const accountStatus = String(user.account_status || 'active').toLowerCase();
    if (accountStatus === 'suspended' || accountStatus === 'deactivated') {
      return {
        success: false,
        httpStatus: 403,
        error: 'This account is suspended or deactivated. Contact Map2Medic support.',
      };
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      return {
        success: false,
        httpStatus: 429,
        error: 'Account temporarily locked due to multiple failed attempts. Try again in 15 minutes.',
      };
    }

    const valid = verifyPassword(password, String(user.password_hash));
    if (!valid) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockUntil =
        attempts >= LOCKOUT_MAX_ATTEMPTS
          ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
          : null;
      await executeStmt(
        conn,
        'UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE uid = ?;',
        [attempts, lockUntil, user.uid]
      );
      await recordLoginAudit(
        conn,
        String(user.uid),
        'failed_password',
        reqMeta?.ipAddress,
        reqMeta?.userAgent
      );
      if (lockUntil) {
        return {
          success: false,
          httpStatus: 429,
          error:
            'Account temporarily locked for 15 minutes due to 5 incorrect password attempts.',
        };
      }
      return {
        success: false,
        httpStatus: 401,
        error: 'Invalid credentials. Please check your password and try again.',
      };
    }

    await executeStmt(
      conn,
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE uid = ?;',
      [user.uid]
    );
    await recordLoginAudit(conn, String(user.uid), 'password_login', reqMeta?.ipAddress, reqMeta?.userAgent);

    const providerMeta = ['provider', 'service_provider'].includes(String(user.role).toLowerCase())
      ? await fetchProviderMeta(conn, String(user.uid), user)
      : null;

    const userPayload = formatUserResponse(user, providerMeta);
    const token = signUserToken({
      uid: String(user.uid),
      role: String(user.role),
      email: user.email,
      name: user.name,
      providerId: providerMeta?.id || null,
      adminRole: user.admin_role || null,
    });

    return {
      success: true,
      httpStatus: 200,
      token,
      user: userPayload,
      role: userPayload.role,
      account_status: userPayload.account_status,
      message: 'Login successful.',
    };
  });
}

// ---------------------------------------------------------------------------
// 3. REQUEST OTP (Email SMTP, Meta WhatsApp Cloud API, Firebase/MSG91 SMS)
// ---------------------------------------------------------------------------
export async function requestOtp(
  rawIdentifier: string,
  preferredChannel?: OtpChannel | string,
  options?: { adminOnly?: boolean; purpose?: 'login' | 'password_reset' }
): Promise<Record<string, any>> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);

  if (!rawIdentifier) {
    return { success: false, httpStatus: 400, error: 'Email or mobile number is required.' };
  }

  let normalized;
  try {
    normalized = normalizeIdentifier(rawIdentifier);
  } catch (err: any) {
    return {
      success: false,
      httpStatus: 400,
      error: err?.message || 'Invalid email or mobile number format.',
    };
  }

  let channel: OtpChannel;
  if (normalized.type === 'email') {
    channel = 'email';
  } else if (options?.adminOnly) {
    return {
      success: false,
      httpStatus: 400,
      error: 'Administrator OTP verification requires a registered admin email address.',
    };
  } else if (preferredChannel === 'sms') {
    channel = 'sms';
  } else if (preferredChannel === 'whatsapp') {
    if (!isWhatsAppConfigured()) {
      return {
        success: false,
        httpStatus: 503,
        error:
          'WhatsApp Cloud API is not configured on this server yet. Please use SMS OTP, Email OTP, or Password login.',
      };
    }
    channel = 'whatsapp';
  } else {
    channel = isWhatsAppConfigured() ? 'whatsapp' : 'sms';
  }

  if (options?.adminOnly) {
    const adminUser = await withConnection((conn) =>
      queryOne(
        conn,
        "SELECT uid, account_status FROM users WHERE LOWER(email) = ? AND role = 'admin' LIMIT 1;",
        [normalized.value]
      )
    );
    if (!adminUser) {
      return {
        success: false,
        httpStatus: 403,
        error: 'No active administrator account exists for this email address.',
      };
    }
    if (String(adminUser.account_status || 'active') !== 'active') {
      return {
        success: false,
        httpStatus: 403,
        error: 'This administrator account is suspended.',
      };
    }
  }

  // Firebase Client Phone Auth mode (no server OTP stored; client confirms ID token)
  const smsProvider = (process.env.SMS_PROVIDER || 'firebase').trim().toLowerCase();
  if (channel === 'sms' && smsProvider === 'firebase') {
    return {
      success: true,
      httpStatus: 200,
      channel: 'sms',
      mode: 'firebase_client',
      identifier: normalized.value,
      message: 'Proceed with Firebase SMS verification on your device.',
    };
  }

  if (channel === 'email' && !isSmtpConfigured()) {
    return {
      success: false,
      httpStatus: 503,
      error:
        'Hostinger SMTP email delivery is not configured yet (SMTP_USER / SMTP_PASS missing). Use Password or Google sign-in, or configure SMTP.',
    };
  }

  if (
    channel === 'sms' &&
    smsProvider === 'msg91' &&
    (!(process.env.MSG91_AUTH_KEY || '').trim() || !(process.env.MSG91_TEMPLATE_ID || '').trim())
  ) {
    return {
      success: false,
      httpStatus: 503,
      error: 'MSG91 SMS gateway is not configured on the server.',
    };
  }

  const plainOtp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = bcrypt.hashSync(plainOtp, 10);
  const otpId = `otp-${crypto.randomUUID()}`;

  await withTransaction(async (conn) => {
    // Invalidate previous active OTPs for same identifier & channel
    await executeStmt(
      conn,
      'UPDATE auth_otps SET is_used = 1 WHERE identifier = ? AND channel = ? AND is_used = 0;',
      [normalized.value, channel]
    );
    await executeStmt(
      conn,
      `INSERT INTO auth_otps
        (id, identifier, channel, otp_code, otp_hash, expires_at, attempts, is_used, created_at)
       VALUES (?, ?, ?, '******', ?, DATE_ADD(NOW(), INTERVAL ${OTP_TTL_MINUTES} MINUTE), 0, 0, NOW());`,
      [otpId, normalized.value, channel, otpHash]
    );
  });

  try {
    if (channel === 'email') {
      const transporter = getMailTransporter();
      const smtpUser = (process.env.SMTP_USER || '').trim();
      const fromObj = resolveSmtpFrom();
      const subjectPrefix =
        options?.purpose === 'password_reset' ? 'Password Reset Code' : 'Verification Code';
      await transporter.sendMail({
        from: fromObj,
        envelope: smtpUser.includes('@')
          ? { from: smtpUser, to: normalized.value }
          : undefined,
        to: normalized.value,
        subject: `${plainOtp} is your Map2Medic ${subjectPrefix}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
            <h2 style="color: #084d3e; margin-top: 0;">Map2Medic ${subjectPrefix}</h2>
            <p style="color: #334155; font-size: 14px; line-height: 1.5;">
              Use the 6-digit code below to verify your identity. It expires in <strong>${OTP_TTL_MINUTES} minutes</strong>.
            </p>
            <div style="font-size: 30px; font-weight: 800; letter-spacing: 8px; padding: 16px; background: #f0fdf4; color: #064e3b; text-align: center; border-radius: 10px; border: 1px solid #bbf7d0; margin: 20px 0;">
              ${plainOtp}
            </div>
            <p style="color: #64748b; font-size: 12px; margin-bottom: 0;">
              Never share this code with anyone. If you did not request this, you can safely ignore this email.
            </p>
          </div>
        `,
      });
    } else if (channel === 'whatsapp') {
      const wamid = await sendWhatsAppOtp(normalized.value, plainOtp);
      if (wamid) {
        await withConnection((conn) =>
          executeStmt(conn, 'UPDATE auth_otps SET provider_message_id = ? WHERE id = ?;', [
            wamid,
            otpId,
          ])
        );
      }
    } else if (channel === 'sms' && smsProvider === 'msg91') {
      const res = await fetch('https://control.msg91.com/api/v5/otp', {
        signal: AbortSignal.timeout(8000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authkey: process.env.MSG91_AUTH_KEY!.trim(),
        },
        body: JSON.stringify({
          template_id: process.env.MSG91_TEMPLATE_ID!.trim(),
          mobile: normalized.value.replace(/^\+/, ''),
          otp: plainOtp,
        }),
      });
      if (!res.ok) {
        throw new Error('Failed to dispatch SMS verification code via MSG91 gateway.');
      }
    }
  } catch (err: any) {
    // Invalidate unsent OTP immediately so dead codes do not remain active
    await withConnection((conn) =>
      executeStmt(conn, 'UPDATE auth_otps SET is_used = 1 WHERE id = ?;', [otpId])
    ).catch(() => {});
    return {
      success: false,
      httpStatus: 502,
      error: err?.message || 'Unable to deliver verification code.',
    };
  }

  return {
    success: true,
    httpStatus: 200,
    channel,
    mode: 'server_otp',
    identifier: normalized.value,
    expiresInSeconds: OTP_TTL_MINUTES * 60,
    message: `6-digit verification code sent via ${channel.toUpperCase()} to ${normalized.value}.`,
  };
}

// ---------------------------------------------------------------------------
// 4. STRICT OTP VERIFICATION (Zero Demo Bypass - TASK-05.2)
// ---------------------------------------------------------------------------
export async function verifyOtpRecord(
  rawIdentifier: string,
  code: string,
  channel?: OtpChannel | string | null
): Promise<{ ok: true; type: 'email' | 'phone'; value: string; channel: OtpChannel } | { ok: false; httpStatus: number; error: string }> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);

  let normalized;
  try {
    normalized = normalizeIdentifier(rawIdentifier);
  } catch (err: any) {
    return {
      ok: false,
      httpStatus: 400,
      error: err?.message || 'Invalid email or mobile number.',
    };
  }

  const trimmedCode = String(code || '').trim();
  if (!/^\d{6}$/.test(trimmedCode)) {
    return {
      ok: false,
      httpStatus: 400,
      error: 'Verification code must be 6 digits.',
    };
  }

  const resolvedChannel: OtpChannel =
    normalized.type === 'email'
      ? 'email'
      : channel === 'sms'
      ? 'sms'
      : channel === 'whatsapp'
      ? 'whatsapp'
      : isWhatsAppConfigured()
      ? 'whatsapp'
      : 'sms';

  return withTransaction(async (conn) => {
    const record = await queryOne(
      conn,
      `SELECT id, otp_hash, attempts, (expires_at > NOW()) AS unexpired
       FROM auth_otps
       WHERE identifier = ? AND channel = ? AND is_used = 0
       ORDER BY created_at DESC
       LIMIT 1 FOR UPDATE;`,
      [normalized.value, resolvedChannel]
    );

    if (!record || !record.otp_hash) {
      return {
        ok: false as const,
        httpStatus: 400,
        error: 'No active verification code found. Please request a new code.',
      };
    }

    if (Number(record.unexpired) !== 1) {
      await executeStmt(conn, 'UPDATE auth_otps SET is_used = 1 WHERE id = ?;', [record.id]);
      return {
        ok: false as const,
        httpStatus: 400,
        error: 'Verification code has expired. Please request a new one.',
      };
    }

    if (Number(record.attempts || 0) >= OTP_MAX_ATTEMPTS) {
      await executeStmt(conn, 'UPDATE auth_otps SET is_used = 1 WHERE id = ?;', [record.id]);
      return {
        ok: false as const,
        httpStatus: 429,
        error: 'Maximum verification attempts exceeded. Please request a new code.',
      };
    }

    const isMatch = bcrypt.compareSync(trimmedCode, String(record.otp_hash));
    if (!isMatch) {
      const nextAttempts = Number(record.attempts || 0) + 1;
      await executeStmt(
        conn,
        'UPDATE auth_otps SET attempts = ?, is_used = CASE WHEN ? >= ? THEN 1 ELSE is_used END WHERE id = ?;',
        [nextAttempts, nextAttempts, OTP_MAX_ATTEMPTS, record.id]
      );
      return {
        ok: false as const,
        httpStatus: 400,
        error: 'Incorrect 6-digit verification code.',
      };
    }

    // Single-use invalidation immediately upon match
    await executeStmt(conn, 'UPDATE auth_otps SET is_used = 1 WHERE id = ?;', [record.id]);
    return {
      ok: true as const,
      type: normalized.type,
      value: normalized.value,
      channel: resolvedChannel,
    };
  });
}

export async function verifyOtp(
  rawIdentifier: string,
  code: string,
  preferredRole?: string | null,
  preferredChannel?: OtpChannel | string | null,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<Record<string, any>> {
  const verification = await verifyOtpRecord(rawIdentifier, code, preferredChannel);
  if (!verification.ok) {
    return { success: false, httpStatus: verification.httpStatus, error: verification.error };
  }

  return withConnection(async (conn) => {
    let user: Record<string, any> | null = null;
    if (verification.type === 'email') {
      user = await queryOne(
        conn,
        'SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1;',
        [verification.value]
      );
    } else {
      const last10 = normalizeLast10Digits(verification.value);
      user = await queryOne(
        conn,
        `SELECT * FROM users
         WHERE phone = ?
            OR (LENGTH(?) >= 10 AND RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ?)
         LIMIT 1;`,
        [verification.value, last10, last10]
      );
    }

    let providerMeta: Record<string, any> | null = null;
    if (!user) {
      // Never allow creating an admin via public OTP verification
      const resolvedRole: 'patient' | 'provider' =
        preferredRole === 'provider' || preferredRole === 'service_provider' ? 'provider' : 'patient';
      const newUid = `usr-${crypto.randomUUID()}`;
      const defaultName =
        verification.type === 'email'
          ? verification.value.split('@')[0]
          : `User ${verification.value.slice(-4)}`;
      const emailVal = verification.type === 'email' ? verification.value : null;
      const phoneVal = verification.type === 'phone' ? verification.value : null;

      await executeStmt(
        conn,
        `INSERT INTO users
          (uid, email, name, phone, role, account_status, is_email_verified, is_phone_verified, last_login_at, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, NOW(), NOW());`,
        [
          newUid,
          emailVal,
          defaultName,
          phoneVal,
          resolvedRole,
          verification.type === 'email' ? 1 : 0,
          verification.type === 'phone' ? 1 : 0,
        ]
      );

      if (resolvedRole === 'patient') {
        await executeStmt(
          conn,
          `INSERT INTO patients
            (id, user_id, relationship_to_user, patient_full_name, emergency_contact_phone, is_primary_profile, created_at)
           VALUES (?, ?, 'self', ?, NULL, 1, NOW());`,
          [`pat-${newUid}`, newUid, defaultName]
        );
      } else {
        const provId = `prov-${newUid.slice(-12)}`;
        await executeStmt(
          conn,
          `INSERT INTO providers
            (id, user_id, title, experience_years, hourly_rate, is_available, current_location_name, verification_status, created_at)
           VALUES (?, ?, 'Registered Nurse (RN)', 2, 55, 1, 'Delhi NCR', 'pending_review', NOW());`,
          [provId, newUid]
        );
        providerMeta = {
          id: provId,
          title: 'Registered Nurse (RN)',
          isAvailable: true,
          currentLocationName: 'Delhi NCR',
          verificationStatus: 'pending_review',
        };
      }

      user = await queryOne(conn, 'SELECT * FROM users WHERE uid = ? LIMIT 1;', [newUid]);
    } else {
      const accountStatus = String(user.account_status || 'active').toLowerCase();
      if (accountStatus === 'suspended' || accountStatus === 'deactivated') {
        return {
          success: false,
          httpStatus: 403,
          error: 'This account has been suspended or deactivated.',
        };
      }
      // Do not authenticate admins on the public patient/provider OTP route
      if (String(user.role).toLowerCase() === 'admin') {
        return {
          success: false,
          httpStatus: 403,
          error: 'Administrator accounts must sign in through the Governance Console (/admin).',
        };
      }
      const verifiedCol =
        verification.type === 'email' ? 'is_email_verified' : 'is_phone_verified';
      await executeStmt(
        conn,
        `UPDATE users SET ${verifiedCol} = 1, last_login_at = NOW() WHERE uid = ?;`,
        [user.uid]
      );
      if (['provider', 'service_provider'].includes(String(user.role).toLowerCase())) {
        providerMeta = await fetchProviderMeta(conn, String(user.uid), user);
      }
    }

    await recordLoginAudit(
      conn,
      String(user!.uid),
      `otp_${verification.channel}`,
      reqMeta?.ipAddress,
      reqMeta?.userAgent
    );

    const userPayload = formatUserResponse(user!, providerMeta);
    const token = signUserToken({
      uid: String(user!.uid),
      role: userPayload.role,
      email: user!.email,
      name: user!.name,
      providerId: providerMeta?.id || null,
    });

    return {
      success: true,
      httpStatus: 200,
      token,
      user: userPayload,
      role: userPayload.role,
      account_status: userPayload.account_status,
      message: 'Verification successful.',
    };
  });
}

// ---------------------------------------------------------------------------
// 5. FIREBASE ID TOKEN EXCHANGE (Google, Apple, Firebase Phone SMS)
// ---------------------------------------------------------------------------
export async function verifyFirebaseTokenAndSyncUser(
  idToken: string,
  preferredRole?: string | null,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<Record<string, any>> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);

  if (!idToken || !idToken.trim()) {
    return { success: false, httpStatus: 400, error: 'Firebase idToken is required.' };
  }

  let decoded: DecodedIdToken;
  try {
    const app = getFirebaseAdminApp();
    decoded = await getAuth(app).verifyIdToken(idToken.trim());
  } catch (err: any) {
    return {
      success: false,
      httpStatus: 401,
      error: err?.message || 'Unable to verify Firebase identity token.',
    };
  }

  const uid = decoded.uid;
  const normalizedEmail = decoded.email ? decoded.email.trim().toLowerCase() : null;
  let normalizedPhone: string | null = null;
  if (decoded.phone_number) {
    try {
      normalizedPhone = normalizePhoneOptional(decoded.phone_number);
    } catch {
      normalizedPhone = decoded.phone_number;
    }
  }
  const signInProvider = decoded.firebase?.sign_in_provider;

  let uidColumn: 'google_uid' | 'apple_uid' | null = null;
  if (signInProvider === 'google.com') uidColumn = 'google_uid';
  if (signInProvider === 'apple.com') uidColumn = 'apple_uid';

  return withConnection(async (conn) => {
    const conditions: string[] = [];
    const params: any[] = [];

    if (uidColumn) {
      conditions.push(`${uidColumn} = ?`);
      params.push(uid);
    }
    if (normalizedEmail) {
      conditions.push('(LOWER(email) = ? AND email IS NOT NULL)');
      params.push(normalizedEmail);
    }
    if (normalizedPhone) {
      const last10 = normalizeLast10Digits(normalizedPhone);
      conditions.push(
        `(phone = ? OR (LENGTH(?) >= 10 AND RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ?))`
      );
      params.push(normalizedPhone, last10, last10);
    }

    let user: Record<string, any> | null = null;
    if (conditions.length > 0) {
      user = await queryOne(
        conn,
        `SELECT * FROM users WHERE ${conditions.join(' OR ')} LIMIT 1;`,
        params
      );
    }

    let providerMeta: Record<string, any> | null = null;
    if (!user) {
      const resolvedRole: 'patient' | 'provider' =
        preferredRole === 'provider' || preferredRole === 'service_provider' ? 'provider' : 'patient';
      const newUid = `usr-${crypto.randomUUID()}`;
      const displayName =
        (decoded.name && String(decoded.name).trim()) ||
        (normalizedEmail ? normalizedEmail.split('@')[0] : null) ||
        (normalizedPhone ? `User ${normalizedPhone.slice(-4)}` : 'Map2Medic User');

      await executeStmt(
        conn,
        `INSERT INTO users
          (uid, email, name, phone, role, account_status,
           ${uidColumn ? `${uidColumn},` : ''}
           is_email_verified, is_phone_verified, last_login_at, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ${uidColumn ? '?,' : ''} ?, ?, NOW(), NOW());`,
        [
          newUid,
          normalizedEmail,
          displayName,
          normalizedPhone,
          resolvedRole,
          ...(uidColumn ? [uid] : []),
          Boolean(normalizedEmail && decoded.email_verified !== false) ? 1 : 0,
          Boolean(normalizedPhone) ? 1 : 0,
        ]
      );

      if (resolvedRole === 'patient') {
        await executeStmt(
          conn,
          `INSERT INTO patients
            (id, user_id, relationship_to_user, patient_full_name, avatar, emergency_contact_phone, is_primary_profile, created_at)
           VALUES (?, ?, 'self', ?, ?, NULL, 1, NOW());`,
          [`pat-${newUid}`, newUid, displayName, decoded.picture || null]
        );
      } else {
        const provId = `prov-${newUid.slice(-12)}`;
        await executeStmt(
          conn,
          `INSERT INTO providers
            (id, user_id, title, avatar, experience_years, hourly_rate, is_available, current_location_name, verification_status, created_at)
           VALUES (?, ?, 'Registered Nurse (RN)', ?, 2, 55, 1, 'Delhi NCR', 'pending_review', NOW());`,
          [provId, newUid, decoded.picture || null]
        );
        providerMeta = {
          id: provId,
          title: 'Registered Nurse (RN)',
          avatar: decoded.picture || '',
          isAvailable: true,
          currentLocationName: 'Delhi NCR',
          verificationStatus: 'pending_review',
        };
      }

      user = await queryOne(conn, 'SELECT * FROM users WHERE uid = ? LIMIT 1;', [newUid]);
    } else {
      const accountStatus = String(user.account_status || 'active').toLowerCase();
      if (accountStatus === 'suspended' || accountStatus === 'deactivated') {
        return {
          success: false,
          httpStatus: 403,
          error: 'This account has been suspended or deactivated.',
        };
      }
      if (String(user.role).toLowerCase() === 'admin') {
        return {
          success: false,
          httpStatus: 403,
          error: 'Administrator accounts must sign in through the Governance Console (/admin).',
        };
      }

      const updates: string[] = ['last_login_at = NOW()'];
      const updateParams: any[] = [];
      if (uidColumn && !user[uidColumn]) {
        updates.push(`${uidColumn} = ?`);
        updateParams.push(uid);
      }
      if (normalizedEmail && decoded.email_verified !== false) {
        updates.push('is_email_verified = 1');
      }
      if (normalizedPhone) {
        updates.push('is_phone_verified = 1');
      }
      updateParams.push(user.uid);
      await executeStmt(conn, `UPDATE users SET ${updates.join(', ')} WHERE uid = ?;`, updateParams);

      if (['provider', 'service_provider'].includes(String(user.role).toLowerCase())) {
        providerMeta = await fetchProviderMeta(conn, String(user.uid), user);
      }
    }

    await recordLoginAudit(
      conn,
      String(user!.uid),
      `firebase_${signInProvider || 'token'}`,
      reqMeta?.ipAddress,
      reqMeta?.userAgent
    );

    const userPayload = formatUserResponse(user!, providerMeta);
    const token = signUserToken({
      uid: String(user!.uid),
      role: userPayload.role,
      email: user!.email,
      name: user!.name,
      providerId: providerMeta?.id || null,
    });

    return {
      success: true,
      httpStatus: 200,
      token,
      user: userPayload,
      role: userPayload.role,
      account_status: userPayload.account_status,
      message: 'Signed in successfully.',
    };
  });
}

// ---------------------------------------------------------------------------
// 6. FORGOT & RESET PASSWORD (Verified 6-Digit OTP, Never Leaks Reset Code)
// ---------------------------------------------------------------------------
export async function forgotPassword(
  rawIdentifier: string,
  channel?: OtpChannel | string
): Promise<Record<string, any>> {
  if (!rawIdentifier) {
    return { success: false, httpStatus: 400, error: 'Email or mobile number is required.' };
  }
  const res = await requestOtp(rawIdentifier, channel, { purpose: 'password_reset' });
  if (!res.success) return res;
  return {
    success: true,
    httpStatus: 200,
    channel: res.channel,
    mode: res.mode,
    identifier: res.identifier,
    expiresInSeconds: res.expiresInSeconds,
    message: `If an account exists for ${res.identifier}, a 6-digit password recovery code has been sent via ${String(res.channel).toUpperCase()}.`,
  };
}

export async function resetPasswordWithOtp(
  rawIdentifier: string,
  code: string,
  newPassword: string,
  channel?: OtpChannel | string | null
): Promise<Record<string, any>> {
  if (!newPassword || newPassword.length < 8) {
    return {
      success: false,
      httpStatus: 400,
      error: 'New password must be at least 8 characters long.',
    };
  }
  const verification = await verifyOtpRecord(rawIdentifier, code, channel);
  if (!verification.ok) {
    return { success: false, httpStatus: verification.httpStatus, error: verification.error };
  }

  const hashed = hashPassword(newPassword);
  return withConnection(async (conn) => {
    let user: Record<string, any> | null = null;
    if (verification.type === 'email') {
      user = await queryOne(conn, 'SELECT uid FROM users WHERE LOWER(email) = ? LIMIT 1;', [
        verification.value,
      ]);
    } else {
      const last10 = normalizeLast10Digits(verification.value);
      user = await queryOne(
        conn,
        `SELECT uid FROM users
         WHERE phone = ?
            OR (LENGTH(?) >= 10 AND RIGHT(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), '+', ''), ' ', ''), '-', ''), 10) = ?)
         LIMIT 1;`,
        [verification.value, last10, last10]
      );
    }

    if (!user) {
      return {
        success: false,
        httpStatus: 404,
        error: 'No account found for this verified identifier.',
      };
    }

    await executeStmt(
      conn,
      `UPDATE users
       SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL
       WHERE uid = ?;`,
      [hashed, user.uid]
    );
    return {
      success: true,
      httpStatus: 200,
      message: 'Password updated successfully. You can now sign in with your new password.',
    };
  });
}

// ---------------------------------------------------------------------------
// 7. CURRENT USER SESSION HYDRATION (/api/auth/me) & LOGOUT
// ---------------------------------------------------------------------------
export async function getCurrentAuthenticatedUser(uid: string): Promise<Record<string, any> | null> {
  await Promise.all([ensureAuthSchema(), ensureAdminSchema()]);
  return withConnection(async (conn) => {
    const user = await queryOne(conn, 'SELECT * FROM users WHERE uid = ? LIMIT 1;', [uid]);
    if (!user) return null;
    const providerMeta = ['provider', 'service_provider'].includes(String(user.role).toLowerCase())
      ? await fetchProviderMeta(conn, String(user.uid), user)
      : null;
    return formatUserResponse(user, providerMeta);
  });
}

export async function logoutUser(payload: Record<string, any>): Promise<Record<string, any>> {
  const userId = String(payload.userId || payload.uid || '').trim();
  const providerId = String(payload.providerId || '').trim();
  await withConnection(async (conn) => {
    let resolvedUid = userId;
    if (!resolvedUid && providerId) {
      const prow = await queryOne(conn, 'SELECT user_id FROM providers WHERE id = ? LIMIT 1;', [
        providerId,
      ]);
      if (prow?.user_id) resolvedUid = String(prow.user_id);
    }
    if (resolvedUid) {
      const urow = await queryOne(conn, 'SELECT uid FROM users WHERE uid = ? LIMIT 1;', [
        resolvedUid,
      ]);
      if (urow) {
        await recordLoginAudit(
          conn,
          resolvedUid,
          'logged_out',
          payload.ipAddress,
          payload.userAgent
        );
      }
    }
  });
  return { success: true, message: 'Logged out successfully.' };
}

// ---------------------------------------------------------------------------
// 8. PATIENT PROFILE & ADDRESS OPERATIONS
// ---------------------------------------------------------------------------

export {getPatientProfile,updatePatientProfile,getFamilyMembers,createFamilyMember,updateFamilyMember,deleteFamilyMember,getUserAddresses,addUserAddress,setDefaultUserAddress,deleteUserAddress} from './patientService.ts';
