import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {bundle} from './fixture.mjs';
const js=await bundle();
async function until(fn){
  for(let i=0;i<100;i++){const result=fn(); if(result)return result;await wait(20);}
  throw Error('Expected UI state was not reached');
}
async function check(path,respond,exercise){
  const {window}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test'+path,runScripts:'outside-only'});
  window.fetch=async (url,init)=>{const result=await respond(new URL(url,window.location.href).pathname,init);return result instanceof Response?result:Response.json(result);};
  window.confirm=()=>true;
  if(path==='/broken')window.console.error=()=>{};
  window.eval(js);
  const button=label=>Array.from(window.document.querySelectorAll('button')).find(b=>b.textContent===label);
  try {await exercise(window,button);} finally {window.close();}
}
const pending={method:'upi',amount:13000,receipt:'original',orderId:'order_test',resumable:true};
const calls=[];
await check('/',url=>{calls.push(url);return url.endsWith('/drafts')?{drafts:[]}:{pending}},async(w,button)=>{
  (await until(()=>button('Confirm paid booking'))).click();
  assert.equal((await until(()=>w.confirmed)).receipt,'original');
  assert.deepEqual(calls,['/api/checkout/drafts','/api/checkout/pending']);
});
await check('/',url=>url.endsWith('/drafts')?{drafts:[]}:({pending:{...pending,resumable:false}}),async(w,button)=>{
  await until(()=>w.document.body.textContent.includes('could not match'));
  assert.ok(!button('Confirm paid booking'));
});
let status='OPEN';
await check('/alerts',url=>{
  if(url.endsWith('/acknowledge'))status='ACKNOWLEDGED';
  if(url.endsWith('/resolve'))status='RESOLVED';
  return {items:status==='RESOLVED'?[]:[{id:1,status,canResolve:true,escalation_type:'LONE_WORKER_SOS',severity:'CRITICAL'}]};
},async(w,button)=>{
  (await until(()=>button('Acknowledge'))).click();
  await until(()=>w.document.querySelector('textarea'));
  const textarea=w.document.querySelector('textarea');
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(textarea,'Synthetic response completed');
  textarea.dispatchEvent(new w.Event('input',{bubbles:true}));
  (await until(()=>button('Mark resolved')&&!button('Mark resolved').disabled&&button('Mark resolved'))).click();
  await until(()=>status==='RESOLVED'&&!w.document.body.textContent.includes('Safety alerts'));
});


const original={receipt:'original',orderId:'order_test',amount:13000,state:'CAPTURED',patientName:'Original recipient',
  address:'Original address',timeSlot:'Immediate',assignmentMode:'AUTO',medicalNotes:'Original instructions',
  items:[{title:'Original service',quantity:1}],method:'upi',canResume:true};
await check('/saved',url=>url.endsWith('/drafts')?{drafts:[original]}:{},async(w,button)=>{
  (await until(()=>button('Confirm original paid visit')));
  assert.ok(w.document.body.textContent.includes('Original address'));
  assert.ok(w.document.body.textContent.includes('Original instructions'));
  button('Confirm original paid visit').click();
  assert.deepEqual(JSON.parse(JSON.stringify(await until(()=>w.confirmed))),
    {method:'upi',receipt:'original',orderId:'order_test',resumeSaved:true});
});
const action={reference_id:'refund-preserved',booking_id:'visit',kind:'REFUND',amount_paise:3000,
  state:'PENDING',gateway_ref:'rfnd_fixture',reason:'Original reason'};
const submissions=[];
await check('/finance',(url,init)=>{
  if(url.endsWith('/actions'))return {items:[action],nextCursor:null};
  if(url.endsWith('/refunds')){submissions.push(JSON.parse(init.body));return {state:'PROCESSED',refundId:'rfnd_fixture'};}
  return {items:[],nextCursor:null};
},async(w,button)=>{
  (await until(()=>button('Check original action'))).click();
  (await until(()=>button('Check original request')&&!button('Check original request').disabled))&&button('Check original request').click();
  await until(()=>w.document.body.textContent.includes('PROCESSED'));
  assert.equal(submissions.length,1);
  assert.equal(submissions[0].reference,'refund-preserved');
  assert.equal(submissions[0].amountPaise,3000);
  assert.equal(submissions[0].refundId,'rfnd_fixture');
});
await check('/broken',()=>({}),async(w)=>{
  await until(()=>w.document.body.textContent.includes('This screen could not be displayed'));
  assert.ok(w.document.body.textContent.includes('Check your orders before repeating a payment'));
});
let retryPosted=false;
await check('/saved',(url)=>{
  if(url.endsWith('/drafts'))return {drafts:[{...original,canResume:false,state:'READY',bookingDraft:{prescriptionIds:[]}}]};
  retryPosted=true;throw Error('Fixture checkout retry failed');
},async(w,button)=>{
  (await until(()=>button('Continue original checkout'))).click();
  await until(()=>w.document.body.textContent.includes('Unable to reopen checkout'));
  assert.ok(retryPosted);
});
const checkoutRefund={reference_id:'loose-original',receipt:'package-receipt',amount_paise:19334,state:'PENDING',gateway_ref:'rfnd_loose',reason:'Unused credits'};
const checkoutSubmissions=[];
await check('/finance',(url,init)=>{
 if(url.endsWith('/checkout-refunds'))return {items:[checkoutRefund],nextCursor:null};
 if(url.endsWith('/refunds')){checkoutSubmissions.push(JSON.parse(init.body));return {state:'PROCESSED',refundId:'rfnd_loose'};}
 return {items:[],nextCursor:null};
},async(w,button)=>{
 (await until(()=>button('Check original checkout refund'))).click();
 (await until(()=>button('Check original request')&&!button('Check original request').disabled&&button('Check original request'))).click();
 await until(()=>w.document.body.textContent.includes('PROCESSED'));
 assert.equal(checkoutSubmissions[0].receipt,'package-receipt');
 assert.equal(checkoutSubmissions[0].reference,'loose-original');
 assert.equal(checkoutSubmissions[0].amountPaise,19334);
 assert.equal(checkoutSubmissions[0].refundId,'rfnd_loose');
});
let purchased=0;
await check('/saved',(url,init)=>{
 if(url.endsWith('/drafts'))return {drafts:[{...original,purpose:'PACKAGE'}]};
 assert.equal(url,'/api/packages/purchase');assert.equal(JSON.parse(init.body).receipt,'original');purchased++;return {id:'package'};
},async(w,button)=>{
 (await until(()=>button('Confirm original paid package'))).click();
 await until(()=>w.document.body.textContent.includes('Care package confirmed'));
 assert.equal(purchased,1);assert.equal(w.confirmed,undefined);
});
await check('/domains',()=>({}),async(w)=>{
 await until(()=>w.document.body.textContent.includes('Cart count 0'));
 assert.equal(w.authRenders,1);
 w.changeCart();
 await until(()=>w.document.body.textContent.includes('Cart count 1'));
 assert.equal(w.authRenders,1);
});
let recoveryHealthy=false;
await check('/',url=>{
 if(!recoveryHealthy)return Response.json({error:'API endpoint not found'},{status:404});
 return url.endsWith('/drafts')?{drafts:[]}:{pending:null};
},async(w,button)=>{
 await until(()=>w.document.body.textContent.includes('Restart the local backend'));
 assert.ok(!Array.from(w.document.querySelectorAll('button')).some(b=>b.textContent.includes('Pay ₹')));
 recoveryHealthy=true;
 button('Check again').click();
 await until(()=>w.document.body.textContent.includes('Select Payment Method'));
});
await check('/',()=>Response.json({error:'Unauthorized'},{status:401}),async(w)=>{
 await until(()=>w.document.body.textContent.includes('Your sign-in has expired'));
 assert.ok(!w.document.body.textContent.includes('Select Payment Method'));
});
await check('/',()=>Response.json({code:'DATABASE_UNAVAILABLE',error:'Database unavailable'},{status:503}),async(w)=>{
 await until(()=>w.document.body.textContent.includes('The booking database is unavailable'));
 assert.ok(!w.document.body.textContent.includes('Select Payment Method'));
});
const mockRequests=[];
await check('/',(url,init)=>{
 mockRequests.push(url);
 if(url.endsWith('/drafts'))return {gateway:'mock',drafts:[]};
 if(url.endsWith('/pending'))return {pending:null};
 if(url.endsWith('/create-order'))return {mock:true,key:'',receipt:'mock-receipt',orderId:'mock_fixture',amount:13000};
 if(url.endsWith('/verify')){
  const body=JSON.parse(init.body);return body.mockOutcome==='success'?{success:true,paymentId:'pay_mock_fixture',mock:true}:{success:false,mock:true,outcome:body.mockOutcome};
 }
 throw Error('Unexpected mock request '+url);
},async(w,button)=>{
 await until(()=>button('Pay ₹130'));assert.ok(w.document.body.textContent.includes('No money is transferred'));
 button('Pay ₹130').click();
 (await until(()=>button('Simulate declined payment'))).click();
 await until(()=>w.document.body.textContent.includes('Mock payment declined'));assert.equal(w.confirmed,undefined);
 button('Simulate cancelled payment').click();
 await until(()=>w.document.body.textContent.includes('Mock payment cancelled'));assert.equal(w.confirmed,undefined);
 (await until(()=>button('Pay ₹130'))).click();
 (await until(()=>button('Simulate successful payment'))).click();
 const result=await until(()=>w.confirmed);assert.equal(result.mock,true);assert.equal(result.gateway,'Mock gateway');
 assert.equal(result.orderId,'mock_fixture');assert.ok(!w.document.querySelector('script[src*="razorpay"]'));
 assert.ok(mockRequests.every(url=>url.startsWith('/api/')));
});
await check('/',url=>url.endsWith('/drafts')?{gateway:'mock',drafts:[{...original,orderId:'mock_recovery'}]}:{},async(w,button)=>{
 (await until(()=>button('Confirm original paid visit'))).click();
 assert.equal((await until(()=>w.confirmed)).orderId,'mock_recovery');
 assert.ok(w.document.body.textContent.includes('Mock gateway'));
});
console.log('Fifteen DOM workflows passed');
