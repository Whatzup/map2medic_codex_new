import React,{useEffect,useState,useRef} from 'react';
import {ApiError} from '../api/transport';
import {useCareX} from '../context/CareXContext';
import {api} from '../api/client';
import type {CarePackage} from '../api/packages';
import {supportApi} from '../api/operations';
import {PaymentScreen} from './flow/PaymentScreen';
import {buildBookingDraft} from '../lib/bookingDraft';
import type {FlowCartItem} from '../types/flowTypes';
export function PackagesPanel(){
 const {patientUser,familyMembers,services,selectedAddress,deliveryAddress,refreshData,setActiveTab}=useCareX();
 const [packs,setPacks]=useState<CarePackage[]>([]),[serviceId,setService]=useState(''),[member,setMember]=useState(''),[rx,setRx]=useState(''),[scheduled,setScheduled]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,refresh]=useState(0);
 const [checkout,setCheckout]=useState<{cart:FlowCartItem[];amount:number;draft:Record<string,unknown>}>();
 const redemptionKeys=useRef(new Map<string,string>());
 useEffect(()=>{redemptionKeys.current.clear();setCheckout(undefined);setPacks([])},[patientUser.id]);
 useEffect(()=>{let active=true;api.packages().then(data=>{if(active)setPacks(data.items)}).catch(()=>{if(active)setError('Unable to load care packages')});return()=>{active=false}},[revision,patientUser.id]);
 if(checkout)return <PaymentScreen cartItems={checkout.cart} totalAmount={checkout.amount} quotedSubtotal={checkout.amount-30}
  purchaseType="PACKAGE" bookingDraft={checkout.draft} items={[{serviceId:checkout.cart[0].service.id,quantity:3,pack:'pack3'}]}
  familyMemberId={member||undefined} prescriptionIds={rx?[rx]:[]} deliveryAddress={deliveryAddress}
  onBackToCart={()=>{setCheckout(undefined);refresh(n=>n+1)}} onPaymentSuccess={async()=>{}}/>;
 const fields='border rounded-lg bg-white p-2 w-full';
 return <section className="rounded-xl border bg-white p-4 space-y-3"><h2 className="text-lg font-bold">Three-visit care packages</h2>
  <p className="text-sm">15% off the three-visit service price, rounded to the nearest rupee. A ₹30 fee covers the package. Each visit is booked separately.</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <label className="block">Service<select className={fields} value={serviceId} onChange={e=>setService(e.target.value)}><option value="">Choose a service</option>{services.filter(s=>Number.isInteger(s.price)&&s.price>0).map(s=><option key={s.id} value={s.id}>{s.name} · ₹{s.price} per visit</option>)}</select></label>
  <label className="block">Recipient<select className={fields} value={member} onChange={e=>setMember(e.target.value)}><option value="">{patientUser.name}</option>{familyMembers.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
  <label className="block">Prescription<select className={fields} value={rx} onChange={e=>setRx(e.target.value)}><option value="">None selected</option>{(patientUser.prescriptions??[]).filter(p=>!p.bookingId).map(p=><option key={p.id} value={p.id}>{p.medicationName||p.name||p.id}</option>)}</select></label>
  <button className="rounded-lg bg-teal-800 text-white p-2" disabled={busy||!serviceId} onClick={()=>{
   const service=services.find(s=>s.id===serviceId);if(!service)return;
   const cart:FlowCartItem[]=[{quantity:3,service:{id:service.id,title:service.name,price:service.price,unit:'visit',subtitle:'Three visit package',category:service.category,imageType:'nurse'}}];
   const amount=Math.round(service.price*255/100)+30;
   const recipient=familyMembers.find(m=>m.id===member);
   const draft=buildBookingDraft({patientUser,selectedAddress,deliveryAddress,cartItems:cart,method:'upi',customMeta:{patientName:recipient?.name||patientUser.name,familyMemberId:member||undefined,prescriptionIds:rx?[rx]:[],customTotalAmount:amount}});
   setCheckout({cart,amount,draft});
  }}>Review package checkout</button>
  <label className="block">Optional appointment time for the next redemption<input type="datetime-local" className={fields} value={scheduled} onChange={e=>setScheduled(e.target.value)}/></label>
  {packs.map(pack=><article key={pack.id} className="border-t py-3 space-y-2">
   <h3 className="font-semibold">{services.find(s=>s.id===pack.serviceId)?.name||'Care package'} · {pack.patientName}</h3>
   <p>{pack.remaining} visits remaining · {pack.status} · unused value ₹{(pack.unusedPaise/100).toFixed(2)}</p>
   <p className="text-xs break-all">Reference {pack.receipt}</p>
   {pack.redemptions.filter(r=>r.booking_id).map(r=><p key={r.id}>Visit {r.slot_number} · {r.booking_id} · {r.status}</p>)}
   <div className="flex gap-4">
    <button disabled={busy||pack.status!=='ACTIVE'||!pack.remaining} className="rounded-lg bg-teal-800 text-white p-2" onClick={async()=>{
     setBusy(true);setError('');try{
      const requestKey=redemptionKeys.current.get(pack.id)||crypto.randomUUID();
      redemptionKeys.current.set(pack.id,requestKey);
      await api.redeemPackage(pack.id,{requestKey,addressId:selectedAddress?.id,prescriptionIds:rx?[rx]:undefined,scheduledAt:scheduled?new Date(scheduled).toISOString():undefined});
      redemptionKeys.current.delete(pack.id);
      refresh(n=>n+1);await refreshData();setActiveTab('orders');
     }catch(e){
      if(e instanceof ApiError&&e.status>=400&&e.status<500)redemptionKeys.current.delete(pack.id);
      setError(e instanceof Error?e.message:'Unable to confirm this visit. Retry uses the original request. Check your orders first.');
     }finally{setBusy(false)}
    }}>Book next package visit</button>
    <button disabled={busy||pack.status!=='ACTIVE'||pack.unusedPaise<=0} onClick={async()=>{
      setBusy(true);setError('');try{const item=await supportApi.open({category:'REFUND',receipt:pack.receipt,subject:'Refund unused package credits'});setNotice('Refund review requested · '+item.id)}catch(e){setError(e instanceof Error?e.message:'Unable to request refund')}finally{setBusy(false)}
    }}>Request unused-credit refund</button>
   </div>
  </article>)}
 </section>;
}
