import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const result=await build({stdin:{resolveDir:fileURLToPath(new URL('../frontend/src/',import.meta.url)),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {Screen2Cart} from './components/flow/Screen2Cart';import {Screen4Tracking} from './components/flow/Screen4Tracking';import {AppFeedbackModal} from './components/modals/AppFeedbackModal';
 import {BottomNavBar} from './components/flow/BottomNavBar';import {Screen1Home} from './components/flow/Screen1Home';
 import {Context} from './context/CareXContext';import {DomainProviders} from './context/DomainContexts';
 const context={selectedAddress:{id:'address',label:'Home',address:'Fixture address',latitude:1,longitude:1},patientUser:{id:'patient',name:'Fixture',age:30,gender:'Female',prescriptions:[{id:'historic',fileName:'HISTORIC_ARCHIVE.png'}]},
 providers:[],bookings:location.pathname==='/completed'?[{id:'closed-visit',patientId:'patient',status:'completed',serviceName:'Completed fixture visit',bookingItems:[]}]:[],familyMembers:[],subscribeRealtimeEvent:()=>()=>{},refreshPatientMedicalRecords:async()=>{},fetchEligibleProviders:async()=>[],showToast:()=>{},activeBooking:location.pathname==='/tracking'?{id:'tracking-visit',patientId:'patient',providerId:'provider',status:'enroute',startServiceOtp:'4827',serviceName:'Fixture visit',bookingItems:[]}:null,hasActiveBooking:false,services:[],categories:[],isLoadingDb:false,dbError:null,refreshData:async()=>{},cartItems:[],addToCart:()=>{}};
 const noop=()=>{};
 createRoot(document.getElementById('root')).render(<Context.Provider value={context}><DomainProviders value={context}>{location.pathname==='/cart'?<Screen2Cart cartItems={[{quantity:1,service:{id:'service',title:'Fixture wound dressing',price:100,category:'wound'}}]} onUpdateQuantity={noop} onRemoveItem={noop} onClearCart={noop} onAddMore={noop} onProceedToBooking={meta=>window.bookingMeta=meta} onBackToHome={noop}/>:
 (location.pathname==='/tracking'||location.pathname==='/completed')?<Screen4Tracking/>:location.pathname==='/feedback'?<AppFeedbackModal isOpen onClose={()=>window.feedbackClosed=true} userId='patient' userRole='patient'/>:<><Screen1Home/><BottomNavBar/></>}</DomainProviders></Context.Provider>);
 `},write:false,bundle:true,define:{'import.meta.env.VITE_API_BASE_URL':'"/api"'},plugins:[{name:'visit-context-fixture',setup(b){
 b.onResolve({filter:/context\/CareXContext$/},()=>({path:'context',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:"import React from 'react';export const Context=React.createContext(null);export const useCareX=()=>React.useContext(Context);",resolveDir:fileURLToPath(new URL('../frontend/src',import.meta.url))}));
 }}]});
async function until(fn){for(let n=0;n<150;n++){const value=fn();if(value)return value;await wait(20)}throw Error('Visit update UI state not reached')}
async function check(path,respond,exercise){
 const {window:w}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test'+path,runScripts:'outside-only'});
 w.fetch=async(url,init)=>Response.json(await respond(new URL(url,w.location.href).pathname,init));
 w.eval(result.outputFiles[0].text);
 try{await exercise(w)}finally{w.close()}
}
let uploaded=0;
await check('/cart',(path,init)=>{
 assert.equal(path,'/api/prescriptions/upload');const name=init.body.get('file').name;uploaded++;
 return {success:true,fileName:name,fileUrl:'/uploads/prescriptions/'+name,prescription:{id:'current-'+uploaded,fileName:name,isSelf:true}};
},async w=>{
 const field=await until(()=>w.document.querySelector('input[type="file"]'));
 assert.equal(field.multiple,true);assert.ok(!w.document.body.textContent.includes('HISTORIC_ARCHIVE.png'));
 Object.defineProperty(field,'files',{value:[new w.File(['fixture'],'current-one.png',{type:'image/png'}),new w.File(['fixture'],'current-two.png',{type:'image/png'})]});
 field.dispatchEvent(new w.Event('change',{bubbles:true}));
 await until(()=>w.document.body.textContent.includes('current-two.png'));
 assert.equal(uploaded,2);assert.ok(w.document.body.textContent.includes('current-one.png'));
 assert.ok(!w.document.body.textContent.includes('HISTORIC_ARCHIVE.png'));
 assert.ok(w.document.body.textContent.includes('2 Attached'));
 await until(()=>!field.disabled);
 assert.ok(Array.from(w.document.querySelectorAll('button')).some(button=>button.textContent.includes('Upload Prescriptions')));
 const pay=Array.from(w.document.querySelectorAll('button')).find(button=>button.textContent.includes('Book Visit & Pay'));
 pay.click();await until(()=>w.bookingMeta);
 assert.deepEqual(Array.from(w.bookingMeta.prescriptionIds).sort(),['current-1','current-2']);
 const selected=Array.from(w.document.querySelectorAll('button[aria-pressed="true"]'));
 assert.equal(selected.length,2);selected[0].click();selected[1].click();await wait(20);
 w.bookingMeta=null;pay.click();await until(()=>w.bookingMeta);
 assert.equal(w.bookingMeta.rxUploaded,false);assert.equal(w.bookingMeta.rxPrescriptionId,undefined);
 assert.equal(w.bookingMeta.rxFileUrl,undefined);
});
let submitted;
await check('/feedback',(path,init)=>{
 if(init?.method==='POST'){submitted=JSON.parse(init.body);return {success:true,feedback:{...submitted,id:'feedback'}}}
 return {success:true,feedback:null};
},async w=>{
 await until(()=>!w.document.body.textContent.includes('Loading your feedback'));
 const button=text=>Array.from(w.document.querySelectorAll('button')).find(b=>b.textContent===text);
 (await until(()=>w.document.querySelector('[aria-label="Rate 5 stars"]'))).click();
 button('Payments').click();button('UI/Navigation').click();
 await until(()=>w.document.querySelectorAll('[aria-pressed="true"]').length===2);
 await until(()=>w.document.querySelector('button[type="submit"]')&&!w.document.querySelector('button[type="submit"]').disabled);
 w.document.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>submitted);
 assert.deepEqual(submitted.categories,['Payments','UI/Navigation']);
});
await check('/home',()=>({}),async w=>{
 await until(()=>w.document.body.textContent.includes('Care Specialities'));
 assert.ok(!w.document.body.textContent.includes('Care Categories'));
 assert.ok(!w.document.body.textContent.includes('specialties'));
 assert.ok(w.document.body.textContent.includes('My Bookings'));
});
await check('/tracking',()=>({addons:[]}),async w=>{
 const otp=await until(()=>w.document.querySelector('[data-testid="top-visit-otp"]'));
 assert.ok(otp.textContent.includes('4827'));assert.equal(otp.parentElement.firstElementChild,otp);
 assert.ok(otp.className.includes('sticky'));
});
await check('/completed',()=>({}),async w=>{
 const card=await until(()=>Array.from(w.document.querySelectorAll('button')).find(button=>button.textContent.includes('#closed-visit')));
 assert.ok(!w.document.body.textContent.includes('Completed fixture visit'));card.click();
 await until(()=>w.document.body.textContent.includes('Completed fixture visit'));
 const active=Array.from(w.document.querySelectorAll('button')).find(button=>button.textContent.trim()==='Active (0)');
 assert.ok(active);active.click();await wait(50);
 assert.ok(!w.document.body.textContent.includes('Completed fixture visit'));
});
console.log('Visit updates DOM passed: current-action multi-upload, no historical archive, multi-category feedback, My Bookings, one services heading, top check-in OTP and collapsed completed-only visits');
