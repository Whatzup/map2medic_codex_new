import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import {setTimeout as wait} from 'node:timers/promises';
import {navigationBundle} from './provider-navigation-fixture.mjs';
const js=await navigationBundle();
async function until(fn){for(let i=0;i<100;i++){const result=fn();if(result)return result;await wait(20)}throw Error('Patient completion state was not reached')}
const {window:w}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test/patient-completion',runScripts:'outside-only'});
w.scrollTo=()=>{};const calls=[];
w.fetch=async(url,init)=>{const path=new URL(url,w.location.href).pathname;calls.push({path,method:init?.method});return Response.json({id:'patient-visit',completeServiceOtp:'9351',status:'completed',isCompletedByPatient:true,isCompletedByProvider:true,serviceName:'Test service',bookingItems:[],vitalsRecorded:{}})};
w.eval(js);
try{
 await until(()=>w.document.querySelector('[data-testid="top-visit-otp"]'));
 const waiting=Array.from(w.document.querySelectorAll('button')).find(b=>b.textContent.includes('Awaiting Provider Completion OTP'));assert.ok(waiting.disabled);
 assert.equal(w.document.querySelector('[data-testid="top-visit-otp"]').textContent.includes('9351'),true);
 w.setPatientVisit({isCompletedByProvider:true,status:'awaiting_completion_confirmation'});
 const button=await until(()=>Array.from(w.document.querySelectorAll('button')).find(b=>b.textContent.includes('Confirm & Finalize Visit')));
 assert.equal(button.disabled,false);button.click();
 await until(()=>calls.some(c=>c.path.endsWith('/complete-patient'))&&w.document.body.textContent.includes('Visit Completed'));
 assert.deepEqual(calls.filter(c=>['POST','PUT','PATCH','DELETE'].includes(c.method)),[{path:'/api/bookings/patient-visit/complete-patient',method:'POST'}]);
 assert.equal(w.document.querySelector('[data-testid="top-visit-otp"]'),null);
 assert.ok(!w.document.querySelector('[data-clinical-vitals-form]'));
 console.log('Patient completion DOM passed: top OTP, provider-first gate, final Completed state and no provider-only clinical writes');
}finally{w.close()}
