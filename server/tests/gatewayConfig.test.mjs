import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadLocalGatewayEnv} from '../gatewayConfig.ts';
import {sandbox,inquirePayment} from '../services/payu.ts';

test('local gateway files allow payment keys only, preserve process precedence and reject live mode',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'m2m-gateway-'));
 try{
  fs.writeFileSync(path.join(root,'.env.gateway'),'PAYMENT_GATEWAY=payu\nPAYU_MODE=test\nPAYU_MERCHANT_KEY=file-key\nMYSQL_HOST=untrusted\nJWT_SECRET=untrusted\n');
  fs.writeFileSync(path.join(root,'.env.local'),'PAYU_MERCHANT_KEY=local-key\nPAYU_MERCHANT_SALT=local-salt\n');
  const env={M2M_LOCAL_DB:'1',NODE_ENV:'development',PAYU_MERCHANT_KEY:'process-key',MYSQL_HOST:'127.0.0.1'};
  loadLocalGatewayEnv(root,env);
  assert.equal(env.PAYMENT_GATEWAY,'payu');assert.equal(env.PAYMENT_MODE,'sandbox');
  assert.equal(env.PAYU_MERCHANT_KEY,'process-key');assert.equal(env.PAYU_MERCHANT_SALT,'local-salt');
  assert.equal(env.MYSQL_HOST,'127.0.0.1');assert.equal(env.JWT_SECRET,undefined);
  const production={M2M_LOCAL_DB:'1',NODE_ENV:'production'};
  loadLocalGatewayEnv(root,production);assert.equal(production.PAYU_MERCHANT_KEY,undefined);
  assert.throws(()=>loadLocalGatewayEnv(root,{M2M_LOCAL_DB:'1',NODE_ENV:'development',PAYMENT_MODE:'live'}));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('PayU accepts distinct HTTPS return pages and rejects localhost and placeholders',()=>{
 const env={PAYMENT_MODE:'sandbox',PAYU_MERCHANT_KEY:'fixture',PAYU_MERCHANT_SALT:'fixture',
  PAYU_SUCCESS_URL:'https://staging.fixture.test/success',PAYU_FAILURE_URL:'https://staging.fixture.test/failure'};
 assert.equal(sandbox(env).failure,env.PAYU_FAILURE_URL);
 for(const url of ['http://localhost:3000/return','https://your-test-domain/return','https://example.com/return'])
  assert.throws(()=>sandbox({...env,PAYU_SUCCESS_URL:url}));
});

test('PayU inquiries sign the exact reference, target only sandbox and do not need browser return configuration',async()=>{
 const previous=globalThis.fetch;
 try{
  globalThis.fetch=async(url,options)=>{
   assert.equal(url,'https://test.payu.in/merchant/postservice?form=2');assert.equal(options.redirect,'error');
   assert.equal(options.body.get('hash'),createHash('sha512').update('fixture|verify_payment|m2mcheck|secret').digest('hex'));
   return Response.json({status:0,transaction_details:{m2mcheck:{mihpayid:'Not Found'}}});
  };
  const data=await inquirePayment('m2mcheck',{PAYMENT_MODE:'sandbox',PAYU_MERCHANT_KEY:'fixture',PAYU_MERCHANT_SALT:'secret'});
  assert.equal(data.transaction_details.m2mcheck.mihpayid,'Not Found');
  await assert.rejects(inquirePayment('m2mcheck',{PAYMENT_MODE:'live',PAYU_MERCHANT_KEY:'fixture',PAYU_MERCHANT_SALT:'secret'}));
 }finally{globalThis.fetch=previous;}
});
