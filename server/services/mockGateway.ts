import {createHash,randomUUID} from 'node:crypto';
import {MYSQL_CONFIG} from '../config.ts';
import {queryOne,executeStmt,withTransaction} from '../db.ts';
import {CheckoutError} from './invoice.ts';

export function validateMockEnvironment(env:NodeJS.ProcessEnv,target:{host:string;port:number;database:string;user:string}){
  if(env.ALLOW_REMOTE_MOCK_PAYMENTS==='1'&&env.PAYMENT_GATEWAY==='mock'){
    if(env.PAYMENT_MODE!=='mock')
      throw new CheckoutError(503,'Set PAYMENT_MODE=mock alongside PAYMENT_GATEWAY=mock and ALLOW_REMOTE_MOCK_PAYMENTS=1.');
    return;
  }
  const local=env.NODE_ENV==='development'&&env.M2M_LOCAL_DB==='1'&&target.port===3307&&
    target.database==='map2medic_dev'&&target.user==='map2medic_dev';
  const test=env.NODE_ENV==='test'&&env.MIGRATION_ENV==='test'&&target.user===target.database&&
    ((target.port===3306&&target.database==='m2m_ci')||(target.port===3307&&/^m2mtest[a-f0-9]{16}$/.test(target.database)));
  if(env.PAYMENT_GATEWAY!=='mock'||env.PAYMENT_MODE!=='mock'||env.MAP2MEDIC_PROD==='1'||
    target.host!=='127.0.0.1'||(!local&&!test))
    throw new CheckoutError(503,'Mock payments require the isolated local development or disposable test database.');
}
export function assertMockEnabled(){validateMockEnvironment(process.env,MYSQL_CONFIG);}
export function mockMode(){return process.env.PAYMENT_GATEWAY==='mock';}
export function reservationTable(isMock=mockMode()){
  if(isMock){assertMockEnabled();return 'mock_checkout_reservations';}
  return 'checkout_reservations';
}
export function assertPaymentScope(isMock:unknown){
  if(Boolean(Number(isMock))!==mockMode())throw new CheckoutError(409,'This checkout belongs to the other testing gateway. Its original payment record is preserved.');
  if(Number(isMock))assertMockEnabled();
}
export async function confirmMock(uid:string,body:Record<string,any>){
  assertMockEnabled();
  return withTransaction(async c=>{
    const row=await queryOne(c,'SELECT * FROM checkout_intents WHERE gateway_order=? AND user_id=? FOR UPDATE',[String(body.orderId),uid]);
    if(!row||!Number(row.is_mock)||!String(row.gateway_order).startsWith('mock_'))throw new CheckoutError(404,'Mock checkout unavailable');
    if(row.payment_id)return {success:true,mock:true,orderId:row.gateway_order,paymentId:row.payment_id};
    if(row.mock_outcome==='CANCEL')throw new CheckoutError(409,'This mock checkout was cancelled. Start a new mock checkout.');
    if(!['success','decline','cancel'].includes(body.mockOutcome))throw new CheckoutError(400,'Choose a mock payment outcome');
    if(body.mockOutcome!=='success'){
      await executeStmt(c,'UPDATE checkout_intents SET mock_outcome=? WHERE receipt=?',[body.mockOutcome.toUpperCase(),row.receipt]);
      if(body.mockOutcome==='cancel')await executeStmt(c,'DELETE FROM mock_checkout_reservations WHERE receipt=?',[row.receipt]);
      return {success:false,mock:true,outcome:body.mockOutcome,orderId:row.gateway_order};
    }
    const id='pay_mock_'+randomUUID().replaceAll('-','');
    await executeStmt(c,"UPDATE checkout_intents SET payment_id=?,mock_outcome='CAPTURED' WHERE receipt=?",[id,row.receipt]);
    await executeStmt(c,"UPDATE mock_checkout_reservations SET state='CAPTURED' WHERE receipt=?",[row.receipt]);
    return {success:true,mock:true,orderId:row.gateway_order,paymentId:id};
  });
}
export function mockRefund(paymentId:string,reference:string,amount:number){
  assertMockEnabled();
  if(!paymentId.startsWith('pay_mock_'))throw new CheckoutError(409,'Only mock payments can receive a mock refund');
  return {id:'rfnd_mock_'+createHash('sha256').update(reference).digest('hex').slice(0,24),
    payment_id:paymentId,receipt:reference,amount,currency:'INR',status:'processed'};
}
