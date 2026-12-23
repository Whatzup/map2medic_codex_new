import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {ageFromDob} from '../shared/demographics.ts';

const source=fileURLToPath(new URL('../frontend/src/',import.meta.url));
const fixture=`
import React from 'react'; import {DomainProviders} from './context/DomainContexts';
export const Context=React.createContext(null);export const useCareX=()=>React.useContext(Context);
export function CareXProvider({children}){
 const [activeTab,setActiveTab]=React.useState(location.pathname==='/profile'?'patient-portal':location.pathname==='/cart'?'booking':'home');
 const [flowCurrentScreen,setFlowCurrentScreen]=React.useState(1),[familyMembers,setMembers]=React.useState([]);
 window.setFamilyMembers=setMembers;
 const status=new URLSearchParams(location.search).get('status');
 const activeBooking=status?{id:'visit',patientId:'patient',patientUserId:'patient',status,providerId:'provider',serviceName:'Live fixture visit',bookingItems:[],startServiceOtp:'1234',checkinOtpVerifiedAt:status==='in_progress'?'verified':null}:null;
 const value={activeTab,setActiveTab,flowCurrentScreen,setFlowCurrentScreen,activeRole:'patient',isLoggedIn:true,isAuthResolved:true,authenticatedRole:'patient',isDbAvailable:true,isLoadingDb:false,dbError:null,
 patientUser:{id:'patient',name:'Profile fixture',age:30,dateOfBirth:'1995-06-15',gender:'Female',phone:'',email:'',prescriptions:[],emergencyContact:{}},
 familyMembers,patientVitals:[],isLoadingMedicalRecords:false,refreshPatientMedicalRecords:async()=>{},
 savedAddresses:[],selectedAddress:null,deliveryAddress:'',providers:[],bookings:activeBooking?[activeBooking]:[],activeBooking,hasActiveBooking:!!activeBooking,
 cartItems:location.pathname==='/cart'?[{service:{id:'fixture-service',title:'Fixture service',category:'clinical_procedures',price:100},quantity:1}]:[],services:[{id:'fixture-service',name:'Fixture service from API',categoryCode:'clinical_procedures',price:100}],categories:[{categoryCode:'clinical_procedures',name:'Fixture category',title:'Fixture category'}],
 notifications:[],unreadNotifCount:0,toasts:[],isAuthModalOpen:false,isAddressModalOpen:false,incomingDispatches:[],
 addToCart:()=>{},openAddressModal:()=>{},showToast:(...args)=>window.lastToast=args,refreshData:async()=>{},subscribeRealtimeEvent:()=>()=>{},
 updatePatientProfile:async payload=>{window.savedProfile=payload},addFamilyMember:async payload=>{window.savedMember=payload;return {...payload,id:'created'}},editFamilyMember:async(id,payload)=>{window.savedMember={...payload,id}},
 fetchNotifications:async()=>{},logout:async()=>{},completeBookingByPatient:async()=>{},openAuthModal:()=>{}};
 return <Context.Provider value={value}><DomainProviders value={value}>{children}</DomainProviders></Context.Provider>;
}`;
const bundle=await build({stdin:{resolveDir:source,loader:'tsx',contents:`import React from 'react';import {createRoot} from 'react-dom/client';import App from './App';createRoot(document.getElementById('root')).render(<App/>);`},bundle:true,write:false,define:{'import.meta.env':'{"VITE_API_BASE_URL":"/api"}'},plugins:[{name:'patient-context',setup(b){
 b.onResolve({filter:/context\/CareXContext$/},()=>({path:'context',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:fixture,loader:'tsx',resolveDir:source}));
 b.onResolve({filter:/^canvas-confetti$/},()=>({path:'confetti',namespace:'silent'}));b.onLoad({filter:/.*/,namespace:'silent'},()=>({contents:'export default ()=>{}'}));
}}]});
async function until(fn){for(let i=0;i<150;i++){const result=fn();if(result)return result;await wait(20)}throw Error('Patient profile UI state not reached')}
const button=(w,text,root=w.document)=>Array.from(root.querySelectorAll('button')).find(item=>item.textContent.trim()===text);
function change(w,input,value){const prototype=input.tagName==='SELECT'?w.HTMLSelectElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(input,value);input.dispatchEvent(new w.Event(input.tagName==='SELECT'||input.type==='date'?'change':'input',{bubbles:true}));}
async function mount(path,exercise){
 const {window:w}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test'+path,runScripts:'outside-only'});const calls=[];
 w.scrollTo=()=>{};w.fetch=async(url,init)=>{const path=new URL(url,w.location.href).pathname;calls.push({path,method:init?.method||'GET',body:init?.body});return Response.json(path==='/api/checkout/drafts'?{drafts:[]}:path==='/api/support/cases'?{items:[]}:path.endsWith('/addons')?{addons:[]}:{});};
 w.eval(bundle.outputFiles[0].text);
 try{await until(()=>Array.from(w.document.querySelectorAll('nav button')).some(button=>button.textContent.includes('Book Visit')));await exercise(w,calls)}catch(error){error.message += '\n'+w.document.body.textContent.slice(-1800);throw error}finally{w.close()}
}
await mount('/nav',async w=>{
 button(w,'Book Visit').click();await until(()=>w.document.body.textContent.includes('Fixture service from API'));
 assert.ok(!w.document.body.textContent.includes('Your Cart is Empty'));assert.ok(!w.document.body.textContent.includes('Browse Services'));
 assert.ok(!w.document.body.textContent.includes('Certified Nursing & Clinical Visits at Home'));
});
await mount('/profile',async w=>{
 const personal=Array.from(w.document.querySelectorAll('[role="button"]')).find(item=>item.textContent.includes('Personal Information'));assert.ok(personal);personal.click();
 (await until(()=>button(w,'Edit Profile'))).click();const dob=await until(()=>w.document.querySelector('input[type="date"]')),age=w.document.querySelector('[aria-label="Age (Years)"]');
 change(w,dob,'2000-12-24');await until(()=>age.value===String(ageFromDob('2000-12-24')));assert.equal(age.readOnly,true);
 change(w,dob,'');await until(()=>age.value==='');assert.equal(age.readOnly,false);
 const save=await until(()=>button(w,'Save Changes'));save.closest('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>w.savedProfile);assert.equal(w.savedProfile.dateOfBirth,'');assert.equal(w.savedProfile.age,undefined);
});
for(const status of ['enroute','in_progress']) await mount('/nav?status='+status,async w=>{
 button(w,'Book Visit').click();await until(()=>w.document.body.textContent.includes(status==='enroute'?'My Bookings':'Care Underway'));
 assert.ok(!w.document.body.textContent.includes('Fixture service from API'));
 assert.ok(w.document.body.textContent.includes(status==='enroute'?'On the way':'Service Started'));
});
await mount('/cart',async w=>{
 const select=Array.from(w.document.querySelectorAll('button')).find(item=>item.textContent.includes('Family Member'));assert.ok(select);select.click();
 (await until(()=>button(w,'Father'))).click();await wait(20);const gender=w.document.querySelector('[aria-label="Booking family member gender"]');assert.equal(gender.value,'Male');assert.equal(gender.disabled,true);
 button(w,'Mother').click();await wait(20);assert.equal(gender.value,'Female');assert.equal(gender.disabled,true);
 button(w,'Spouse').click();await wait(20);assert.equal(gender.disabled,false);
});
await mount('/profile',async(w,calls)=>{
 assert.ok(!w.document.body.textContent.includes('Three-Visit'));assert.ok(!w.document.body.textContent.includes('Support requests'));
 button(w,'Support').click();await until(()=>w.document.querySelector('[role="dialog"][aria-label="Support"]'));
 await until(()=>calls.some(call=>call.path==='/api/support/cases'));
 const support=w.document.querySelector('[aria-label="Support"]');const subject=support.querySelector('input[required]');change(w,subject,'Profile support fixture');
 support.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>calls.some(call=>call.method==='POST'&&call.path==='/api/support/cases'));
 button(w,'Close support').click();await until(()=>!w.document.querySelector('[aria-label="Support"]'));
 const familyTile=Array.from(w.document.querySelectorAll('button')).find(item=>item.textContent.includes('Family Members'));familyTile.click();
 (await until(()=>button(w,'Add Family Member'))).click();const dialog=await until(()=>w.document.querySelector('[aria-label="Family member profile"]'));
 button(w,'Father',dialog).click();await wait(20);let gender=dialog.querySelector('[aria-label="Family member gender"]');assert.equal(gender.value,'Male');assert.equal(gender.disabled,true);
 button(w,'Mother',dialog).click();await wait(20);assert.equal(gender.value,'Female');assert.equal(gender.disabled,true);
 button(w,'Other',dialog).click();await wait(20);assert.equal(gender.disabled,false);
 button(w,'Father',dialog).click();const dob=dialog.querySelector('input[type="date"]'),age=dialog.querySelector('[aria-label="Age (Years)"]');
 change(w,dob,'2000-12-24');await until(()=>age.value===String(ageFromDob('2000-12-24')));assert.equal(age.readOnly,true);
 change(w,dob,'');await until(()=>age.value==='');assert.equal(age.readOnly,false);
 change(w,dob,'2999-01-01');await until(()=>dialog.querySelector('[role="alert"]'));assert.equal(age.value,'');
 change(w,dob,'2000-12-24');change(w,dialog.querySelector('input[placeholder="Enter family member\'s full name"]'),'Father fixture');
 dialog.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>w.savedMember);
 assert.equal(w.savedMember.gender,'Male');assert.equal(w.savedMember.dateOfBirth,'2000-12-24');assert.equal(w.savedMember.age,ageFromDob('2000-12-24'));
 w.setFamilyMembers([{id:'father',name:'Father fixture',relationship:'father',gender:'Male'}]);
 (await until(()=>button(w,'Add Family Member'))).click();const next=await until(()=>w.document.querySelector('[aria-label="Family member profile"]'));assert.equal(button(w,'Father',next).disabled,true);
});
console.log('Patient UI passed: one-tap Services, active tracking/care preserved, profile Support entry/API submission, mapped/locked gender, parent uniqueness, instant DOB age, clearing and future-date warning');
