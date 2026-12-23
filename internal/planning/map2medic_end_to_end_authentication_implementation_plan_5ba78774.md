# Map2Medic — End-to-End Authentication & RBAC Implementation Plan

**Project:** Map2Medic (`map2medic.com`)

**Jira Reference:** `TASK-05` (`TASK-05.1`, `TASK-05.2`, `TASK-05.3`, `TASK-05.4`, `TASK-25`)

**Stack:** React + TypeScript (Frontend), Node.js + Express + TypeScript (Backend), Hostinger MySQL (`u822437904_map2medic`), Hostinger SMTP (`smtp.hostinger.com`), Meta WhatsApp Cloud API, Firebase Auth (Google/Apple/SMS Fallback)

## 1. Architecture & Cost Optimization Summary

| Authentication / Messaging Method | Provider / Mechanism | Cost Model (India) | Role Support |
| ----- | ----- | ----- | ----- |
| **Email + Password** | Node.js + `bcrypt` + Hostinger MySQL | **100% Free** | Patient, Provider, Admin |
| **Mobile + Password** | Node.js + `libphonenumber-js` + `bcrypt` + MySQL | **100% Free** | Patient, Provider, Admin |
| **Email OTP** | Node.js `crypto.randomInt` + Hostinger SMTP (`smtp.hostinger.com`) | **100% Free** (100–3,000 emails/day included) | Patient, Provider, Admin |
| **WhatsApp OTP & Utility Messages** | Meta WhatsApp Cloud API (Official Graph API) | **Paid per delivered message** (~₹0.1150 + 18% GST per Authentication/Utility message; no DLT required) | Patient, Provider |
| **Mobile SMS OTP** | Firebase Phone Auth (10/day free) OR MSG91 | **Paid per SMS** (~₹0.18–₹0.25/SMS + TRAI DLT registration) | Patient, Provider |
| **Google Sign-In** | Firebase Auth (`GoogleAuthProvider`) + `firebase-admin` | **100% Free** (up to 50,000 MAUs) | Patient, Provider |
| **Apple Sign-In** | Firebase Auth (`OAuthProvider('apple.com')`) + `firebase-admin` | **$99/year** (Apple Developer Program required) | Patient, Provider |

> **Why Official Meta WhatsApp Cloud API is Recommended for Mobile OTP in India:**
> 1. **Cheaper than SMS:** At ~₹0.115 + GST per authentication message directly from Meta (zero middleman markup), it costs roughly half of Indian SMS gateways.
> 2. **No Telecom DLT Delays:** Unlike Indian SMS, WhatsApp does not require TRAI DLT registration—only Meta Business verification and an approved `AUTHENTICATION` template.
> 3. **Dual Purpose:** The same WhatsApp Business number can also send appointment confirmations, paramedic dispatch alerts, and prescription receipts (`UTILITY` templates).

## 2. Security & Vulnerability Remediation Checklist (`TASK-05`)

Before going live, the following security gaps identified in `TASK-05` must be closed:

1. **Eliminate OTP Backdoor (`TASK-05.2`):** Remove `isDemoValid` (`8421`/`1234` bypass) in `server/services/authService.ts`. Enforce strict bcrypt-hashed OTP lookup in `auth_otps`, 5-minute expiration, single-use invalidation (`used = 1`), and a 5-attempt lockout across Email, WhatsApp, and SMS channels.
2. **Eliminate Hardcoded Frontend IDs (`TASK-05.3`):** Remove `pid = 'prov-nurse-new'` in `SignUpFormScreen.tsx` and wire full form payloads (`name`, `email`, `phone`, `password`, `role`, `licenseNumber`) to `POST /api/auth/signup`.
3. **Eliminate Firebase Mock Key (`TASK-05.4`):** Remove `'mock-api-key'` fallback in `frontend/src/lib/firebase.ts` and export `isFirebaseConfigured` to gracefully guard Google/Apple buttons when environment variables are absent.
4. **Prevent Role Escalation:** Never allow a client request to self-assign `role: 'admin'`. Admin accounts must be provisioned directly in MySQL or promoted by an existing Admin.
5. **Rate Limiting & Brute-Force Protection:** Apply `express-rate-limit` on `/api/auth/otp/request` (max 3 requests per 10 mins per IP/identifier) and `/api/auth/login/*` (max 10 requests per 15 mins) to prevent WhatsApp/SMS wallet draining.
6. **HttpOnly Cookie + JWT:** Issue signed JWTs (`HS256`, 7-day expiry) in `HttpOnly`, `Secure`, `SameSite=Strict` cookies (with Bearer token fallback for mobile clients).

## 3. Database Schema (Hostinger MySQL)

Run the following migration on your Hostinger MySQL database (`u822437904_map2medic`) to support Email, WhatsApp, SMS, Password, Google, and Apple authentication:

```sql
-- 1. Core Users Table
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) UNIQUE NULL,
  phone VARCHAR(20) UNIQUE NULL,              -- E.164 format (e.g., +919876543210)
  whatsapp_opt_in BOOLEAN DEFAULT TRUE,       -- User consent for WhatsApp alerts/OTPs
  password_hash VARCHAR(255) NULL,            -- Nullable for OTP/Social-only accounts
  role ENUM('patient', 'provider', 'admin') NOT NULL DEFAULT 'patient',
  license_number VARCHAR(64) NULL,            -- Required when role = 'provider'
  is_provider_verified BOOLEAN DEFAULT FALSE,
  google_uid VARCHAR(128) UNIQUE NULL,
  apple_uid VARCHAR(128) UNIQUE NULL,
  is_email_verified BOOLEAN DEFAULT FALSE,
  is_phone_verified BOOLEAN DEFAULT FALSE,
  failed_login_attempts INT DEFAULT 0,
  locked_until DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Strict OTP Verification Table (Supports Email, WhatsApp & SMS)
CREATE TABLE IF NOT EXISTS auth_otps (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  identifier VARCHAR(255) NOT NULL,           -- Lowercase email or E.164 phone
  channel ENUM('email', 'whatsapp', 'sms') NOT NULL,
  otp_hash VARCHAR(255) NOT NULL,             -- bcrypt hash of 6-digit OTP
  provider_message_id VARCHAR(128) NULL,      -- Meta WhatsApp wamid / Gateway ID for delivery tracking
  attempts INT NOT NULL DEFAULT 0,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otp_lookup (identifier, channel, used, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. WhatsApp Outbound Message Audit Log (Optional for tracking OTPs & Booking Notifications)
CREATE TABLE IF NOT EXISTS whatsapp_message_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  recipient_phone VARCHAR(20) NOT NULL,
  template_name VARCHAR(100) NOT NULL,
  category ENUM('AUTHENTICATION', 'UTILITY', 'MARKETING') NOT NULL,
  wamid VARCHAR(128) NULL,
  status ENUM('sent', 'delivered', 'read', 'failed') DEFAULT 'sent',
  error_message TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_wa_phone (recipient_phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

## 4. Environment Variables Configuration

### Backend (`server/.env`)

```env
NODE_ENV=production
PORT=5000
JWT_SECRET=replace_with_64_char_cryptographic_random_hex_string
JWT_EXPIRES_IN=7d

# Hostinger MySQL
DB_HOST=localhost
DB_USER=u822437904_map2medic
DB_PASSWORD=your_hostinger_db_password
DB_NAME=u822437904_map2medic

# Hostinger SMTP (Free Email OTP)
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=noreply@map2medic.com
SMTP_PASS=your_hostinger_email_password
SMTP_FROM="Map2Medic Security <noreply@map2medic.com>"

# Meta WhatsApp Cloud API (Official Graph API for OTP & Transactional Messages)
WHATSAPP_API_VERSION=v21.0
WHATSAPP_PHONE_NUMBER_ID=your_meta_phone_number_id
WHATSAPP_ACCESS_TOKEN=your_permanent_system_user_access_token
WHATSAPP_OTP_TEMPLATE_NAME=map2medic_auth_otp
WHATSAPP_WEBHOOK_VERIFY_TOKEN=random_secret_string_for_meta_webhook

# Firebase Admin SDK (For verifying Google, Apple & Firebase Phone ID Tokens)
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Fallback Mobile SMS Gateway ('firebase' | 'msg91')
SMS_PROVIDER=firebase
MSG91_AUTH_KEY=
MSG91_TEMPLATE_ID=
```

### Frontend (`frontend/.env`)

```env
VITE_API_BASE_URL=https://api.map2medic.com
VITE_FIREBASE_API_KEY=your_firebase_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
VITE_FIREBASE_APP_ID=your_firebase_app_id
VITE_ENABLE_WHATSAPP_OTP=true
VITE_ENABLE_APPLE_LOGIN=false
```

## 5. End-to-End Backend Implementation

### 5.1 Identifier Normalization & Security Helpers (`server/utils/authHelpers.ts`)

```typescript
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import jwt from 'jsonwebtoken';

export interface NormalizedIdentifier {
  type: 'email' | 'phone';
  value: string;
}

export function normalizeIdentifier(raw: string): NormalizedIdentifier {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Email or mobile number is required.');
  }

  if (trimmed.includes('@')) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      throw new Error('Invalid email address format.');
    }
    return { type: 'email', value: trimmed.toLowerCase() };
  }

  // Default to India (+91) if country code omitted, outputs strict E.164 (+919876543210)
  const phone = parsePhoneNumberFromString(trimmed, 'IN');
  if (!phone || !phone.isValid()) {
    throw new Error('Invalid mobile number. Include country code (e.g., +91).');
  }
  return { type: 'phone', value: phone.number };
}

export function signUserToken(user: { id: string; role: string }) {
  if (!process.env.JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET is not configured.');
  }
  return jwt.sign(
    { sub: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}
```

### 5.2 Meta WhatsApp Cloud API Service (`server/services/whatsappService.ts`)

*Handles sending 6-digit Authentication OTPs (with one-tap copy button) as well as Utility notifications (appointment/booking confirmations).*

```typescript
import { db } from '../config/database';

const WA_VERSION = process.env.WHATSAPP_API_VERSION || 'v21.0';
const PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

export function isWhatsAppConfigured(): boolean {
  return Boolean(PHONE_ID && ACCESS_TOKEN);
}

/**
 * Sends a 6-digit OTP via an approved Meta WhatsApp AUTHENTICATION template.
 * Meta requires authentication templates to pass the OTP both in the body parameter
 * and in the URL/Copy-Code button parameter.
 */
export async function sendWhatsAppOtp(e164Phone: string, otpCode: string): Promise<string> {
  if (!isWhatsAppConfigured()) {
    throw new Error('WhatsApp Cloud API credentials are not configured.');
  }

  const recipient = e164Phone.replace('+', ''); // Meta Graph API expects digits only (e.g., 919876543210)
  const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME || 'map2medic_auth_otp';

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: otpCode }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: otpCode }],
        },
      ],
    },
  };

  const response = await fetch(`https://graph.facebook.com/${WA_VERSION}/${PHONE_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();

  if (!response.ok) {
    const errMsg = data?.error?.message || 'WhatsApp API delivery failure';
    await db.query(
      `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, status, error_message)
       VALUES (?, ?, 'AUTHENTICATION', 'failed', ?)`,
      [e164Phone, templateName, errMsg]
    );
    throw new Error(`Failed to send WhatsApp OTP: ${errMsg}`);
  }

  const wamid = data.messages?.[0]?.id || null;

  await db.query(
    `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, wamid, status)
     VALUES (?, ?, 'AUTHENTICATION', ?, 'sent')`,
    [e164Phone, templateName, wamid]
  );

  return wamid;
}

/**
 * Reusable helper for transactional WhatsApp notifications (e.g., Appointment Confirmed, Nurse Dispatched)
 */
export async function sendWhatsAppUtilityMessage(
  e164Phone: string,
  templateName: string,
  bodyVariables: string[]
): Promise<string | null> {
  if (!isWhatsAppConfigured()) return null;

  const recipient = e164Phone.replace('+', '');
  const payload = {
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: bodyVariables.map((val) => ({ type: 'text', text: val })),
        },
      ],
    },
  };

  const response = await fetch(`https://graph.facebook.com/${WA_VERSION}/${PHONE_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  const wamid = data.messages?.[0]?.id || null;

  await db.query(
    `INSERT INTO whatsapp_message_logs (recipient_phone, template_name, category, wamid, status, error_message)
     VALUES (?, ?, 'UTILITY', ?, ?, ?)`,
    [
      e164Phone,
      templateName,
      wamid,
      response.ok ? 'sent' : 'failed',
      response.ok ? null : JSON.stringify(data.error),
    ]
  );

  return wamid;
}
```

### 5.3 Core Auth Service (`server/services/authService.ts`)

*Replaces `isDemoValid` (`TASK-05.2`) and implements Signup, Password Login, Email/WhatsApp/SMS OTP, and Social Token Verification.*

```typescript
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import admin from 'firebase-admin';
import { db } from '../config/database';
import { normalizeIdentifier, signUserToken } from '../utils/authHelpers';
import { sendWhatsAppOtp, isWhatsAppConfigured } from './whatsappService';

if (!admin.apps.length && process.env.FIREBASE_PROJECT_ID) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    }),
  });
}

const mailTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.hostinger.com',
  port: Number(process.env.SMTP_PORT || 465),
  secure: process.env.SMTP_SECURE !== 'false',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const BCRYPT_ROUNDS = 12;

// 1. FULL SIGNUP (Email/Mobile + Password + Role)
export async function registerUser(payload: {
  fullName: string;
  email?: string;
  phone?: string;
  password: string;
  role?: 'patient' | 'provider';
  licenseNumber?: string;
}) {
  const role = payload.role === 'provider' ? 'provider' : 'patient'; // Block self-assigned 'admin'
  if (role === 'provider' && !payload.licenseNumber?.trim()) {
    throw new Error('Medical license number is required for provider registration.');
  }

  const normalizedEmail = payload.email ? normalizeIdentifier(payload.email).value : null;
  const normalizedPhone = payload.phone ? normalizeIdentifier(payload.phone).value : null;

  if (!normalizedEmail && !normalizedPhone) {
    throw new Error('At least an email address or mobile number is required.');
  }

  if (!payload.password || payload.password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const [existing]: any = await db.query(
    `SELECT id FROM users WHERE (email = ? AND email IS NOT NULL) OR (phone = ? AND phone IS NOT NULL) LIMIT 1`,
    [normalizedEmail, normalizedPhone]
  );
  if (existing.length > 0) {
    throw new Error('An account with this email or mobile number already exists.');
  }

  const userId = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(payload.password, BCRYPT_ROUNDS);

  await db.query(
    `INSERT INTO users (id, full_name, email, phone, password_hash, role, license_number)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, payload.fullName.trim(), normalizedEmail, normalizedPhone, passwordHash, role, payload.licenseNumber || null]
  );

  const user = { id: userId, fullName: payload.fullName.trim(), email: normalizedEmail, phone: normalizedPhone, role };
  return { user, token: signUserToken(user) };
}

// 2. PASSWORD LOGIN (Supports Email OR Mobile)
export async function loginWithPassword(rawIdentifier: string, password: string) {
  const { type, value } = normalizeIdentifier(rawIdentifier);
  const column = type === 'email' ? 'email' : 'phone';

  const [rows]: any = await db.query(`SELECT * FROM users WHERE ${column} = ? LIMIT 1`, [value]);
  const user = rows[0];

  if (!user || !user.password_hash) {
    throw new Error('Invalid credentials.');
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new Error('Account temporarily locked due to multiple failed attempts. Try again in 15 minutes.');
  }

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    const attempts = (user.failed_login_attempts || 0) + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await db.query(
      `UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`,
      [attempts, lockUntil, user.id]
    );
    throw new Error('Invalid credentials.');
  }

  await db.query(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?`, [user.id]);

  return {
    user: { id: user.id, fullName: user.full_name, email: user.email, phone: user.phone, role: user.role },
    token: signUserToken(user),
  };
}

// 3. REQUEST OTP (Supports 'email', 'whatsapp', and 'sms')
export async function requestOtp(rawIdentifier: string, preferredChannel?: 'email' | 'whatsapp' | 'sms') {
  const { type, value } = normalizeIdentifier(rawIdentifier);

  // Determine delivery channel
  let channel: 'email' | 'whatsapp' | 'sms';
  if (type === 'email') {
    channel = 'email';
  } else {
    // For mobile numbers: default to WhatsApp if configured, unless user explicitly selected SMS
    if (preferredChannel === 'sms') {
      channel = 'sms';
    } else if (preferredChannel === 'whatsapp' || isWhatsAppConfigured()) {
      channel = 'whatsapp';
    } else {
      channel = 'sms';
    }
  }

  // If SMS uses Firebase Client Phone Auth (10 free SMS/day), instruct frontend to trigger Firebase SDK
  if (channel === 'sms' && (process.env.SMS_PROVIDER || 'firebase') === 'firebase') {
    return { channel: 'sms', mode: 'firebase_client', identifier: value };
  }

  const plainOtp = crypto.randomInt(100000, 999999).toString();
  const otpHash = await bcrypt.hash(plainOtp, 10);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

  // Invalidate prior unused OTPs for this identifier & channel
  await db.query(`UPDATE auth_otps SET used = 1 WHERE identifier = ? AND channel = ? AND used = 0`, [value, channel]);

  const [insertResult]: any = await db.query(
    `INSERT INTO auth_otps (identifier, channel, otp_hash, expires_at) VALUES (?, ?, ?, ?)`,
    [value, channel, otpHash, expiresAt]
  );
  const otpRecordId = insertResult.insertId;

  if (channel === 'email') {
    await mailTransporter.sendMail({
      from: process.env.SMTP_FROM,
      to: value,
      subject: `${plainOtp} is your Map2Medic verification code`,
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: auto;">
          <h2>Map2Medic Verification Code</h2>
          <p>Use the code below to complete your sign-in. It expires in <strong>5 minutes</strong>.</p>
          <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 16px; background: #f4f6f8; text-align: center; border-radius: 8px;">
            ${plainOtp}
          </div>
          <p style="color: #666; font-size: 12px; margin-top: 16px;">If you did not request this code, please ignore this email.</p>
        </div>
      `,
    });
  } else if (channel === 'whatsapp') {
    const wamid = await sendWhatsAppOtp(value, plainOtp);
    if (wamid) {
      await db.query(`UPDATE auth_otps SET provider_message_id = ? WHERE id = ?`, [wamid, otpRecordId]);
    }
  } else if (channel === 'sms' && process.env.SMS_PROVIDER === 'msg91') {
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: process.env.MSG91_AUTH_KEY!,
      },
      body: JSON.stringify({
        template_id: process.env.MSG91_TEMPLATE_ID,
        mobile: value.replace('+', ''),
        otp: plainOtp,
      }),
    });
    if (!res.ok) throw new Error('Failed to dispatch SMS OTP via gateway.');
  }

  return { channel, mode: 'server_otp', identifier: value };
}

// 4. STRICT OTP VERIFICATION (No Demo Bypasses - TASK-05.2)
export async function verifyOtp(rawIdentifier: string, code: string, channel?: 'email' | 'whatsapp' | 'sms') {
  const { type, value } = normalizeIdentifier(rawIdentifier);
  const resolvedChannel = type === 'email' ? 'email' : (channel || (isWhatsAppConfigured() ? 'whatsapp' : 'sms'));

  if (!/^\d{6}$/.test(code.trim())) {
    throw new Error('Verification code must be 6 digits.');
  }

  const [rows]: any = await db.query(
    `SELECT id, otp_hash, attempts, expires_at FROM auth_otps
     WHERE identifier = ? AND channel = ? AND used = 0
     ORDER BY created_at DESC LIMIT 1`,
    [value, resolvedChannel]
  );

  const record = rows[0];
  if (!record) {
    throw new Error('No active verification code found. Please request a new one.');
  }

  if (new Date() > new Date(record.expires_at)) {
    await db.query(`UPDATE auth_otps SET used = 1 WHERE id = ?`, [record.id]);
    throw new Error('Verification code has expired.');
  }

  if (record.attempts >= 5) {
    await db.query(`UPDATE auth_otps SET used = 1 WHERE id = ?`, [record.id]);
    throw new Error('Maximum verification attempts exceeded. Request a new code.');
  }

  const isMatch = await bcrypt.compare(code.trim(), record.otp_hash);
  if (!isMatch) {
    await db.query(`UPDATE auth_otps SET attempts = attempts + 1 WHERE id = ?`, [record.id]);
    throw new Error('Incorrect verification code.');
  }

  // Mark OTP consumed immediately
  await db.query(`UPDATE auth_otps SET used = 1 WHERE id = ?`, [record.id]);

  // Upsert user record (both WhatsApp and SMS verify the user's phone number)
  const col = type === 'email' ? 'email' : 'phone';
  const verifiedCol = type === 'email' ? 'is_email_verified' : 'is_phone_verified';
  const [userRows]: any = await db.query(`SELECT * FROM users WHERE ${col} = ? LIMIT 1`, [value]);

  let user = userRows[0];
  if (!user) {
    const newId = crypto.randomUUID();
    const defaultName = type === 'email' ? value.split('@')[0] : `User ${value.slice(-4)}`;
    await db.query(
      `INSERT INTO users (id, full_name, ${col}, ${verifiedCol}, role) VALUES (?, ?, ?, 1, 'patient')`,
      [newId, defaultName, value]
    );
    const [created]: any = await db.query(`SELECT * FROM users WHERE id = ?`, [newId]);
    user = created[0];
  } else {
    await db.query(`UPDATE users SET ${verifiedCol} = 1 WHERE id = ?`, [user.id]);
  }

  return {
    user: { id: user.id, fullName: user.full_name, email: user.email, phone: user.phone, role: user.role },
    token: signUserToken(user),
  };
}

// 5. FIREBASE ID TOKEN EXCHANGE (Google Login, Apple Login & Firebase SMS Phone Auth)
export async function verifyFirebaseTokenAndSyncUser(idToken: string) {
  const decoded = await admin.auth().verifyIdToken(idToken);
  const { uid, email, phone_number, name, firebase } = decoded;
  const provider = firebase.sign_in_provider; // 'google.com' | 'apple.com' | 'phone'

  const normalizedEmail = email ? email.toLowerCase() : null;
  const normalizedPhone = phone_number || null;

  let uidColumn: 'google_uid' | 'apple_uid' | null = null;
  if (provider === 'google.com') uidColumn = 'google_uid';
  if (provider === 'apple.com') uidColumn = 'apple_uid';

  const conditions: string[] = [];
  const params: any[] = [];

  if (uidColumn) {
    conditions.push(`${uidColumn} = ?`);
    params.push(uid);
  }
  if (normalizedEmail) {
    conditions.push(`(email = ? AND email IS NOT NULL)`);
    params.push(normalizedEmail);
  }
  if (normalizedPhone) {
    conditions.push(`(phone = ? AND phone IS NOT NULL)`);
    params.push(normalizedPhone);
  }

  const [rows]: any = await db.query(
    `SELECT * FROM users WHERE ${conditions.join(' OR ')} LIMIT 1`,
    params
  );

  let user = rows[0];
  if (!user) {
    const newId = crypto.randomUUID();
    const displayName = name || (normalizedEmail ? normalizedEmail.split('@')[0] : 'Map2Medic User');
    await db.query(
      `INSERT INTO users (id, full_name, email, phone, ${uidColumn ? `${uidColumn},` : ''} is_email_verified, is_phone_verified, role)
       VALUES (?, ?, ?, ?, ${uidColumn ? '?,' : ''} ?, ?, 'patient')`,
      [
        newId,
        displayName,
        normalizedEmail,
        normalizedPhone,
        ...(uidColumn ? [uid] : []),
        Boolean(normalizedEmail),
        Boolean(normalizedPhone),
      ]
    );
    const [created]: any = await db.query(`SELECT * FROM users WHERE id = ?`, [newId]);
    user = created[0];
  } else if (uidColumn && !user[uidColumn]) {
    await db.query(`UPDATE users SET ${uidColumn} = ?, is_email_verified = 1 WHERE id = ?`, [uid, user.id]);
  }

  return {
    user: { id: user.id, fullName: user.full_name, email: user.email, phone: user.phone, role: user.role },
    token: signUserToken(user),
  };
}
```

### 5.4 Express Routes, WhatsApp Webhook & RBAC Middleware (`server/routes/auth.ts` & `server/middleware/rbac.ts`)

```typescript
// server/middleware/rbac.ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthRequest extends Request {
  user?: { id: string; role: 'patient' | 'provider' | 'admin' };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.m2m_token || req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ message: 'Authentication required.' });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as { sub: string; role: any };
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session.' });
  }
}

export function requireRole(allowedRoles: Array<'patient' | 'provider' | 'admin'>) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied for your account role.' });
    }
    next();
  };
}
```

```typescript
// server/routes/auth.ts
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import * as authService from '../services/authService';
import { db } from '../config/database';

const router = Router();

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 3,
  message: { message: 'Too many OTP requests. Please wait 10 minutes.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { message: 'Too many login attempts. Please try again later.' },
});

function attachAuthCookie(res: Response, token: string) {
  res.cookie('m2m_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

router.post('/signup', loginLimiter, async (req, res) => {
  try {
    const result = await authService.registerUser(req.body);
    attachAuthCookie(res, result.token);
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

router.post('/login/password', loginLimiter, async (req, res) => {
  try {
    const result = await authService.loginWithPassword(req.body.identifier, req.body.password);
    attachAuthCookie(res, result.token);
    res.json(result);
  } catch (err: any) {
    res.status(401).json({ message: err.message });
  }
});

// Accepts { identifier, channel?: 'email' | 'whatsapp' | 'sms' }
router.post('/otp/request', otpLimiter, async (req, res) => {
  try {
    const result = await authService.requestOtp(req.body.identifier, req.body.channel);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

// Accepts { identifier, code, channel?: 'email' | 'whatsapp' | 'sms' }
router.post('/otp/verify', loginLimiter, async (req, res) => {
  try {
    const result = await authService.verifyOtp(req.body.identifier, req.body.code, req.body.channel);
    attachAuthCookie(res, result.token);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

// Handles Google Login, Apple Login, and Firebase Phone Auth ID Token verification
router.post('/firebase/exchange', loginLimiter, async (req, res) => {
  try {
    const result = await authService.verifyFirebaseTokenAndSyncUser(req.body.idToken);
    attachAuthCookie(res, result.token);
    res.json(result);
  } catch (err: any) {
    res.status(401).json({ message: err.message });
  }
});

// Meta WhatsApp Webhook Verification (GET) & Delivery Status Updates (POST)
router.get('/whatsapp/webhook', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

router.post('/whatsapp/webhook', async (req: Request, res: Response) => {
  try {
    const statuses = req.body?.entry?.[0]?.changes?.[0]?.value?.statuses;
    if (Array.isArray(statuses)) {
      for (const item of statuses) {
        if (item.id && ['delivered', 'read', 'failed'].includes(item.status)) {
          await db.query(
            `UPDATE whatsapp_message_logs SET status = ?, error_message = ? WHERE wamid = ?`,
            [item.status, item.errors ? JSON.stringify(item.errors) : null, item.id]
          );
        }
      }
    }
    res.sendStatus(200);
  } catch {
    res.sendStatus(200); // Always return 200 to Meta webhooks to prevent retries
  }
});

router.post('/logout', (_req, res) => {
  res.clearCookie('m2m_token');
  res.json({ message: 'Logged out successfully.' });
});

export default router;
```

## 6. End-to-End Frontend Implementation

### 6.1 Clean Firebase Configuration (`frontend/src/lib/firebase.ts`)

*Resolves `TASK-05.4` by removing `'mock-api-key'` and exporting safe guards.*

```typescript
import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, OAuthProvider, Auth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.authDomain &&
  firebaseConfig.projectId
);

export const isAppleLoginEnabled =
  isFirebaseConfigured && import.meta.env.VITE_ENABLE_APPLE_LOGIN === 'true';

export const isWhatsAppOtpEnabled =
  import.meta.env.VITE_ENABLE_WHATSAPP_OTP === 'true';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

if (isFirebaseConfigured) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
  auth = getAuth(app);
}

export const googleProvider = new GoogleAuthProvider();
export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export { auth };
```

### 6.2 Real Signup Form Wiring (`frontend/src/components/onboarding/SignUpFormScreen.tsx`)

*Resolves `TASK-05.3` by removing hardcoded `'prov-nurse-new'` and posting full credentials to `/api/auth/signup`.*

```tsx
import React, { useState } from 'react';

interface Props {
  onSuccess: (user: any, token: string) => void;
}

export const SignUpFormScreen: React.FC<Props> = ({ onSuccess }) => {
  const [role, setRole] = useState<'patient' | 'provider'>('patient');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          fullName,
          email: email || undefined,
          phone: phone || undefined,
          password,
          role,
          licenseNumber: role === 'provider' ? licenseNumber : undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Signup failed');

      onSuccess(data.user, data.token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex gap-2">
        <button type="button" onClick={() => setRole('patient')} className={role === 'patient' ? 'font-bold underline' : ''}>
          Patient
        </button>
        <button type="button" onClick={() => setRole('provider')} className={role === 'provider' ? 'font-bold underline' : ''}>
          Healthcare Provider
        </button>
      </div>

      <input type="text" placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
      <input type="email" placeholder="Email Address" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="tel" placeholder="Mobile / WhatsApp (+919876543210)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input type="password" placeholder="Password (min 8 chars)" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />

      {role === 'provider' && (
        <input
          type="text"
          placeholder="Medical / Nursing License Number"
          value={licenseNumber}
          onChange={(e) => setLicenseNumber(e.target.value)}
          required
        />
      )}

      {error && <p className="text-red-600 text-sm">{error}</p>}
      <button type="submit" disabled={loading}>
        {loading ? 'Creating Account...' : 'Create Account'}
      </button>
    </form>
  );
};
```

### 6.3 Unified Login Component (`frontend/src/components/auth/UnifiedAuthScreen.tsx`)

*Supports Email/Mobile + Password, Email OTP, WhatsApp OTP, SMS OTP, Google Login, and Apple Login.*

```tsx
import React, { useState } from 'react';
import { signInWithPopup, signInWithPhoneNumber, RecaptchaVerifier, ConfirmationResult } from 'firebase/auth';
import {
  auth,
  googleProvider,
  appleProvider,
  isFirebaseConfigured,
  isAppleLoginEnabled,
  isWhatsAppOtpEnabled,
} from '../../lib/firebase';

export const UnifiedAuthScreen: React.FC<{ onAuthSuccess: (user: any, token: string) => void }> = ({ onAuthSuccess }) => {
  const [authMode, setAuthMode] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState(''); // Email or Mobile (+91...)
  const [mobileOtpChannel, setMobileOtpChannel] = useState<'whatsapp' | 'sms'>(
    isWhatsAppOtpEnabled ? 'whatsapp' : 'sms'
  );
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [activeChannel, setActiveChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [firebaseConfirm, setFirebaseConfirm] = useState<ConfirmationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const API = import.meta.env.VITE_API_BASE_URL;
  const isEmailInput = identifier.includes('@');

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/auth/login/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      onAuthSuccess(data.user, data.token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setLoading(true);
    setError(null);
    const chosenChannel = isEmailInput ? 'email' : mobileOtpChannel;
    try {
      const res = await fetch(`${API}/api/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, channel: chosenChannel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);

      setActiveChannel(data.channel);

      // If SMS uses Firebase Client Phone Auth (10 free SMS/day)
      if (data.mode === 'firebase_client') {
        if (!auth) throw new Error('Firebase SMS is not configured.');
        const verifier = new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'invisible' });
        const confirmation = await signInWithPhoneNumber(auth, data.identifier, verifier);
        setFirebaseConfirm(confirmation);
      }

      setOtpStep('verify');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (firebaseConfirm) {
        const cred = await firebaseConfirm.confirm(otpCode);
        const idToken = await cred.user.getIdToken();
        const res = await fetch(`${API}/api/auth/firebase/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ idToken }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        onAuthSuccess(data.user, data.token);
      } else {
        // Verify Email OTP or WhatsApp OTP directly on Hostinger backend
        const res = await fetch(`${API}/api/auth/otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ identifier, code: otpCode, channel: activeChannel }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        onAuthSuccess(data.user, data.token);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSocialLogin = async (providerType: 'google' | 'apple') => {
    if (!auth || !isFirebaseConfigured) return;
    setLoading(true);
    setError(null);
    try {
      const provider = providerType === 'google' ? googleProvider : appleProvider;
      const result = await signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();

      const res = await fetch(`${API}/api/auth/firebase/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      onAuthSuccess(data.user, data.token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="flex gap-2">
        <button type="button" onClick={() => { setAuthMode('password'); setOtpStep('request'); }}>
          Password Login
        </button>
        <button type="button" onClick={() => { setAuthMode('otp'); setOtpStep('request'); }}>
          OTP Login (Email / WhatsApp / SMS)
        </button>
      </div>

      {authMode === 'password' ? (
        <form onSubmit={handlePasswordLogin} className="space-y-3">
          <input
            type="text"
            placeholder="Email or Mobile (+919876543210)"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button type="submit" disabled={loading}>Sign In</button>
        </form>
      ) : otpStep === 'request' ? (
        <div className="space-y-3">
          <input
            type="text"
            placeholder="Email or Mobile (+919876543210)"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />

          {/* Show WhatsApp vs SMS toggle when user enters a phone number */}
          {!isEmailInput && identifier.trim().length > 0 && (
            <div className="flex gap-3 text-sm">
              {isWhatsAppOtpEnabled && (
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="otpChannel"
                    checked={mobileOtpChannel === 'whatsapp'}
                    onChange={() => setMobileOtpChannel('whatsapp')}
                  />
                  WhatsApp OTP (Instant)
                </label>
              )}
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="otpChannel"
                  checked={mobileOtpChannel === 'sms'}
                  onChange={() => setMobileOtpChannel('sms')}
                />
                SMS OTP
              </label>
            </div>
          )}

          <button type="button" onClick={handleRequestOtp} disabled={loading}>
            {isEmailInput
              ? 'Send Email OTP'
              : mobileOtpChannel === 'whatsapp'
              ? 'Send WhatsApp Code'
              : 'Send SMS Code'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-3">
          <p className="text-sm text-gray-600">
            Enter the 6-digit code sent via <strong>{activeChannel.toUpperCase()}</strong> to {identifier}
          </p>
          <input
            type="text"
            placeholder="Enter 6-digit OTP"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            maxLength={6}
            required
          />
          <button type="submit" disabled={loading}>Verify & Sign In</button>
        </form>
      )}

      <div id="recaptcha-container" />

      {isFirebaseConfigured && (
        <div className="pt-4 border-t space-y-2">
          <button type="button" onClick={() => handleSocialLogin('google')} disabled={loading}>
            Continue with Google
          </button>
          {isAppleLoginEnabled && (
            <button type="button" onClick={() => handleSocialLogin('apple')} disabled={loading}>
              Continue with Apple
            </button>
          )}
        </div>
      )}

      {error && <p className="text-red-600 text-sm">{error}</p>}
    </div>
  );
};
```

## 7. Step-by-Step Deployment & WhatsApp Setup Plan

1. **Database Migration (Day 1):**
   * Run the updated Section 3 SQL queries (`users`, `auth_otps` with `'whatsapp'` channel, and `whatsapp_message_logs`) in phpMyAdmin on Hostinger (`u822437904_map2medic`).
2. **Hostinger Email Setup (Day 1):**
   * Create `noreply@map2medic.com` in Hostinger hPanel → Emails, and configure `SMTP_HOST=smtp.hostinger.com` (`465`) in `server/.env`.
3. **Meta WhatsApp Cloud API Setup (Day 1–2):**
   * Go to [Meta for Developers](https://developers.facebook.com) → Create an App (**Business** type) → Add the **WhatsApp** product.
   * Link your Map2Medic business phone number and create a **System User** in Meta Business Settings with `whatsapp_business_messaging` permission to generate a permanent `WHATSAPP_ACCESS_TOKEN`.
   * Under **WhatsApp Manager → Message Templates**, create an **Authentication** template named `map2medic_auth_otp` (with one-tap autofill/copy code enabled) and wait for Meta approval (usually takes 1–5 minutes).
   * Configure the Meta Webhook URL (`https://api.map2medic.com/api/auth/whatsapp/webhook`) using your `WHATSAPP_WEBHOOK_VERIFY_TOKEN` and subscribe to `messages` status updates.
4. **Backend Deployment (Day 2):**
   * Install dependencies: `npm install bcrypt jsonwebtoken nodemailer libphonenumber-js firebase-admin express-rate-limit cookie-parser`
   * Deploy `authHelpers.ts`, `whatsappService.ts`, `authService.ts`, `rbac.ts`, and `routes/auth.ts`.
   * Confirm `isDemoValid` is deleted (`TASK-05.2`).
5. **Firebase & Frontend Integration (Day 3):**
   * Enable **Google** sign-in (Free) and **Phone** sign-in (with QA test numbers) in Firebase Console.
   * *(Optional — requires $99/yr Apple Developer account)* Configure Services ID & `.p8` key for **Apple** sign-in and set `VITE_ENABLE_APPLE_LOGIN=true`.
   * Deploy updated `firebase.ts`, `SignUpFormScreen.tsx`, and `UnifiedAuthScreen.tsx` and run end-to-end QA across Email OTP, WhatsApp OTP, SMS OTP, Password Login, and Google Sign-In.