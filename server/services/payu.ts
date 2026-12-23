import {createHash} from 'node:crypto';
import {CheckoutError} from './invoice.ts';

const digest=(parts:string[])=>createHash('sha512').update(parts.join('|')).digest('hex');
export class PayuUnavailableError extends CheckoutError {
  constructor(public code:'PAYU_PAUSED'|'PAYU_AUTH_REJECTED'|'PAYU_REQUEST_LIMIT',message:string){super(503,message);}
}
export function sandboxCredentials(env:NodeJS.ProcessEnv=process.env) {
  if(env.PAYMENT_GATEWAY==='mock'||['1','true'].includes(env.PAYU_SANDBOX_PAUSED||''))
    throw new PayuUnavailableError('PAYU_PAUSED','PayU sandbox testing is paused. Resolve the gateway restriction before resuming.');
  const key=env.PAYU_MERCHANT_KEY;
  const salt=env.PAYU_MERCHANT_SALT;
  if(env.PAYMENT_MODE!=='sandbox'||!key||!salt)
    throw new CheckoutError(503,'PayU sandbox is not configured.');
  return {key,salt};
}
function returnUrl(value:string|undefined){
  try{
    const url=new URL(value||'');
    if(url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||
      /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)||
      url.hostname.endsWith('.localhost')||url.hostname.endsWith('.local')||/your-test-domain|example\.(com|org|net)$/.test(url.hostname))throw Error();
    return url.toString();
  }catch{throw new CheckoutError(503,'Configure public HTTPS PayU return URLs. For localhost testing use the PayU simulator return page.');}
}
export function sandbox(env:NodeJS.ProcessEnv=process.env) {
  client.assertAvailable(env);
  const {key,salt}=sandboxCredentials(env);
  const success=returnUrl(env.PAYU_SUCCESS_URL||env.PAYU_RETURN_URL);
  const failure=returnUrl(env.PAYU_FAILURE_URL||env.PAYU_RETURN_URL);
  return {key,salt,success,failure};
}

// Synthetic identity only. Never send patient data or clinical information to the sandbox.
export function hostedFields(txnid:string,paise:number) {
  const {key,salt,success,failure}=sandbox();
  const amount=(paise/100).toFixed(2), productinfo='Test checkout', firstname='Test',email='sandbox@example.com';
  const hash=digest([key,txnid,amount,productinfo,firstname,email,...Array(10).fill(''),salt]);
  return {key,txnid,amount,productinfo,firstname,email,phone:'9999999999',surl:success,furl:failure,hash};
}

// Serialize inquiries so concurrent callers cannot keep retrying rejected credentials.
// A provider hold stays in place until an operator corrects configuration and restarts.
export function createPayuInquiry(send:typeof fetch=(input,options)=>fetch(input,options)){
  let hold:PayuUnavailableError|undefined;
  let queue:Promise<unknown>=Promise.resolve();
  let queued=0;
  function assertAvailable(env:NodeJS.ProcessEnv){sandboxCredentials(env);if(hold)throw hold;}
  function inquire(txnid:string,env:NodeJS.ProcessEnv){
    if(queued>=50)return Promise.reject(new CheckoutError(503,'PayU verification is busy. Check again later.'));
    queued++;
    const result=queue.then(async()=>{
      assertAvailable(env);
      const {key,salt}=sandboxCredentials(env);
      if(!/^[a-zA-Z0-9_-]{1,50}$/.test(txnid))throw new CheckoutError(400,'Invalid PayU transaction reference');
      const command='verify_payment';
      const response=await send('https://test.payu.in/merchant/postservice?form=2',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
        body:new URLSearchParams({key,command,var1:txnid,hash:digest([key,command,txnid,salt])}),
      });
      const text=await response.text();
      let data:any;try{data=JSON.parse(text)}catch{}
      const message=String(data?.msg??data?.message??data?.error??text);
      if(response.status===429||/invalid\s+requests?\s+limit\s+reached|too\s+many\s+requests/i.test(message))
        hold=new PayuUnavailableError('PAYU_REQUEST_LIMIT','PayU has restricted requests. Stop retries and ask PayU support to confirm when sandbox testing can resume.');
      else if(/invalid\s+hash|invalid\s+(merchant\s+)?key|authentication\s+failed/i.test(message))
        hold=new PayuUnavailableError('PAYU_AUTH_REJECTED','PayU rejected the test merchant credentials. Requests are paused; verify the matching Test-mode key and salt before resuming.');
      if(hold)throw hold;
      if(!response.ok||!data||typeof data!=='object')throw new CheckoutError(502,'PayU verification unavailable');
      return data;
    });
    queue=result.then(()=>{queued--},()=>{queued--});
    return result;
  }
  return {inquire,assertAvailable};
}
const client=createPayuInquiry();
export async function inquirePayment(txnid:string,env:NodeJS.ProcessEnv=process.env){
  return client.inquire(txnid,env);
}
// Browser redirects are informational. Only the authenticated server inquiry can confirm a payment.
export async function verifiedPayment(txnid:string,paise:number) {
  const data=await inquirePayment(txnid);
  const payment=data.transaction_details?.[txnid];
  const amount=String(payment?.transaction_amount ?? payment?.amt);
  if(Number(data.status)!==1 || payment?.txnid!==txnid || payment.status!=='success' ||
    payment.unmappedstatus!=='captured' || !/^\d+$/.test(String(payment.mihpayid)) ||
    (payment.currency && payment.currency!=='INR') || !/^\d+(\.\d{1,2})?$/.test(amount) ||
    Math.round(Number(amount)*100)!==paise)
    throw new CheckoutError(409,'PayU payment not confirmed. Check again before retrying.');
  return {id:'pay_payu_'+payment.mihpayid,order_id:txnid,amount:paise,currency:'INR',captured:true,status:'captured'};
}
