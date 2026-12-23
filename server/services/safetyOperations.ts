import {withTransaction,withConnection,executeStmt,queryOne,queryAll} from '../db.ts';
import {HttpError,writeAdminAuditLog,type AdminPrincipal} from './adminAuth.ts';
const eligible=`role='admin' AND account_status='active' AND (admin_role='super_admin' OR EXISTS
 (SELECT 1 FROM admin_permissions p WHERE p.role_name=users.admin_role AND p.resource='bookings' AND p.action='write'))`;
export async function setDuty(admin:AdminPrincipal,body:Record<string,any>){
 if(typeof body.uid!=='string'||!Number.isInteger(body.hours)||body.hours<0||body.hours>24||![1,2].includes(body.priority))throw new HttpError(400,'Operator, hours 0–24 and priority 1 or 2 required');
 return withTransaction(async c=>{
  const user=await queryOne(c,'SELECT uid FROM users WHERE uid=? AND '+eligible,[body.uid]);if(!user)throw new HttpError(400,'Operator is not eligible');
  await executeStmt(c,`INSERT INTO safety_roster(uid,available_until,priority,updated_by) VALUES(?,TIMESTAMPADD(HOUR,?,NOW()),?,?)
   ON DUPLICATE KEY UPDATE available_until=VALUES(available_until),priority=VALUES(priority),updated_by=VALUES(updated_by)`,[body.uid,body.hours,body.priority,admin.uid]);
  await writeAdminAuditLog(c,{admin,action:'SAFETY_DUTY',targetType:'user',targetId:body.uid,afterState:{hours:body.hours,priority:body.priority}});
  return {success:true};
 });
}
export async function dutyRoster(){return withConnection(c=>queryAll(c,`SELECT users.uid,users.name,r.available_until,r.priority
 FROM users LEFT JOIN safety_roster r ON r.uid COLLATE utf8mb4_unicode_ci=users.uid WHERE ${eligible} ORDER BY r.priority,users.uid`));}
export async function changeSafety(id:number,admin:AdminPrincipal,body:Record<string,any>){
 if(!Number.isSafeInteger(id)||id<1||!['REASSIGN','REOPEN'].includes(body.action)||typeof body.note!=='string'||!body.note.trim()||body.note.length>2000)
  throw new HttpError(400,'Action and short operational note required');
 return withTransaction(async c=>{
  const event=await queryOne(c,'SELECT status,assigned_admin_or_doctor FROM visit_escalations WHERE id=? FOR UPDATE',[id]);
  if(!event)throw new HttpError(404,'Alert unavailable');
  if(admin.adminRole!=='super_admin'&&event.assigned_admin_or_doctor!==admin.uid)throw new HttpError(403,'Assigned operator or supervisor required');
  if(body.action==='REOPEN'){
   if(event.status!=='RESOLVED')throw new HttpError(409,'Only resolved alerts can be reopened');
   await executeStmt(c,"UPDATE visit_escalations SET status='OPEN',assigned_admin_or_doctor=NULL,resolved_at=NULL WHERE id=?",[id]);
  }else{
   if(event.status==='RESOLVED')throw new HttpError(409,'Reopen the alert first');
   const target=await queryOne(c,'SELECT uid FROM users WHERE uid=? AND '+eligible,[body.uid]);if(!target)throw new HttpError(400,'Operator unavailable');
   await executeStmt(c,"UPDATE visit_escalations SET status='OPEN',assigned_admin_or_doctor=? WHERE id=?",[body.uid,id]);
  }
  await executeStmt(c,'UPDATE safety_delivery SET acknowledged_at=NULL,next_attempt_at=NOW(),attempts=0 WHERE escalation_id=?',[id]);
  await executeStmt(c,'INSERT INTO safety_history(escalation_id,actor_uid,action,note) VALUES(?,?,?,?)',[id,admin.uid,body.action,body.note.trim()]);
  return {success:true};
 });
}
