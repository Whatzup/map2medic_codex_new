import {mockMode,assertPaymentScope,reservationTable} from './mockGateway.ts';
import {randomUUID} from 'node:crypto';
import {withTransaction,withConnection,queryAll,queryOne,executeStmt} from '../db.ts';
import {HttpError} from './adminAuth.ts';
import {createBooking} from './bookingService.ts';
import {parseSnapshot} from './checkoutDraft.ts';
import {requestKey} from './contracts.ts';
import {notify} from './notificationService.ts';
export async function purchasePackage(uid:string,receipt:string){
 if(!/^[a-f0-9-]{36}$/.test(receipt))throw new HttpError(400,'Invalid receipt');
 return withTransaction(async c=>{
  await queryOne(c,'SELECT uid FROM users WHERE uid=? FOR UPDATE',[uid]);
  const intent=await queryOne(c,'SELECT * FROM checkout_intents WHERE receipt=? AND user_id=? FOR UPDATE',[receipt,uid]);
  if(intent)assertPaymentScope(intent.is_mock);
  if(intent?.package_id)return {id:intent.package_id};
  const row=await queryOne(c,`SELECT snapshot FROM ${reservationTable()} WHERE receipt=? FOR UPDATE`,[receipt]);
  const snapshot=parseSnapshot(row?.snapshot),line=snapshot.lines?.[0];
  if(!intent?.payment_id||intent.booking_id||intent.refunded_paise||snapshot.purpose!=='PACKAGE'||snapshot.lines.length!==1||line.pack!=='pack3'||line.quantity!==3)
   throw new HttpError(409,'A verified package capture is required');
  if(await queryOne(c,"SELECT reference_id FROM checkout_refunds WHERE receipt=? AND state<>'FAILED' LIMIT 1",[receipt]))throw new HttpError(409,'Package payment is in refund processing');
  const id=randomUUID();
  await executeStmt(c,'INSERT INTO care_packages(id,owner_uid,receipt,service_id,total_paise,snapshot) VALUES(?,?,?,?,?,?)',[id,uid,receipt,line.serviceId,intent.amount_paise,JSON.stringify(snapshot.booking)]);
  await executeStmt(c,'UPDATE checkout_intents SET package_id=? WHERE receipt=?',[id,receipt]);
  await executeStmt(c,`DELETE FROM ${reservationTable()} WHERE receipt=?`,[receipt]);
  await notify(c,uid,'Care package confirmed','Three visit credits are available in your profile.','package_purchased');
  return {id};
 });
}
export async function listPackages(uid:string){return withConnection(async c=>{
 const rows=await queryAll(c,`SELECT p.id,p.receipt,p.service_id,p.total_paise,p.status,p.created_at,p.snapshot FROM care_packages p JOIN checkout_intents i ON i.receipt=p.receipt WHERE p.owner_uid=? AND i.is_mock=? ORDER BY p.created_at DESC`,[uid,mockMode()?1:0]);
 const result=[];
 for(const row of rows){
  const redemptions=await queryAll(c,'SELECT id,slot_number,booking_id,status,allocated_paise FROM package_redemptions WHERE package_id=? ORDER BY created_at',[row.id]);
  const used=redemptions.filter(r=>r.status!=='RETURNED').length;
  const booking=parseSnapshot(row.snapshot);
  result.push({id:row.id,receipt:row.receipt,serviceId:row.service_id,totalPaise:Number(row.total_paise),status:row.status,patientName:booking.patientName,
   remaining:3-used,unusedPaise:Number(row.total_paise)-redemptions.filter(r=>r.status!=='RETURNED').reduce((sum,r)=>sum+Number(r.allocated_paise),0),redemptions});
 }
 return {items:result};
});}
export async function redeemPackage(uid:string,id:string,body:Record<string,any>){
 const key=requestKey(body.requestKey);
 const plan=await withTransaction(async c=>{
  await queryOne(c,'SELECT uid FROM users WHERE uid=? FOR UPDATE',[uid]);
  const pack=await queryOne(c,'SELECT * FROM care_packages WHERE id=? AND owner_uid=? FOR UPDATE',[id,uid]);
  if(!pack||pack.status!=='ACTIVE')throw new HttpError(404,'Package unavailable');
  const origin=await queryOne(c,'SELECT is_mock FROM checkout_intents WHERE receipt=?',[pack.receipt]);
  assertPaymentScope(origin?.is_mock);
  const prior=await queryOne(c,'SELECT * FROM package_redemptions WHERE package_id=? AND request_key=? FOR UPDATE',[id,key]);
  if(prior){if(prior.status==='RETURNED')throw new HttpError(409,'This redemption was cancelled. Start a new request');return prior;}
  const used=await queryAll(c,'SELECT active_slot FROM package_redemptions WHERE package_id=? AND active_slot IS NOT NULL FOR UPDATE',[id]);
  const slot=[1,2,3].find(n=>!used.some(r=>Number(r.active_slot)===n));if(!slot)throw new HttpError(409,'No visit credits remain');
  const saved=parseSnapshot(pack.snapshot),addressId=body.addressId||saved.addressId;
  const address=await queryOne(c,'SELECT id,full_address,latitude,longitude FROM user_addresses WHERE id=? AND user_id=?',[addressId,uid]);
  if(!address)throw new HttpError(400,'Select an owned delivery address');
  const redemptionId=randomUUID(),allocated=Math.floor(Number(pack.total_paise)/3)+(slot===3?Number(pack.total_paise)%3:0);
  const payload={...saved,addressId:address.id,patientAddress:address.full_address,patientLat:address.latitude==null?null:Number(address.latitude),patientLng:address.longitude==null?null:Number(address.longitude),
   patientId:uid,requestKey:'package-'+redemptionId,paymentMethod:'package',totalAmount:undefined,scheduledAt:body.scheduledAt||undefined,
   bookingItems:[{serviceId:pack.service_id,quantity:1}],prescriptionIds:body.prescriptionIds??saved.prescriptionIds??[],cartVersions:[]};
  await executeStmt(c,'INSERT INTO package_redemptions(id,package_id,request_key,slot_number,active_slot,allocated_paise,fee_paise,payload) VALUES(?,?,?,?,?,?,?,?)',
   [redemptionId,id,key,slot,slot,allocated,1000,JSON.stringify(payload)]);
  return {id:redemptionId,payload:JSON.stringify(payload)};
 });
 try{return await createBooking(parseSnapshot(plan.payload),{redemptionId:plan.id});}
 catch(error){
  await withConnection(c=>executeStmt(c,"UPDATE package_redemptions SET status='RETURNED',active_slot=NULL WHERE id=? AND status='RESERVED' AND booking_id IS NULL",[plan.id]));
  throw error;
 }
}
