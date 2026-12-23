import {queryOne,executeStmt,type DbConnection} from '../db.ts';
import {CheckoutError,type invoice} from './invoice.ts';
import {randomUUID} from 'node:crypto';
export async function packageBill(c:DbConnection,uid:string,redemptionId:string,bill:ReturnType<typeof invoice>){
 const identity=await queryOne(c,'SELECT package_id FROM package_redemptions WHERE id=?',[redemptionId]);
 if(identity)await queryOne(c,'SELECT id FROM care_packages WHERE id=? FOR UPDATE',[identity.package_id]);
 const row=await queryOne(c,`SELECT r.*,p.owner_uid,p.service_id,p.status AS package_status FROM package_redemptions r
  JOIN care_packages p ON p.id=r.package_id WHERE r.id=? FOR UPDATE`,[redemptionId]);
 if(!row||row.owner_uid!==uid||row.package_status!=='ACTIVE'||row.status!=='RESERVED'||row.booking_id||bill.lines.length!==1||
  bill.lines[0].serviceId!==row.service_id||bill.lines[0].quantity!==1)throw new CheckoutError(409,'Package visit credit unavailable');
 const total=Number(row.allocated_paise)/100,fee=Number(row.fee_paise)/100,subtotal=total-fee;
 return {bill:{...bill,total,paise:Number(row.allocated_paise),subtotal,lines:[{...bill.lines[0],price:subtotal,unitPrice:subtotal}]},fee,redemptionId};
}
export async function fundPackage(c:DbConnection,uid:string,booking:string,redemptionId:string,amount:number){
 const row=await queryOne(c,'SELECT * FROM package_redemptions WHERE id=? FOR UPDATE',[redemptionId]);
 if(!row||row.status!=='RESERVED'||row.booking_id)throw new CheckoutError(409,'Package credit already spent');
 await executeStmt(c,"UPDATE package_redemptions SET status='BOOKED',booking_id=? WHERE id=?",[booking,redemptionId]);
 await executeStmt(c,`INSERT INTO payment_transactions(id,booking_id,user_id,gateway_name,gateway_payment_id,payment_method,amount_inr,status)
  VALUES(?,?,?,'package_credit',?,'wallet',?,'captured')`,[randomUUID(),booking,uid,redemptionId,amount]);
 await executeStmt(c,"UPDATE bookings SET payment_status='paid' WHERE id=?",[booking]);
}
export async function returnPackageCredit(c:DbConnection,booking:string){
 const row=await queryOne(c,"SELECT * FROM package_redemptions WHERE booking_id=? AND status='BOOKED' FOR UPDATE",[booking]);
 if(!row)return;
 await executeStmt(c,"UPDATE package_redemptions SET active_slot=NULL,status='RETURNED' WHERE id=?",[row.id]);
 await executeStmt(c,"UPDATE payment_transactions SET status='refunded' WHERE booking_id=? AND gateway_name='package_credit'",[booking]);
 await executeStmt(c,"UPDATE bookings SET payment_status='package_returned' WHERE id=?",[booking]);
}
