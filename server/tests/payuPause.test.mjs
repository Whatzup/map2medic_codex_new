import test from 'node:test';
import assert from 'node:assert/strict';
import {createPayuInquiry,sandbox} from '../services/payu.ts';

const env={PAYMENT_MODE:'sandbox',PAYU_MERCHANT_KEY:'fixture',PAYU_MERCHANT_SALT:'fixture-secret'};
test('manual PayU pause blocks inquiries and hosted checkout without external traffic',async()=>{
 let requests=0;const client=createPayuInquiry(async()=>{requests++;throw Error('Unexpected request')});
 const paused={...env,PAYU_SANDBOX_PAUSED:'1'};
 await assert.rejects(client.inquire('pu_fixture',paused),{code:'PAYU_PAUSED'});
 assert.throws(()=>sandbox(paused),{code:'PAYU_PAUSED'});assert.equal(requests,0);
});
test('concurrent invalid credentials trigger one inquiry and hold subsequent requests',async()=>{
 let requests=0;
 const client=createPayuInquiry(async()=>{requests++;return Response.json({status:0,msg:'Invalid Hash. private-server-detail'});});
 const results=await Promise.allSettled(['pu_first','pu_second','pu_third'].map(id=>client.inquire(id,env)));
 assert.equal(requests,1);
 for(const result of results){assert.equal(result.status,'rejected');assert.equal(result.reason.code,'PAYU_AUTH_REJECTED');assert.ok(!result.reason.message.includes('private-server-detail'));}
 assert.throws(()=>client.assertAvailable(env),{code:'PAYU_AUTH_REJECTED'});
});
test('PayU HTML limit messages and HTTP 429 hold further requests',async()=>{
 for(const response of [()=>new Response('<html>Invalid requests limit reached. Kindly reach out to care@payu.in</html>'),()=>new Response('Limit exceeded',{status:429})]){
  let requests=0;const client=createPayuInquiry(async()=>{requests++;return response()});
  await assert.rejects(client.inquire('pu_first',env),{code:'PAYU_REQUEST_LIMIT'});
  await assert.rejects(client.inquire('pu_second',env),{code:'PAYU_REQUEST_LIMIT'});
  assert.equal(requests,1);
 }
});
test('an ordinary not-found inquiry does not disable later payment checks',async()=>{
 let requests=0;const client=createPayuInquiry(async()=>{requests++;return Response.json({status:0,msg:'0 out of 1 Transactions Fetched Successfully'})});
 await client.inquire('pu_first',env);await client.inquire('pu_second',env);
 assert.equal(requests,2);
});
