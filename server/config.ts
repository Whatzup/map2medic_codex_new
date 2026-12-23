import dotenv from 'dotenv';
import {loadLocalGatewayEnv} from './gatewayConfig.ts';
import {resolveUploadsRoot} from './uploadsConfig.ts';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function resolveCurrentDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  try {
    if (import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {
    // ignore
  }
  return process.cwd();
}

function findProjectRoot(startDir: string): string {
  let dir = startDir;
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return process.cwd();
}

export const PROJECT_ROOT = findProjectRoot(resolveCurrentDir());

const localDb = process.env.M2M_LOCAL_DB === '1';
loadLocalGatewayEnv(PROJECT_ROOT);
if (!localDb && process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), override: false, quiet: true });
}

export const UPLOADS_ROOT = resolveUploadsRoot(PROJECT_ROOT, process.env.UPLOADS_ROOT);

export interface MySQLConfig {
  ssl?: {rejectUnauthorized:true;ca?:string};
  allowPublicKeyRetrieval?: boolean;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function resolveMySQLConfig(): MySQLConfig {
  let host = (process.env.MYSQL_HOST || 'localhost').trim();
  let port = Number(process.env.MYSQL_PORT || '3306');
  let user = (process.env.MYSQL_USER || '').trim();
  let password = process.env.MYSQL_PASSWORD ?? '';
  let database = (process.env.MYSQL_DATABASE || '').trim();

  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    try {
      const normalized = databaseUrl.replace(/^mysql\+pymysql:\/\//i, 'mysql://');
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'mysql:' || !parsed.hostname || !parsed.username || parsed.pathname.length < 2)
        throw new Error('Incomplete MySQL URL');
      host = parsed.hostname;
      port = 3306;
      if (parsed.port) port = Number.parseInt(parsed.port, 10) || port;
      if (parsed.username) user = decodeURIComponent(parsed.username);
      if (parsed.password !== undefined) password = decodeURIComponent(parsed.password);
      if (parsed.pathname && parsed.pathname.length > 1) {
        database = parsed.pathname.replace(/^\/+/, '');
      }
    } catch {
      throw new Error('Invalid DATABASE_URL. Expected a complete MySQL connection URL.');
    }
  }

  if (!host || !database || !user || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Missing or invalid MySQL configuration');
  const mode=process.env.MYSQL_SSL_MODE || 'default';
  if(!['default','verify'].includes(mode)) throw new Error('Unknown MYSQL_SSL_MODE');
  const ca=process.env.MYSQL_SSL_CA_PATH;
  if(ca && mode!=='verify') throw new Error('A MySQL CA requires verify mode');
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  return { host, port, user, password, database,
    ...(mode==='verify'
      ? {ssl:{rejectUnauthorized:true as const,...(ca?{ca:fs.readFileSync(ca,'utf8')}:{})}}
      : isLoopback ? {allowPublicKeyRetrieval:true} : {}) };

}

export const MYSQL_CONFIG = resolveMySQLConfig();
if (localDb && (MYSQL_CONFIG.host !== '127.0.0.1' || MYSQL_CONFIG.port !== 3307 ||
    MYSQL_CONFIG.database !== 'map2medic_dev' || MYSQL_CONFIG.user !== 'map2medic_dev' ||
    !MYSQL_CONFIG.password || process.env.DATABASE_URL)) {
  throw new Error('Refusing unexpected local MySQL target');
}

const allowedOriginsRaw =
  process.env.ALLOWED_ORIGINS ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173');

export const ALLOWED_ORIGINS: string[] = allowedOriginsRaw
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
if (appUrl && appUrl !== 'MY_APP_URL' && !ALLOWED_ORIGINS.includes(appUrl)) {
  ALLOWED_ORIGINS.push(appUrl);
}

export function isAllowedOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) return false;
    return ALLOWED_ORIGINS.some(entry => entry.toLowerCase() === url.origin);
  } catch { return false; }
}

export const ACCEPTANCE_WINDOW_SECONDS = 20;

const parsedCommission = Number.parseFloat(process.env.PLATFORM_COMMISSION_PCT || '15');
export const PLATFORM_COMMISSION_PCT =
  Number.isFinite(parsedCommission) && parsedCommission >= 0 && parsedCommission <= 50
    ? Math.round(parsedCommission * 100) / 100
    : 15.0;

const parsedMinPayout = Number.parseFloat(process.env.MIN_PAYOUT_AMOUNT || '100');
export const MIN_PAYOUT_AMOUNT_INR =
  Number.isFinite(parsedMinPayout) && parsedMinPayout >= 1 ? Math.round(parsedMinPayout * 100) / 100 : 100.0;

export const ACTIVE_PROVIDER_BOOKING_STATUSES = [
  'requested',
  'accepted',
  'enroute',
  'on_the_way',
  'en_route',
  'arriving',
  'arrived',
  'assigned',
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
  'awaiting_provider_approval',
  'confirmed',
  'scheduled',
  'pending',
];

export const PRE_ACCEPTANCE_REDACTION_STATUSES = new Set([
  'requested',
  'searching',
  'assigning',
  'awaiting_provider_approval',
  'reassigning',
  'provider_cancelled',
  'pending',
  'no_provider_available',
]);

export const TERMINAL_BOOKING_STATUSES = new Set(['completed', 'cancelled']);

export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
};
