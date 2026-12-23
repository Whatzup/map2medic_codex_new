import { randomUUID } from 'node:crypto';
import { executeStmt, queryOne, withConnection, withTransaction, type DbConnection } from '../db.ts';
import { emitRealtimeEvent } from '../realtime.ts';
import { stage } from './visitPolicy.ts';
import { HttpError } from './adminAuth.ts';
import { bookingScope } from './bookingScope.ts';
import type { AuthUser } from '../middleware/rbac.ts';

async function lockVisit(conn: DbConnection, id: string, actor?: AuthUser) {
  const scope = actor ? bookingScope(actor) : {sql: '1=1', args: []};
  const row = await queryOne(conn, `SELECT status FROM bookings WHERE id=? AND ${scope.sql} FOR UPDATE`,
    [id, ...scope.args]);
  if (!row) throw new HttpError(404, 'Visit unavailable');
  if (stage(row.status) !== 'in_progress') throw new HttpError(409, 'An active visit is required');
}

const eligibleDoctor = `SELECT p.id FROM providers p JOIN users u ON p.user_id=u.uid
  WHERE p.id=? AND p.verification_status='approved' AND u.account_status='active'
  AND u.role='provider' AND p.license_expires_at>=CURRENT_DATE`;

export async function getOrCreateTeleconsultSession(bookingId: string, actor: AuthUser) {
  if (!actor?.uid) throw new HttpError(403, 'Authentication required');
  return withTransaction(async conn => {
    // Serializing on the parent also handles the first request, when there is no session to lock.
    await lockVisit(conn, bookingId, actor);
    const existing = await queryOne(conn,
      'SELECT * FROM teleconsult_sessions WHERE booking_id=? ORDER BY id LIMIT 1 FOR UPDATE', [bookingId]);
    if (existing) return existing;
    const configured = process.env.TELECONSULT_DOCTOR_ID?.trim();
    if (!configured || !await queryOne(conn, eligibleDoctor + ' AND p.is_available=1 FOR UPDATE', [configured]))
      throw new HttpError(409, 'Supervising clinician unavailable');
    const id = 'tc-' + randomUUID();
    await executeStmt(conn, `INSERT INTO teleconsult_sessions
      (id,booking_id,supervising_doctor_id,room_provider,channel_name,status)
      VALUES (?,?,?,'agora',?,'waiting_for_doctor')`, [id, bookingId, configured, 'tele-' + randomUUID()]);
    return queryOne(conn, 'SELECT * FROM teleconsult_sessions WHERE id=?', [id]);
  });
}

export function getTeleconsultSessionByBooking(bookingId: string) {
  return withConnection(conn => queryOne(conn,
    'SELECT * FROM teleconsult_sessions WHERE booking_id=? ORDER BY id LIMIT 1', [bookingId]));
}

function note(value: unknown) {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length > 12000) throw new HttpError(400, 'Invalid consultation notes');
  return value.trim() || null;
}

async function transition(id: string, doctor: string, action: 'live' | 'completed',
    directives: string | null = null, prescription: string | null = null) {
  const {session, changed} = await withTransaction(async conn => {
    const ref = await queryOne(conn, 'SELECT booking_id FROM teleconsult_sessions WHERE id=? AND supervising_doctor_id=?', [id, doctor]);
    if (!ref) throw new HttpError(404, 'Consultation unavailable');
    await lockVisit(conn, ref.booking_id);
    const row = await queryOne(conn, `SELECT * FROM teleconsult_sessions
      WHERE id=? AND booking_id=? AND supervising_doctor_id=? FOR UPDATE`, [id, ref.booking_id, doctor]);
    if (!row || !await queryOne(conn, eligibleDoctor + ' FOR UPDATE', [doctor]))
      throw new HttpError(403, 'Clinician unavailable');
    if (row.status === action) {
      if (action === 'completed' && (row.clinical_directives !== directives || row.prescription_notes !== prescription))
        throw new HttpError(409, 'Consultation already finalized with different notes');
      return {session: row, changed: false};
    }
    if (row.status !== (action === 'live' ? 'waiting_for_doctor' : 'live'))
      throw new HttpError(409, 'Invalid consultation transition');
    if (action === 'live') {
      await executeStmt(conn, "UPDATE teleconsult_sessions SET status='live',started_at=UTC_TIMESTAMP() WHERE id=?", [id]);
    } else {
      await executeStmt(conn, `UPDATE teleconsult_sessions SET status='completed', ended_at=UTC_TIMESTAMP(),
        clinical_directives=?, prescription_notes=? WHERE id=?`, [directives, prescription, id]);
    }
    const session = await queryOne(conn, 'SELECT * FROM teleconsult_sessions WHERE id=?', [id]);
    if (!session) throw new HttpError(404, 'Consultation unavailable');
    return {session, changed: true};
  });
  if (changed) emitRealtimeEvent('teleconsult_update', {
    bookingId: session.booking_id, session: {id, status: session.status}
  });
  return session;
}

export function startTeleconsultSession(id: string, doctor: string) {
  return transition(id, doctor, 'live');
}
export async function completeTeleconsultSession(id: string, doctor: string, directives?: unknown, prescription?: unknown) {
  const session = await transition(id, doctor, 'completed', note(directives), note(prescription));
  return {success:true, session};
}
