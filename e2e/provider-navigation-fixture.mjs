import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
export async function navigationBundle(){
 const result=await build({stdin:{resolveDir:fileURLToPath(new URL('../frontend/src/',import.meta.url)),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {Screen5ServiceStarted} from './components/flow/Screen5ServiceStarted';
 import {Header} from './components/Header';import {ProviderVisitsView} from './components/views/ProviderVisitsView';import {ProviderPortalView} from './components/views/ProviderPortalView';
 import {Context} from './context/CareXContext';import {DomainProviders} from './context/DomainContexts';
 import {api} from './api/client';import {setAuthToken} from './api/transport';import {parseProviderRoute,buildProviderPath} from './navigation/providerRoutes';
 const provider={id:'provider',name:'Test provider',title:'Test clinician',badges:[],email:'test@example.invalid',isAvailable:false,verificationStatus:'approved'};
 const stable={providers:[provider],bookings:[],activeProviderId:'provider',activeRole:'provider',isLoggedIn:true,isAuthResolved:true,authenticatedRole:'provider',isLoadingDb:false,dbError:null,
 notifications:[],cartItems:[],unreadNotifCount:0,patientUser:{name:'Test'},isRealtimeConnected:true,availabilitySettings:null,
 fetchProviderVisits:(providerId,status,search)=>api.getVisits({providerId,status,search}),getCachedProviderVisits:()=>null,invalidateProviderVisitsCache:()=>{},
 fetchVisitDetail:async(id)=>api.getBooking(id),refreshData:async()=>{},openAuthModal:()=>{},showToast:()=>{},subscribeRealtimeEvent:()=>()=>{},fetchIncomingRequestsForProvider:async()=>[],markAllNotificationsRead:()=>{},setFlowCurrentScreen:()=>{},logout:async()=>{window.didLogout=true},
 toggleProviderAvailability:async()=>{},updateProviderProfile:async()=>{}};
 function App(){const [patientVisit,setPatientVisit]=React.useState({id:'patient-visit',completeServiceOtp:'9351',status:'in_progress',checkinOtpVerifiedAt:'verified',isCompletedByProvider:false,isCompletedByPatient:false,serviceName:'Test service',providerId:'provider',bookingItems:[],vitalsRecorded:{}});const initial=parseProviderRoute(location.pathname)||{tab:'provider-visits',subView:null};const [tab,setTab]=React.useState(initial.tab),[sub,setSub]=React.useState(initial.subView);
 window.setPatientVisit=(data)=>setPatientVisit(prev=>({...prev,...data}));
 const change=(next)=>{setTab(next);setSub(null);history.pushState({},'',buildProviderPath(next,null)||'/')};
 const changeSub=(next)=>{setSub(next);history.pushState({},'',buildProviderPath('provider-portal',next))};
 const value={...stable,activeBooking:patientVisit,completeBookingByPatient:async(id)=>{const updated=await api.completeBookingByPatient(id);setPatientVisit(updated);return updated;},activeTab:tab,setActiveTab:change,providerProfileSubView:sub,setProviderProfileSubView:changeSub};
 React.useEffect(()=>{const target=buildProviderPath(tab,sub);if(target&&target!==location.pathname&&location.pathname!=='/patient-completion')history.replaceState({},'',target)},[]);
 setAuthToken('fixture-provider');return <Context.Provider value={value}><DomainProviders value={value}>{location.pathname==='/patient-completion'?<Screen5ServiceStarted deliveryAddress='Test address'/>:<><Header/>{tab==='provider-visits'?<ProviderVisitsView/>:tab==='provider-portal'?<ProviderPortalView/>:<p>Selected {tab}</p>}</>}</DomainProviders></Context.Provider>;
 }
 createRoot(document.getElementById('root')).render(<App/>);
 `},write:false,bundle:true,define:{'import.meta.env.VITE_API_BASE_URL':'"/api"'},plugins:[{name:'navigation-context-fixture',setup(b){
 b.onResolve({filter:/^canvas-confetti$/},()=>({path:'confetti',namespace:'no-confetti'}));b.onLoad({filter:/.*/,namespace:'no-confetti'},()=>({contents:'export default ()=>{}'}));
 b.onResolve({filter:/context\/CareXContext$/},()=>({path:'context',namespace:'provider-fixture'}));
 b.onLoad({filter:/.*/,namespace:'provider-fixture'},()=>({contents:"import React from 'react'; export const Context=React.createContext(null);export const useCareX=()=>React.useContext(Context);",resolveDir:fileURLToPath(new URL('../frontend/src',import.meta.url))}));
 }}]});return result.outputFiles[0].text;
}
export const activeVisit={id:'visit',providerId:'provider',patientId:'patient',patientName:'Test patient',serviceName:'Test service',status:'arrived',totalAmount:100,bookingItems:[],checkinOtpVerifiedAt:null};
export function navigationResponse(path){
 const query=new URL(path,'https://fixture.test');path=query.pathname;
 if(path==='/api/visits'){const status=query.searchParams.get('status')||'active';return {visits:status==='active'?[activeVisit]:[{...activeVisit,id:'visit-'+status,status,isCompletedByProvider:status==='completed',isCompletedByPatient:status==='completed'}],counts:{active:1,completed:1,cancelled:1,all:3},totalEarningsMonth:0};}
 if(path.endsWith('/briefing'))return {allergies:[],medicalConditions:[],kitChecklist:[],orderedServices:[],patientDisplayName:'Test patient',relationshipLabel:'Self',kitConfirmedCount:0,kitTotalCount:0};
 if(path.endsWith('/prescriptions'))return {items:[]};
 if(path.endsWith('/addons'))return {addons:[],baseTotalAmount:100,addonTotalAmount:0,finalTotalAmount:100};
 if(path.endsWith('/escalations'))return {escalations:[]};
 if(path.endsWith('/overview'))return {overview:{verificationStatus:'VERIFIED',yearsExperience:1,activeServicesCount:0,serviceRadiusKm:8,activeShiftDaysCount:0,pauseNewRequests:false,bankLinked:false}};
 return {visits:[],counts:{active:0,completed:0,cancelled:0,all:0},totalEarningsMonth:0};
}
