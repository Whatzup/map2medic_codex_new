import {recordSweep} from './operations.ts';
import {randomUUID} from 'node:crypto';
import {executeStmt,queryOne,queryAll,withTransaction,type DbConnection} from '../db.ts';
import {HttpError} from './adminAuth.ts';

export async function notify(conn:DbConnection,user:string,title:string,body:string,type:string) {
  await executeStmt(conn,`INSERT INTO notifications (id,user_id,title,body,type,is_read,created_at)
    VALUES (?,?,?,?,?,0,NOW())`,[randomUUID(),user,title.slice(0,255),body,type]);
}

export function enqueueSafety(conn:DbConnection,id:number) {
  return executeStmt(conn,'INSERT INTO safety_delivery(escalation_id) VALUES (?)',[id]);
}

// The escalation and durable job commit before notification delivery is attempted.
// The job lock makes concurrent workers safe. No clinical notes or coordinates in alerts.
export async function deliverNextSafety() {
  return withTransaction(async conn=>{
    const job=await queryOne(conn,`SELECT escalation_id,attempts FROM safety_delivery
      WHERE acknowledged_at IS NULL AND next_attempt_at<=NOW()
      ORDER BY next_attempt_at,escalation_id LIMIT 1 FOR UPDATE SKIP LOCKED`,[]);
    if (!job) return false;
    const id=job.escalation_id;
    const event=await queryOne(conn,'SELECT escalation_type,severity,assigned_admin_or_doctor FROM visit_escalations WHERE id=?',[id]);
    const staff=await queryAll(conn,`SELECT uid FROM users WHERE role='admin' AND account_status='active'
      AND (admin_role='super_admin' OR EXISTS (SELECT 1 FROM admin_permissions p
        WHERE p.role_name=users.admin_role AND p.resource='bookings' AND p.action='write'))
      AND (? IS NULL OR uid=? OR (? >= 2 AND admin_role='super_admin'))
      AND (NOT EXISTS(SELECT 1 FROM safety_roster WHERE available_until>NOW()) OR
       EXISTS(SELECT 1 FROM safety_roster r WHERE r.uid COLLATE utf8mb4_unicode_ci=users.uid AND r.available_until>NOW() AND (r.priority=1 OR ?>=2))
       OR (? >=2 AND admin_role='super_admin'))`,[event?.assigned_admin_or_doctor??null,event?.assigned_admin_or_doctor??null,job.attempts,job.attempts,job.attempts]);
    await executeStmt(conn,`UPDATE safety_delivery SET attempts=attempts+1,
      next_attempt_at=TIMESTAMPADD(SECOND,?,NOW()) WHERE escalation_id=?`,[job.attempts===0?30:Math.min(300,30*2**Math.min(4,job.attempts)),id]);
    if (!staff.length || !event) return {processed:true,delivered:false};
    await executeStmt(conn,'SAVEPOINT alerts',[]);
    try {
      const sos=event.escalation_type==='LONE_WORKER_SOS';
      for(const admin of staff) await notify(conn,admin.uid,
        sos?'Urgent clinician SOS':'Doctor consultation requested',
        'Review escalation #'+id+' in the operations queue.',sos?'lone_worker_sos':'doctor_escalation');
      await executeStmt(conn,'UPDATE safety_delivery SET notified_at=COALESCE(notified_at,NOW()) WHERE escalation_id=?',[id]);
    } catch {
      await executeStmt(conn,'ROLLBACK TO SAVEPOINT alerts',[]);
      console.warn('Safety notification deferred',id);
      return {processed:true,delivered:false};
    }
    return {processed:true,delivered:true};
  });
}

let busy=false;
export async function processSafetyQueue() {
  if (busy) return false;
  busy=true;
  try {
    let delivered=false,failed=false;
    for(let i=0;i<20;i++){
      const result=await deliverNextSafety();if(!result)break;
      delivered ||= result.delivered;failed ||= !result.delivered;
    }
    if(failed){recordSweep('safety',false);return false;}
    else if(delivered)recordSweep('safety',true);
    return true;
  }
  catch { recordSweep('safety',false); console.warn('Safety queue unavailable');return false; }
  finally {busy=false;}
}

export function acknowledgeSafety(id:number,uid:string,supervisor=false) {
  return withTransaction(async conn=>{
    const event=await queryOne(conn,'SELECT status,assigned_admin_or_doctor FROM visit_escalations WHERE id=? FOR UPDATE',[id]);
    if (!event) throw new HttpError(404,'Escalation unavailable');
    if(event.assigned_admin_or_doctor&&event.assigned_admin_or_doctor!==uid&&!supervisor)throw new HttpError(403,'Alert assigned to another operator');
    if(event.status==='ACKNOWLEDGED' && event.assigned_admin_or_doctor===uid) return;
    if(event.status!=='OPEN') throw new HttpError(409,'Escalation already handled');
    await executeStmt(conn,"UPDATE visit_escalations SET status='ACKNOWLEDGED',assigned_admin_or_doctor=? WHERE id=?",[uid,id]);
    await executeStmt(conn,"INSERT INTO safety_history(escalation_id,actor_uid,action) VALUES(?,?,'ACKNOWLEDGED')",[id,uid]);
    await executeStmt(conn,'UPDATE safety_delivery SET acknowledged_at=NOW() WHERE escalation_id=?',[id]);
  });
}

export function resolveSafety(id:number, uid:string, supervisor:boolean, note?:unknown) {
  if(note!==undefined&&(typeof note!=='string'||!note.trim()||note.length>2000))throw new HttpError(400,'A short closure note is required');
  return withTransaction(async conn=>{
    const event=await queryOne(conn,'SELECT status,assigned_admin_or_doctor FROM visit_escalations WHERE id=? FOR UPDATE',[id]);
    if (!event) throw new HttpError(404,'Escalation unavailable');
    if(!supervisor && event.assigned_admin_or_doctor!==uid)
      throw new HttpError(403,'Only the assigned operator or supervisor can resolve this alert');
    if(event.status==='RESOLVED') return;
    if(event.status!=='ACKNOWLEDGED') throw new HttpError(409,'Acknowledge the alert first');
    await executeStmt(conn,"UPDATE visit_escalations SET status='RESOLVED',resolved_at=NOW() WHERE id=?",[id]);
    await executeStmt(conn,"INSERT INTO safety_history(escalation_id,actor_uid,action,note) VALUES(?,?,'RESOLVED',?)",[id,uid,typeof note==='string'?note.trim():null]);
  });
}
