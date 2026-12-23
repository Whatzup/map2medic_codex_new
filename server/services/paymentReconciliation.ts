import {mockMode,assertMockEnabled} from './mockGateway.ts';
import {queryAll,withConnection,executeStmt} from '../db.ts';
import {verify,webhook} from './checkout.ts';
import {gateway} from './razorpay.ts';
import {refund,refundUnlinked} from './finance.ts';
import {createHmac} from 'node:crypto';

export async function reconcilePayments(){
 if(mockMode()){assertMockEnabled();return;}
 const intents=await withConnection(c=>queryAll(c,`SELECT receipt,user_id,gateway_order FROM checkout_intents
  WHERE is_mock=0 AND payment_id IS NULL AND gateway_order IS NOT NULL AND booking_id IS NULL
  ORDER BY last_reconciled_at,created_at,receipt LIMIT 25`));
 let failures=0;
 for(const intent of intents){
  let code='NOT_CONFIGURED';
  // Rotate every attempted record so old unpaid orders cannot starve newer captures.
  await withConnection(c=>executeStmt(c,'UPDATE checkout_intents SET last_reconciled_at=NOW(3) WHERE receipt=?',[intent.receipt]));
  try{
   if(intent.gateway_order.startsWith('pu')&&process.env.PAYU_MERCHANT_KEY){
    await verify(intent.user_id,{orderId:intent.gateway_order});code='VERIFIED';
   } else if(!intent.gateway_order.startsWith('pu')&&process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')){
    const payments=await gateway('orders/'+intent.gateway_order+'/payments');
    if(!Array.isArray(payments.items))throw Error('Invalid order payment response');
    const captures=payments.items.filter((payment:any)=>payment.status==='captured');
    code='PENDING';
    if(captures.length>1)throw Error('Multiple captures require review');
    if(captures.length===1){
     if(captures[0].order_id!==intent.gateway_order)throw Error('Order payment identity mismatch');
     const bytes=Buffer.from(JSON.stringify({event:'payment.captured',payload:{payment:{entity:captures[0]}}}));
     await webhook(bytes,createHmac('sha256',process.env.RAZORPAY_WEBHOOK_SECRET!).update(bytes).digest('hex'));code='VERIFIED';
    }
   }
  }catch(error){
   const gatewayCode=(error as any)?.code;
   code=gatewayCode==='PAYU_PAUSED'?'PAUSED':gatewayCode==='PAYU_AUTH_REJECTED'?'AUTH_REJECTED':
    gatewayCode==='PAYU_REQUEST_LIMIT'?'PROVIDER_LIMIT':(error as any)?.status===409?'UNCONFIRMED':'UNAVAILABLE';
   if(!['PAUSED','UNCONFIRMED'].includes(code))failures++;
  }
  await withConnection(c=>executeStmt(c,'UPDATE checkout_intents SET reconciliation_code=? WHERE receipt=?',[code,intent.receipt]));
 }
 const actions=await withConnection(c=>queryAll(c,"SELECT * FROM finance_actions WHERE kind='REFUND' AND state='PENDING' AND gateway_ref IS NOT NULL ORDER BY updated_at LIMIT 25"));
 for(const item of actions){try{await refund({bookingId:item.booking_id,reference:item.reference_id,amountPaise:Number(item.amount_paise),reason:item.reason},null)}catch{failures++}}
 const loose=await withConnection(c=>queryAll(c,"SELECT * FROM checkout_refunds WHERE state='PENDING' AND gateway_ref IS NOT NULL ORDER BY updated_at LIMIT 25"));
 for(const item of loose){try{await refundUnlinked({receipt:item.receipt,reference:item.reference_id,amountPaise:Number(item.amount_paise),reason:item.reason},null)}catch{failures++}}
 if(failures)throw Error('Gateway reconciliation needs retry');
}
