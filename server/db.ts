import {measure} from './telemetry.ts';
import mysql from 'mysql2/promise';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { MYSQL_CONFIG } from './config.ts';

export type DbRow = Record<string, any>;
export type DbConnection = PoolConnection;

const configuredLimit = Number.parseInt(process.env.MYSQL_CONNECTION_LIMIT || '10', 10);
const connectionLimit = Number.isFinite(configuredLimit)
  ? Math.max(1, Math.min(20, configuredLimit))
  : 10;

const pool: Pool = mysql.createPool({
  ssl: MYSQL_CONFIG.ssl,
  ...(MYSQL_CONFIG.allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  host: MYSQL_CONFIG.host,
  port: MYSQL_CONFIG.port,
  user: MYSQL_CONFIG.user,
  password: MYSQL_CONFIG.password,
  database: MYSQL_CONFIG.database,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit,
  maxIdle: Math.min(4, connectionLimit),
  idleTimeout: 60000,
  queueLimit: 100,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: 8000,
});

async function acquire(): Promise<PoolConnection> {
  return new Promise((resolve,reject)=>{
    let expired=false;
    const timer=setTimeout(()=>{
      expired=true;
      reject(Object.assign(new Error('Connection wait exceeded'),{code:'ETIMEDOUT'}));
    },5000);
    pool.getConnection().then(c=>{
      clearTimeout(timer);
      if(expired) c.release(); else resolve(c);
    },err=>{clearTimeout(timer); reject(err)});
  });
}

const DISCONNECT_CODES = new Set([
  'PROTOCOL_CONNECTION_LOST',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'ER_CLIENT_INTERACTION_TIMEOUT',
]);

const DISCONNECT_ERRNOS = new Set([2006, 2013, 2055, 4031]);

export function isMysqlDisconnectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: unknown; errno?: unknown; message?: unknown };
  if (typeof anyErr.code === 'string' && DISCONNECT_CODES.has(anyErr.code)) {
    return true;
  }
  if (typeof anyErr.errno === 'number' && DISCONNECT_ERRNOS.has(anyErr.errno)) {
    return true;
  }
  const msg = String(anyErr.message || '').toLowerCase();
  return (
    msg.includes('gone away') ||
    msg.includes('lost connection') ||
    msg.includes('connection lost') ||
    msg.includes('connection reset') ||
    msg.includes('broken pipe') ||
    msg.includes('closed state')
  );
}

function sanitizeParams(params: unknown[] = []): unknown[] {
  return params.map((v) => (v === undefined ? null : v));
}

export async function queryAll(
  conn: PoolConnection,
  sql: string,
  params: unknown[] = []
): Promise<DbRow[]> {
  const [rows] = await measure('database.query',()=>conn.query<RowDataPacket[]>(sql, sanitizeParams(params)));
  return Array.isArray(rows) ? rows : [];
}

export async function queryOne(
  conn: PoolConnection,
  sql: string,
  params: unknown[] = []
): Promise<DbRow | null> {
  const rows = await queryAll(conn, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export async function executeStmt(
  conn: PoolConnection,
  sql: string,
  params: unknown[] = []
): Promise<number> {
  const [result] = await measure('database.write',()=>conn.query<ResultSetHeader>(sql, sanitizeParams(params)));
  return result?.affectedRows ?? 0;
}

export async function withConnection<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let conn: PoolConnection | null = null;
    try {
      conn = await measure('database.acquire',()=>acquire());
      return await fn(conn);
    } catch (err) {
      if (attempt === 0 && isMysqlDisconnectError(err)) {
        if (conn) {
          try {
            conn.destroy();
          } catch {
            // ignore
          }
          conn = null;
        }
        continue;
      }
      throw err;
    } finally {
      if (conn) {
        try {
          conn.release();
        } catch {
          // ignore
        }
      }
    }
  }
  throw new Error('Failed to acquire MySQL connection.');
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let conn: PoolConnection | null = null;
    let inTx = false;
    let committing=false;
    try {
      conn = await measure('database.acquire',()=>acquire());
      await conn.beginTransaction();
      inTx = true;
      const result = await fn(conn);
      committing=true;
      await conn.commit();
      inTx = false;
      return result;
    } catch (err) {
      if (conn && inTx) {
        try {
          await conn.rollback();
        } catch {
          // ignore rollback error on broken socket
        }
      }
      // MariaDB can request a transaction restart after a concurrent locked read.
      // Retry only after rollback and never after an attempted commit.
      if (!committing && attempt === 0 && (isMysqlDisconnectError(err) || (err as {code?:string})?.code === 'ER_CHECKREAD')) {
        if (conn) {
          try {
            conn.destroy();
          } catch {
            // ignore
          }
          conn = null;
        }
        continue;
      }
      throw err;
    } finally {
      if (conn) {
        try {
          conn.release();
        } catch {
          // ignore
        }
      }
    }
  }
  throw new Error('Failed to complete MySQL transaction.');
}

export async function warmUpPool(minConnections = 2): Promise<number> {
  const conns: PoolConnection[] = [];
  let opened = 0;
  for (let i = 0; i < Math.min(minConnections,connectionLimit); i++) {
    try {
      const c = await measure('database.acquire',()=>acquire());
      conns.push(c);
      await c.ping();
      opened += 1;
    } catch (err) {
      console.warn('MySQL warmup unavailable');
      break;
    }
  }
  for (const c of conns) {
    try {
      c.release();
    } catch {
      // ignore
    }
  }
  return opened;
}

export async function closePool(): Promise<void> {
  await pool.end();
}

export function safeJsonParse(val: unknown): any {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'string' && !Buffer.isBuffer(val)) return val;
  try {
    return JSON.parse(String(val));
  } catch {
    return null;
  }
}

export function safeIsoUtc(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return val.toISOString();
  }
  const s = String(val).trim();
  return s || null;
}

export function safeDateStr(val: unknown, fallbackVal: unknown = null): string {
  for (const cand of [val, fallbackVal]) {
    if (!cand) continue;
    if (cand instanceof Date) {
      if (!Number.isNaN(cand.getTime())) {
        return cand.toISOString().slice(0, 10);
      }
      continue;
    }
    const s = String(cand).trim();
    if (s.length >= 10) return s.slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function num(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
}
