import {mockMode,assertMockEnabled,mockRefund,reservationTable} from './mockGateway.ts';
import {randomUUID} from 'node:crypto';
import {queryOne,queryAll,executeStmt,withTransaction,type DbConnection} from '../db.ts';
import {HttpError,writeAdminAuditLog,type AdminPrincipal} from './adminAuth.ts';
import {gateway} from './razorpay.ts';

type Action = {bookingId:string;reference:string;amountPaise:number;reason:string};
function validate(a:Action) {
  if(typeof a.bookingId!=='string'||!a.bookingId||a.bookingId.length>255||
    typeof a.reference!=='string'||!/^[a-zA-Z0-9_-]{8,40}$/.test(a.reference)||
    !Number.isSafeInteger(a.amountPaise)||a.amountPaise<1||
    typeof a.reason!=='string'||!a.reason.trim()||a.reason.length>255)
    throw new HttpError(400,'Provide a booking, unique reference, paise amount and reason');
}
async function lock(c:DbConnection,a:Action,kind:string){
  const visit=await queryOne(c,`SELECT b.*,p.user_id AS payer FROM bookings b
    JOIN patients p ON p.id=b.patient_id WHERE b.id=? FOR UPDATE`,[a.bookingId]);
  if(!visit) throw new HttpError(404,'Visit unavailable');
  const prior=await queryOne(c,'SELECT * FROM finance_actions WHERE reference_id=? FOR UPDATE',[a.reference]);
  if(prior && (prior.booking_id!==a.bookingId||prior.kind!==kind||Number(prior.amount_paise)!==a.amountPaise))
    throw new HttpError(409,'Reference belongs to another action');
  return {visit,prior};
}
async function record(c:DbConnection,a:Action,admin:AdminPrincipal,kind:string,state:string){
  await executeStmt(c,`INSERT INTO finance_actions(reference_id,booking_id,actor_uid,kind,amount_paise,state,reason)
    VALUES(?,?,?,?,?,?,?)`,[a.reference,a.bookingId,admin.uid,kind,a.amountPaise,state,a.reason]);
  await writeAdminAuditLog(c,{admin,action:kind,targetType:'booking',targetId:a.bookingId,
    afterState:{reference:a.reference,amountPaise:a.amountPaise,state},reason:a.reason});
}

// Finance confirms money received by the platform. A provider reporting cash
// in hand is insufficient to fund another withdrawal.
export async function remit(a:Action & {platformReceived:boolean},admin:AdminPrincipal){
  validate(a);
  if(a.platformReceived!==true) throw new HttpError(400,'Platform receipt required');
  return withTransaction(async c=>{
    const {visit,prior}=await lock(c,a,'REMITTANCE');
    if(prior) return {state:prior.state};
    if(visit.status!=='completed'||!['pending','paid'].includes(visit.payment_status))
      throw new HttpError(409,'Only completed, non-refunded visits can be settled');
    const paid=await queryOne(c,`SELECT COALESCE(SUM(amount_inr),0) AS total FROM payment_transactions
      WHERE booking_id=? AND status='captured' AND transaction_type IN ('initial_booking','mid_visit_addon')`,[a.bookingId]);
    const funded=Math.round(Number(paid?.total)*100);
    const base=Math.round(Number(visit.total_amount)*100);
    const final=Math.round(Number(visit.final_total_amount)*100);
    if(!Number.isSafeInteger(final)||base<=0||final<base||final-funded!==a.amountPaise||
      (funded===0 ? visit.payment_method!=='cash' : funded!==base))
      throw new HttpError(409,'Remittance must match the outstanding cash or add-on balance');
    await record(c,a,admin,'REMITTANCE','PROCESSED');
    for(const [kind,amount] of [['initial_booking',base-funded],['mid_visit_addon',final-base]] as const){
      if(amount>0) await executeStmt(c,`INSERT INTO payment_transactions
        (id,booking_id,user_id,transaction_type,gateway_name,gateway_payment_id,payment_method,amount_inr,status)
        VALUES(?,?,?,?,'cash_on_visit',?,'cash',?,'captured')`,
        [randomUUID(),a.bookingId,visit.payer,kind,a.reference,amount/100]);
    }
    await executeStmt(c,"UPDATE bookings SET payment_status='paid' WHERE id=?",[a.bookingId]);
    return {state:'PROCESSED'};
  });
}

// Only a newly committed reservation may POST. Retries can only query a refund.
export async function refund(a:Action & {refundId?:string},admin:AdminPrincipal|null){
  validate(a);
  const plan=await withTransaction(async c=>{
    const {visit,prior}=await lock(c,a,'REFUND');
    const charge=await queryOne(c,`SELECT * FROM payment_transactions WHERE booking_id=?
      AND transaction_type='initial_booking' AND gateway_name IN ('razorpay','mock') AND status='captured' FOR UPDATE`,[a.bookingId]);
    if(!charge || !/^pay_\w+$/.test(charge.gateway_payment_id)) throw new HttpError(409,'Razorpay capture required');
    if(charge.gateway_name==='mock')assertMockEnabled();
    else if(mockMode())throw new HttpError(409,'Real sandbox refunds remain paused during mock testing');
    const total=Math.round(Number(charge.amount_inr)*100);
    if(!prior){
      if(!admin)throw new HttpError(403,'Operator approval required');
      if(a.refundId || !['cancelled','no_provider_available'].includes(visit.status)||
        !['paid','refund_pending'].includes(visit.payment_status))
        throw new HttpError(409,'Visit is not eligible for a new refund');
      const reserved=await queryOne(c,`SELECT COALESCE(SUM(amount_paise),0) AS amount
        FROM finance_actions WHERE booking_id=? AND kind='REFUND' AND state<>'FAILED'`,[a.bookingId]);
      if(Number(reserved?.amount)+a.amountPaise>total) throw new HttpError(409,'Refund exceeds remaining capture');
      await record(c,a,admin,'REFUND','SUBMITTING');
      await executeStmt(c,"UPDATE bookings SET payment_status='refund_pending' WHERE id=?",[a.bookingId]);
    }
    return {prior,charge,total};
  });
  if(['PROCESSED','FAILED'].includes(plan.prior?.state)) return {state:plan.prior!.state};
  const id=plan.prior?.gateway_ref || a.refundId;
  if(plan.charge.gateway_name!=='mock'&&plan.prior && (typeof id!=='string'||!/^rfnd_\w+$/.test(id))) return {state:plan.prior.state};
  let result;
  try {
    result=plan.charge.gateway_name==='mock'?mockRefund(plan.charge.gateway_payment_id,a.reference,a.amountPaise):plan.prior ? await gateway('refunds/'+id) :
      await gateway('payments/'+plan.charge.gateway_payment_id+'/refund',{amount:a.amountPaise,receipt:a.reference});
    if(!/^rfnd_\w+$/.test(result.id)||(id && id!==result.id)||result.payment_id!==plan.charge.gateway_payment_id||
      result.amount!==a.amountPaise||result.currency!=='INR'||result.receipt!==a.reference)
      throw Error('Refund identity mismatch');
  } catch {
    await withTransaction(c=>executeStmt(c,"UPDATE finance_actions SET state='UNCERTAIN' WHERE reference_id=? AND state='SUBMITTING'",[a.reference]));
    throw new HttpError(502,'Refund unconfirmed. Reconcile the original reference before retrying.');
  }
  return withTransaction(async c=>{
    const {prior}=await lock(c,a,'REFUND');
    if(!prior) throw new HttpError(409,'Missing refund reservation');
    if(['PROCESSED','FAILED'].includes(prior.state)) return {state:prior.state};
    const state=result.status==='processed'?'PROCESSED':result.status==='failed'?'FAILED':'PENDING';
    await executeStmt(c,'UPDATE finance_actions SET gateway_ref=?,state=? WHERE reference_id=?',[result.id,state,a.reference]);
    if(state==='PROCESSED'){
      await executeStmt(c,`INSERT INTO payment_transactions
        (id,booking_id,user_id,transaction_type,gateway_name,gateway_payment_id,payment_method,amount_inr,status)
        VALUES(?,?,?,'refund',?,?,?,?,'refunded')`,
        [randomUUID(),a.bookingId,plan.charge.user_id,plan.charge.gateway_name,result.id,plan.charge.payment_method,a.amountPaise/100]);
      const sum=await queryOne(c,`SELECT SUM(amount_paise) AS total FROM finance_actions
        WHERE booking_id=? AND kind='REFUND' AND state='PROCESSED'`,[a.bookingId]);
      if(Number(sum?.total)===plan.total)
        await executeStmt(c,"UPDATE bookings SET payment_status='refunded' WHERE id=?",[a.bookingId]);
    }
    return {state,refundId:result.id};
  });
}

export async function refundUnlinked(a:{receipt:string;reference:string;amountPaise:number;reason:string;refundId?:string},admin:AdminPrincipal|null){
  validate({...a,bookingId:a.receipt});
  if(!/^[a-f0-9-]{36}$/.test(a.receipt))throw new HttpError(400,'Invalid checkout receipt');
  const plan=await withTransaction(async c=>{
    const intent=await queryOne(c,'SELECT * FROM checkout_intents WHERE receipt=? FOR UPDATE',[a.receipt]);
    if(!intent||intent.booking_id||!(Number(intent.is_mock)?/^mock_\w+$/:/^order_\w+$/).test(intent.gateway_order)||!/^pay_\w+$/.test(intent.payment_id))
      throw new HttpError(409,'Unlinked Razorpay or mock capture required');
    if(Number(intent.is_mock))assertMockEnabled();
    else if(mockMode())throw new HttpError(409,'Real sandbox refunds remain paused during mock testing');
    const prior=await queryOne(c,'SELECT * FROM checkout_refunds WHERE reference_id=? FOR UPDATE',[a.reference]);
    if(prior&&(prior.receipt!==a.receipt||Number(prior.amount_paise)!==a.amountPaise))throw new HttpError(409,'Reference already used');
    if(!prior){
      if(!admin)throw new HttpError(403,'Operator approval required');
      if(intent.package_id){
        const pack=await queryOne(c,'SELECT status,total_paise FROM care_packages WHERE id=? FOR UPDATE',[intent.package_id]);
        const slots=await queryAll(c,'SELECT booking_id,status,allocated_paise FROM package_redemptions WHERE package_id=? FOR UPDATE',[intent.package_id]);
        for(const slot of slots){
          if(slot.status==='RESERVED')throw new HttpError(409,'Package redemption is in progress');
          if(slot.status==='BOOKED'){
            const visit=await queryOne(c,'SELECT status FROM bookings WHERE id=?',[slot.booking_id]);
            if(visit?.status!=='completed')throw new HttpError(409,'Complete or cancel active package visits before requesting unused-credit refund');
          }
        }
        const used=slots.filter(s=>s.status==='BOOKED').reduce((sum,s)=>sum+Number(s.allocated_paise),0);
        if(!pack||pack.status!=='ACTIVE'||a.amountPaise!==Number(pack.total_paise)-used)
          throw new HttpError(409,'Refund must close all unused package credits');
        await executeStmt(c,"UPDATE care_packages SET status='REFUND_PENDING' WHERE id=?",[intent.package_id]);
      }
      if(a.refundId)throw new HttpError(409,'A new request cannot specify an existing gateway refund');
      const reserved=await queryOne(c,"SELECT COALESCE(SUM(amount_paise),0) amount FROM checkout_refunds WHERE receipt=? AND state<>'FAILED'",[a.receipt]);
      if(Number(reserved?.amount)+a.amountPaise>Number(intent.amount_paise))throw new HttpError(409,'Refund exceeds capture');
      await executeStmt(c,"INSERT INTO checkout_refunds(reference_id,receipt,amount_paise,state,actor_uid,reason) VALUES(?,?,?,'SUBMITTING',?,?)",
        [a.reference,a.receipt,a.amountPaise,admin.uid,a.reason]);
      await writeAdminAuditLog(c,{admin,action:'CHECKOUT_REFUND',targetType:'checkout',targetId:a.receipt,
        afterState:{reference:a.reference,amountPaise:a.amountPaise},reason:a.reason});
    }
    return {intent,prior};
  });
  if(['PROCESSED','FAILED'].includes(plan.prior?.state))return {state:plan.prior!.state};
  const id=plan.prior?.gateway_ref||a.refundId;
  if(!Number(plan.intent.is_mock)&&plan.prior&&(typeof id!=='string'||!/^rfnd_\w+$/.test(id)))return {state:plan.prior.state};
  let result;
  try{
    result=Number(plan.intent.is_mock)?mockRefund(plan.intent.payment_id,a.reference,a.amountPaise):plan.prior?await gateway('refunds/'+id):await gateway('payments/'+plan.intent.payment_id+'/refund',{amount:a.amountPaise,receipt:a.reference});
    if(!/^rfnd_\w+$/.test(result.id)||(id&&result.id!==id)||result.payment_id!==plan.intent.payment_id||
      result.amount!==a.amountPaise||result.currency!=='INR'||result.receipt!==a.reference)throw Error('Refund mismatch');
  }catch{
    await withTransaction(c=>executeStmt(c,"UPDATE checkout_refunds SET state='UNCERTAIN' WHERE reference_id=? AND state='SUBMITTING'",[a.reference]));
    throw new HttpError(502,'Refund unconfirmed. Preserve the reference and reconcile before retrying.');
  }
  return withTransaction(async c=>{
    const intent=await queryOne(c,'SELECT * FROM checkout_intents WHERE receipt=? FOR UPDATE',[a.receipt]);
    const prior=await queryOne(c,'SELECT * FROM checkout_refunds WHERE reference_id=? FOR UPDATE',[a.reference]);
    if(['PROCESSED','FAILED'].includes(prior!.state))return {state:prior!.state};
    const state=result.status==='processed'?'PROCESSED':result.status==='failed'?'FAILED':'PENDING';
    await executeStmt(c,'UPDATE checkout_refunds SET state=?,gateway_ref=? WHERE reference_id=?',[state,result.id,a.reference]);
    if(intent!.package_id){
      await executeStmt(c,'UPDATE care_packages SET status=? WHERE id=?',[state==='PROCESSED'?'CLOSED':state==='FAILED'?'ACTIVE':'REFUND_PENDING',intent!.package_id]);
    }
    if(state==='PROCESSED'){
      await executeStmt(c,'UPDATE checkout_intents SET refunded_paise=refunded_paise+? WHERE receipt=?',[a.amountPaise,a.receipt]);
      if(Number(intent!.refunded_paise)+a.amountPaise===Number(intent!.amount_paise))
        await executeStmt(c,`DELETE FROM ${reservationTable(Number(intent!.is_mock)===1)} WHERE receipt=?`,[a.receipt]);
    }
    return {state,refundId:result.id};
  });
}
