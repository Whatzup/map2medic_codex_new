import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {bundle} from './fixture.mjs';
const js=await bundle();
async function until(fn){for(let i=0;i<150;i++){const value=fn();if(value)return value;await wait(20);}throw Error('Provider UI state not reached');}
async function check(status,respond,exercise){
 const {window:w}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test/visit?status='+status,runScripts:'outside-only'});
 w.URL.createObjectURL=()=> 'blob:fixture-rx';w.URL.revokeObjectURL=()=>{};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.fetch=async(url,init)=>{const result=await respond(new URL(url,w.location.href).pathname,init);return result instanceof Response?result:Response.json(result);};
 w.eval(js);const button=label=>Array.from(w.document.querySelectorAll('button')).find(b=>b.textContent===label);
 const input=(element,value)=>{Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(element,value);element.dispatchEvent(new w.Event('input',{bubbles:true}));};
 try{await exercise(w,button,input);}finally{w.close();}
}
const booking={id:'visit',patientId:'patient',providerId:'provider',patientName:'Test patient',serviceName:'Test service',status:'in_progress',checkinOtpVerifiedAt:'2026-12-19T10:00:00Z',bookingItems:[],vitalsRecorded:{}};
await check('accepted',path=>({items:[]}),async(w,b)=>{
 await until(()=>b('Start En Route'));assert.ok(!b('Open Chart'));
 assert.ok(w.document.body.textContent.includes('locked until Check-in OTP'));
});
const transitions=[];
await check('enroute',(path,init)=>{transitions.push(path);if(path.endsWith('/arrived'))return {...booking,status:'arrived',checkinOtpVerifiedAt:null};if(path.endsWith('/start-service'))return {success:true,booking};if(path.endsWith('/vitals'))return {success:true,booking:{...booking,vitalsRecorded:JSON.parse(init.body)}};return {items:[]};},async(w,b,input)=>{
 assert.ok(!b('Mark Arrived'));
 (await until(()=>b('Verify Check-in OTP'))).click();
 input(await until(()=>w.document.querySelector('[autocomplete="one-time-code"]')),'4827');
 w.document.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>w.document.querySelector('[data-clinical-vitals-form]'));
 assert.ok(w.document.querySelector('#visit-details-title').textContent.includes('Record Vitals'));
 assert.ok(!w.document.querySelector('[data-visit-otp-dialog]'));
 assert.ok(transitions.includes('/api/bookings/visit/start-service'));
 input(w.document.querySelector('[placeholder="120"]'),'122');
 await until(()=>w.savedVitals);assert.equal(w.savedVitals.bloodPressure,'122 mmHg');
});
await check('in_progress',()=>({items:[]}),async(w,b)=>{
 await until(()=>b('Verify Check-in OTP'));assert.ok(!b('Open Chart'));
 w.openVisit();await until(()=>w.document.querySelector('[aria-label="Visit before check-in"]'));
 assert.ok(!w.document.querySelector('[data-clinical-vitals-form]'));
 assert.equal(w.document.querySelectorAll('[placeholder="120"]').length,0);
});
const files=[];
await check('completed',(path,init)=>{
 if(path.endsWith('/file')){files.push(init);return new Response(new Uint8Array([137,80,78,71]),{headers:{'Content-Type':'image/png'}});}
 return {items:[{id:'rx',fileName:'patient.png',fileUrl:'/api/bookings/visit/prescriptions/rx/file'}]};
},async(w,b)=>{
 (await until(()=>b('View Prescription'))).click();
 (await until(()=>b('View Prescription · patient.png'))).click();
 const image=await until(()=>w.document.querySelector('[role="dialog"] img'));
 assert.equal(files[0].headers.Authorization,'Bearer fixture-provider');assert.equal(files[0].credentials,'include');
 image.dispatchEvent(new w.Event('error'));await until(()=>w.document.body.textContent.includes('image could not be displayed'));
 b('Close prescription').click();await until(()=>!w.document.querySelector('[aria-label="Prescription viewer"]'));
 assert.ok(w.document.body.textContent.includes('Completed visit · Read-only summary'));
 assert.ok(!b('Open Chart'));
});
await check('arrived',()=>({items:[]}),async(w,b)=>{
 (await until(()=>b('View Prescription'))).click();
 await until(()=>w.document.body.textContent.includes('No prescription was uploaded'));await until(()=>w.document.querySelector('[aria-label="Prescription viewer"]'));
 assert.ok(w.document.querySelector('[role="dialog"]').textContent.includes('No prescription was uploaded'));
 b('Close prescription').click();
});
let errors=0;
await check('arrived',()=>{errors++;return Response.json({error:'Prescription database unavailable'},{status:503});},async(w,b)=>{
 (await until(()=>b('View Prescription'))).click();
 await until(()=>w.document.body.textContent.includes('Prescription database unavailable'));
 b('Retry prescriptions').click();await until(()=>errors===2);
 assert.ok(!w.document.body.textContent.includes('No prescription was uploaded'));
});
await check('in_progress',(path,init)=>path.endsWith('/vitals')?{success:true,booking:{...booking,vitalsRecorded:JSON.parse(init.body)}}:{items:[]},async(w,b,input)=>{
 await until(()=>w.setVisit);w.setVisit(booking);
 assert.ok(!b('Confirm My Completion OTP'));
 (await until(()=>b('Open Chart'))).click();
 await until(()=>w.document.querySelector('[data-clinical-vitals-form]'));
 assert.ok(!b('Open Chart'));assert.ok(b('Confirm My Completion OTP'));
 assert.ok(w.document.querySelector('[data-clinical-vitals-form]').textContent.includes('Save Vitals (Draft)'));
 assert.ok(!w.document.querySelector('[data-clinical-vitals-form]').textContent.includes('Complete Visit'));
 input(w.document.querySelector('[placeholder="120"]'),'126');
 // Closing immediately flushes edits rather than losing the debounce interval.
 w.document.querySelector('[aria-label="Close visit details dialog"]').click();
 await until(()=>w.savedVitals);assert.equal(w.savedVitals.bloodPressure,'126 mmHg');
 await until(()=>!w.document.querySelector('[data-clinical-vitals-form]'));
});
await check('arrived',path=>path.endsWith('/start-service')?Response.json({error:'Patient OTP does not match'},{status:403}):{items:[]},async(w,b,input)=>{
 (await until(()=>b('Verify Check-in OTP'))).click();input(await until(()=>w.document.querySelector('[autocomplete="one-time-code"]')),'0000');
 w.document.querySelector('[data-visit-otp-dialog]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>w.document.body.textContent.includes('Patient OTP does not match'));
 assert.ok(w.document.querySelector('[data-visit-otp-dialog]'));assert.ok(!w.document.querySelector('[data-clinical-vitals-form]'));
});
await check('in_progress',path=>path.endsWith('/vitals')?Response.json({error:'Verify the Check-in OTP before recording vitals'},{status:403}):{items:[]},async(w,b,input)=>{
 await until(()=>w.setVisit);w.setVisit(booking);(await until(()=>b('Open Chart'))).click();
 input(await until(()=>w.document.querySelector('[placeholder="120"]')),'128');
 await until(()=>w.document.body.textContent.includes('Verify the Check-in OTP before recording vitals'));
 assert.equal(w.savedVitals,undefined);assert.equal(w.document.querySelector('[placeholder="120"]').value,'128');
});
await check('awaiting_completion_confirmation',(path,init)=>path.endsWith('/vitals')?{success:true,booking:{...booking,status:'awaiting_completion_confirmation',isCompletedByProvider:true,isCompletedByPatient:false,vitalsRecorded:JSON.parse(init.body)}}:{items:[]},async(w,b,input)=>{
 await until(()=>w.setVisit);w.setVisit({...booking,status:'awaiting_completion_confirmation',isCompletedByProvider:true,isCompletedByPatient:false});
 (await until(()=>b('Open Chart'))).click();
 input(await until(()=>w.document.querySelector('[placeholder="120"]')),'123');await until(()=>w.savedVitals);assert.equal(w.savedVitals.bloodPressure,'123 mmHg');
 assert.ok(w.document.body.textContent.includes('you can still update vitals'));assert.ok(!b('Confirm My Completion OTP'));
});
await check('awaiting_completion_confirmation',path=>path.endsWith('/verify-checkout-otp')?{success:true,booking:{...booking,status:'completed',isCompletedByProvider:true,isCompletedByPatient:true}}:{items:[]},async(w,b,input)=>{
 await until(()=>w.setVisit);w.setVisit({...booking,status:'awaiting_completion_confirmation',isCompletedByProvider:false,isCompletedByPatient:true});
 (await until(()=>b('View Clinical Chart'))).click();await until(()=>w.document.body.textContent.includes('The patient has confirmed completion. Vitals are read-only.'));
 assert.equal(w.document.querySelector('[data-clinical-vitals-form]'),null);assert.ok(!b('Save Vitals (Draft)'));
 // Provider confirmation remains possible, while clinical edits stay locked.
 (await until(()=>b('Confirm My Completion OTP'))).click();input(await until(()=>w.document.querySelector('[autocomplete="one-time-code"]')),'9351');
 w.document.querySelector('[data-visit-otp-dialog]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>w.document.body.textContent.includes('Completed visit · Read-only summary'));
 assert.ok(!b('Confirm My Completion OTP'));assert.ok(!b('Save Vitals (Draft)'));assert.equal(w.savedVitals,undefined);
});
console.log('Eleven provider DOM workflows passed: status actions, immediate OTP unlock, autosave, completed Rx, file errors, empty/retry states and close flush');

const dressing={...booking,bookingItems:[{id:'dressing',title:'Wound dressing',quantity:1,status:'pending'}]};
await check('in_progress',(path,init)=>{
 if(path.endsWith('/items/dressing')){
   assert.equal(init.method,'PATCH');
   assert.equal(JSON.parse(init.body).status,'Completed');
   return {...dressing,bookingItems:[{...dressing.bookingItems[0],status:'completed'}]};
 }
 return {items:[]};
},async(w,b)=>{
 await until(()=>w.setVisit);w.setVisit(dressing);
 (await until(()=>b('Open Chart'))).click();
 (await until(()=>b('Mark Complete'))).click();
 await until(()=>b('✓ Completed'));
 assert.match(w.document.body.textContent,/Wound dressing/);
 assert.doesNotMatch(w.document.body.textContent,/Injection administration/i);
});
console.log('Chart checklist updates the booked service through PATCH');
