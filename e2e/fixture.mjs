import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

export async function bundle(){
  const result=await build({
    stdin:{resolveDir:fileURLToPath(new URL('../frontend/src/',import.meta.url)),loader:'tsx',contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {ProviderVisitActionBar} from './components/ProviderVisitActionBar';
      import {VisitPrescriptions} from './components/VisitPrescriptions';
      import {VisitDetailsModal} from './components/modals/VisitDetailsModal';
      import {api} from './api/client';
      import {setAuthToken} from './api/transport';
      import {PaymentScreen} from './components/flow/PaymentScreen';
      import {AdminFinanceTab} from './components/admin/AdminFinanceTab';
      import {ScreenErrorBoundary} from './components/ScreenErrorBoundary';
      import {DomainProviders,useAuth,useCart} from './context/DomainContexts';
      import {SafetyQueue} from './components/admin/SafetyQueue';
      function AuthSubscriber(){const state=useAuth();window.authRenders=(window.authRenders||0)+1;return <span>{state.isLoggedIn?'Signed in':'Signed out'}</span>}
      function CartSubscriber(){const state=useCart();return <span>Cart count {state.cartItems.length}</span>}
      function Domains(){
        const [cart,setCart]=React.useState([]);
        window.changeCart=()=>setCart([{}]);
        const children=React.useMemo(()=><><AuthSubscriber/><CartSubscriber/></>,[]);
        return <DomainProviders value={{isLoggedIn:true,cartItems:cart} as any}>{children}</DomainProviders>;
      }
      function Visit(){
        const initial={id:'visit',patientId:'patient',providerId:'provider',patientName:'Test patient',serviceName:'Test service',status:new URLSearchParams(location.search).get('status')||'arrived',bookingItems:[],vitalsRecorded:{},checkinOtpVerifiedAt:null};
        const [visit,setVisit]=React.useState(initial as any),[rx,setRx]=React.useState(false),[chart,setChart]=React.useState(false);
        window.openVisit=()=>setChart(true);
        window.setVisit=(data)=>setVisit(v=>({...v,...data}));setAuthToken('fixture-provider');
        return <><VisitPrescriptions bookingId={visit.id} open={rx} onOpenChange={setRx}/><div style={{height:1600}}>Long visit content</div>
         {!chart&&<ProviderVisitActionBar booking={visit} onChanged={setVisit} onOpenChart={()=>setChart(true)} onOpenPrescriptions={()=>setRx(true)}/>}
         <nav data-provider-bottom-nav style={{position:'fixed',bottom:0,height:64,width:'100%',background:'white'}}>Provider navigation</nav>
         {chart&&<VisitDetailsModal booking={visit} isProviderView onClose={()=>setChart(false)} onBookingUpdated={setVisit} onSaveVitals={async(id,vitals)=>{const result=await api.saveVisitVitals(id,vitals);if(!result.booking?.id)throw Error('The server did not return the saved visit');setVisit(result.booking);window.savedVitals=vitals;}}/>}</>;
      }
      const root=createRoot(document.getElementById('root'));
      const Broken=()=>{throw new Error('Synthetic render failure')};
      root.render(location.pathname==='/visit'?<Visit/>:location.pathname==='/domains'?<Domains/>:location.pathname==='/broken'?<ScreenErrorBoundary><Broken/></ScreenErrorBoundary>:
        location.pathname==='/finance'?<AdminFinanceTab token='fixture' refreshSignal={0}/>:location.pathname==='/alerts'?<SafetyQueue token="fixture"/>:
        <PaymentScreen cartItems={[{quantity:1,service:{id:'s',title:'Fixture',price:100}}]}
          deliveryAddress="Test address" totalAmount={130} onBackToCart={()=>{}}
          onPaymentSuccess={async (method,details)=>{window.confirmed={method,...details}}}/>);
    `},write:false,bundle:true,define:{'import.meta.env.VITE_API_BASE_URL':'"/api"'},
    plugins:[{name:'header-fixture',setup(b){
      b.onResolve({filter:/^\.\/HeaderBar$/},()=>({path:'header',namespace:'stub'}));
      b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const HeaderBar=()=>null'}));
    }}]
  });
  return result.outputFiles[0].text;
}

// Compile the real application stylesheet for mobile geometry checks without a production build.
export async function styles(){
 const {build:buildStyle}=await import('vite');
 const {default:tailwindcss}=await import('@tailwindcss/vite');
 const root=fileURLToPath(new URL('../frontend/',import.meta.url));
 const result=await buildStyle({configFile:false,root,plugins:[tailwindcss()],logLevel:'silent',build:{write:false,cssMinify:false,rollupOptions:{input:root+'src/index.css'}}});
 return result.output.filter(asset=>asset.fileName.endsWith('.css')).map(asset=>asset.source).join('\n');
}
