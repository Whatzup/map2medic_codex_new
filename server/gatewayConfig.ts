import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const allowed = ['PAYMENT_GATEWAY','PAYMENT_ENABLED','PAYMENT_MODE','PAYU_MODE','PAYU_SANDBOX_PAUSED','PAYU_MERCHANT_KEY',
  'PAYU_MERCHANT_SALT','PAYU_RETURN_URL','PAYU_SUCCESS_URL','PAYU_FAILURE_URL',
  'RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'] as const;

// Local payment configuration cannot replace database targets or signing keys.
export function loadLocalGatewayEnv(root:string, env:NodeJS.ProcessEnv=process.env){
  if(env.M2M_LOCAL_DB!=='1'||env.NODE_ENV!=='development')return;
  const values:Record<string,string>={};
  for(const name of ['.env.gateway','.env.local']){
    const file=path.join(root,name);
    if(fs.existsSync(file))Object.assign(values,dotenv.parse(fs.readFileSync(file)));
  }
  for(const key of allowed)if(env[key]===undefined&&values[key])env[key]=values[key];
  if((env.PAYMENT_MODE&&!['test','sandbox',...(env.PAYMENT_GATEWAY==='mock'?['mock']:[])].includes(env.PAYMENT_MODE))||
    (env.PAYU_MODE&&!['test','sandbox'].includes(env.PAYU_MODE)))
    throw Error('Local payment configuration must use sandbox/test mode');
  env.PAYMENT_MODE=env.PAYMENT_GATEWAY==='mock'?'mock':'sandbox';
}
