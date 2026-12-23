// Read-only PayU sandbox inquiry. No checkout, capture or refund is created.
import {randomBytes} from 'node:crypto';
import {loadLocalGatewayEnv} from '../server/gatewayConfig.ts';
import {sandbox,sandboxCredentials,inquirePayment} from '../server/services/payu.ts';

const env={...process.env,NODE_ENV:'development',M2M_LOCAL_DB:'1'};
const report={gateway:'payu',mode:'sandbox',createsPayment:false,gatewayRequestAttempted:false};
try{
  loadLocalGatewayEnv(process.cwd(),env);
  if(env.PAYMENT_GATEWAY==='mock'){report.gateway='mock';report.mode='mock';report.inquiry='LOCAL_MOCK_NO_EXTERNAL_GATEWAY';}
  else {
  if(env.PAYMENT_GATEWAY!=='payu')throw Error('PAYU_NOT_SELECTED');
  if(env.PAYMENT_ENABLED==='false')throw Error('ONLINE_CHECKOUT_DISABLED');
  sandboxCredentials(env);
  try{sandbox(env);report.returnUrls='CONFIGURED'}catch{report.returnUrls='INVALID'}
  const id='m2mcheck'+randomBytes(8).toString('hex');
  report.gatewayRequestAttempted=true;
  const result=await inquirePayment(id,env);
  const message=String(result?.msg??result?.message??'');
  if(result?.transaction_details?.[id]?.mihpayid==='Not Found')report.inquiry='EXPECTED_UNKNOWN_TRANSACTION';
  else {
    report.inquiry=/hash/i.test(message)?'INVALID_HASH':/key|merchant/i.test(message)?'MERCHANT_REJECTED':'UNEXPECTED_REPLY';
    process.exitCode=1;
  }
  if(report.returnUrls!=='CONFIGURED')process.exitCode=1;
  }
}catch(error){
  report.inquiry=error?.code==='PAYU_PAUSED'?'PAUSED':error?.code==='PAYU_AUTH_REJECTED'?'INVALID_HASH_OR_KEY':
    error?.code==='PAYU_REQUEST_LIMIT'?'REQUEST_LIMIT':'UNAVAILABLE_OR_MISCONFIGURED';
  report.error=error?.cause?.code??error?.code??'CHECK_CONFIGURATION_OR_CONNECTIVITY';
  process.exitCode=1;
}
console.log(JSON.stringify(report,null,2));
