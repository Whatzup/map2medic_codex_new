import {randomUUID} from 'node:crypto';
import {HttpError} from './adminAuth.ts';
import {queryOne,queryAll,executeStmt,withTransaction,withConnection} from '../db.ts';
export async function openCase(uid:string,body:Record<string,any>){
 if(!['PAYMENT','REFUND','BOOKING','DOCUMENT','OTHER'].includes(body.category)||typeof body.subject!=='string'||!body.subject.trim()||body.subject.length>200)
  throw new HttpError(400,'Choose a category and enter a short subject');
 const id=randomUUID();
 return withTransaction(async c=>{
  await queryOne(c,'SELECT uid FROM users WHERE uid=? FOR UPDATE',[uid]);
  const count=await queryOne(c,"SELECT COUNT(*) n FROM operations_cases WHERE owner_uid=? AND status IN ('OPEN','ASSIGNED')",[uid]);
  if(Number(count?.n)>=20)throw new HttpError(429,'Please follow up an existing open case');
  if(body.receipt&&!await queryOne(c,'SELECT receipt FROM checkout_intents WHERE receipt=? AND user_id=?',[body.receipt,uid]))throw new HttpError(404,'Checkout unavailable');
  await executeStmt(c,'INSERT INTO operations_cases(id,owner_uid,receipt,category,subject) VALUES(?,?,?,?,?)',[id,uid,body.receipt||null,body.category,body.subject.trim()]);
  await executeStmt(c,"INSERT INTO operations_case_events(case_id,actor_uid,action) VALUES(?,?,'OPEN')",[id,uid]);
  return {id};
 });
}
export async function listCases(uid:string|null){return withConnection(c=>queryAll(c,
 'SELECT id,owner_uid,receipt,category,subject,status,assigned_uid,created_at,updated_at FROM operations_cases'+(uid?' WHERE owner_uid=?':'')+' ORDER BY created_at DESC LIMIT 200',uid?[uid]:[]));}
export async function caseTimeline(id:string,uid:string|null){return withConnection(async c=>{
 const item=await queryOne(c,'SELECT * FROM operations_cases WHERE id=?'+(uid?' AND owner_uid=?':''),uid?[id,uid]:[id]);
 if(!item)throw new HttpError(404,'Case unavailable');
 return {item,events:await queryAll(c,'SELECT action,note,created_at FROM operations_case_events WHERE case_id=? ORDER BY id',[id])};
});}
export async function updateCase(id:string,actor:string,body:Record<string,any>){
 if(!['ASSIGNED','RESOLVED','CLOSED','OPEN'].includes(body.status)||typeof body.note!=='string'||!body.note.trim()||body.note.length>2000)
  throw new HttpError(400,'Status and a short update are required');
 return withTransaction(async c=>{
  const item=await queryOne(c,'SELECT * FROM operations_cases WHERE id=? FOR UPDATE',[id]);if(!item)throw new HttpError(404,'Case unavailable');
  const assigned=body.assignedUid??item.assigned_uid;
  if(body.status==='ASSIGNED'&&!assigned)throw new HttpError(400,'Choose an operator');
  if(assigned&&!await queryOne(c,"SELECT uid FROM users WHERE uid=? AND role='admin' AND account_status='active'",[assigned]))throw new HttpError(400,'Operator unavailable');
  if(body.status==='CLOSED'&&item.status!=='RESOLVED')throw new HttpError(409,'Resolve the case before closing');
  await executeStmt(c,'UPDATE operations_cases SET status=?,assigned_uid=? WHERE id=?',[body.status,assigned,id]);
  await executeStmt(c,'INSERT INTO operations_case_events(case_id,actor_uid,action,note) VALUES(?,?,?,?)',[id,actor,body.status,body.note.trim()]);
  return {success:true};
 });
}
