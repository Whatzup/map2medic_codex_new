import path from 'node:path';
import {createHash} from 'node:crypto';
import {UPLOADS_ROOT} from '../config.ts';
import {withConnection,queryOne,queryAll,type DbConnection} from '../db.ts';
import type {AuthUser} from '../middleware/rbac.ts';
import {HttpError,writeAdminAuditLog} from './adminAuth.ts';
import {extractDoctorAndNotes,extractFileUrlAndName} from './catalogService.ts';
import {readDocument} from './documentStorage.ts';
import {matchesFile} from './privateFiles.ts';

async function authorize(c:DbConnection,id:string,user:AuthUser){
 const visit=await queryOne(c,'SELECT patient_id,family_member_id,provider_id,status FROM bookings WHERE id=?',[id]);
 if(!visit)throw new HttpError(404,'Visit not found');
 let allowed=false;
 if(user.role==='provider'){
  allowed=Boolean(user.providerId&&visit.provider_id===user.providerId&&await queryOne(c,'SELECT id FROM providers WHERE id=? AND user_id=?',[user.providerId,user.uid]));
  allowed=allowed&&['accepted','assigned','confirmed','enroute','en_route','on_the_way','arrived','arriving','in_progress','service_started','awaiting_completion_confirmation','completed'].includes(visit.status);
 }else if(user.role==='patient')allowed=Boolean(await queryOne(c,'SELECT id FROM patients WHERE id=? AND user_id=?',[visit.patient_id,user.uid]));
 else if(user.role==='admin')allowed=user.adminRole==='super_admin'||Boolean(await queryOne(c,"SELECT role_name FROM admin_permissions WHERE role_name=? AND resource='bookings' AND action='read'",[user.adminRole]));
 if(!allowed)throw new HttpError(403,'Only the assigned provider, owning patient or authorized administrator may view this visit prescription');
 return visit;
}
function fileMetadata(row:Record<string,any>){
 const [,notes]=extractDoctorAndNotes(row.instructions,null),[legacyUrl,legacyName]=extractFileUrlAndName(notes);
 return {id:String(row.id),fileName:row.file_name||legacyName||row.medication_name||'Prescription',rawUrl:row.file_url||legacyUrl||null};
}
export async function visitPrescriptions(id:string,user:AuthUser){return withConnection(async c=>{
 const visit=await authorize(c,id,user);
 const rows=await queryAll(c,'SELECT id,file_url,file_name,medication_name,instructions FROM prescriptions WHERE booking_id=? AND patient_id=? ORDER BY issued_at DESC,id',[id,visit.family_member_id||visit.patient_id]);
 return {items:rows.map(fileMetadata).filter(row=>row.rawUrl).map(({rawUrl,...row})=>({...row,fileUrl:'/api/bookings/'+encodeURIComponent(id)+'/prescriptions/'+encodeURIComponent(row.id)+'/file'}))};
});}
export async function visitPrescriptionFile(id:string,rx:string,user:AuthUser){
 const row=await withConnection(async c=>{
  const visit=await authorize(c,id,user);
  const value=await queryOne(c,'SELECT id,file_url,file_name,medication_name,instructions FROM prescriptions WHERE id=? AND booking_id=? AND patient_id=?',[rx,id,visit.family_member_id||visit.patient_id]);
  if(!value)throw new HttpError(404,'Prescription is not attached to this visit');return fileMetadata(value);
 });
 let filename='';
 try{const url=new URL(String(row.rawUrl),'https://local.invalid');filename=decodeURIComponent(url.pathname.slice('/uploads/prescriptions/'.length));
  if(!url.pathname.startsWith('/uploads/prescriptions/')||!/^\w[\w.-]*\.(pdf|png|webp|jpe?g)$/i.test(filename))throw Error();
 }catch{throw new HttpError(422,'Prescription file location is invalid');}
 const extension=path.extname(filename).toLowerCase();
 let bytes:Buffer;
 try{bytes=await readDocument(path.join(UPLOADS_ROOT,'prescriptions',filename));}
 catch(error){if((error as any)?.code==='ENOENT')throw new HttpError(404,'The uploaded prescription file is missing');throw error;}
 if(!matchesFile(bytes,extension))throw new HttpError(422,'Prescription file format does not match its content');
 await withConnection(c=>writeAdminAuditLog(c,{admin:null,actorUserId:user.uid,actorRole:user.role,action:'VISIT_PRESCRIPTION_READ',targetType:'booking',targetId:createHash('sha256').update(id+'/'+rx).digest('hex')}));
 return {bytes,type:extension==='.pdf'?'application/pdf':extension==='.png'?'image/png':extension==='.webp'?'image/webp':'image/jpeg'};
}
