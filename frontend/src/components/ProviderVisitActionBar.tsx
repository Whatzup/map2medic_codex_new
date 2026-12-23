import {canEditVisitVitals} from '../utils/visitPermissions';
import React,{useState,useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {api} from '../api/client';
import type {Booking} from '../types/carex';

export function ProviderVisitActionBar({booking,onChanged,onOpenChart,onOpenPrescriptions,contained=false,disabled=false,checkinReminder,beforeCheckout,onCheckinVerified,chartOpen=false}:{booking:Booking;onChanged:(booking:Booking)=>void;onOpenChart:()=>void;onOpenPrescriptions:()=>void;contained?:boolean;chartOpen?:boolean;disabled?:boolean;checkinReminder?:string;beforeCheckout?:()=>Promise<void>;onCheckinVerified?:(booking:Booking)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mode,setMode]=useState<'checkin'|'checkout'|null>(null),[code,setCode]=useState('');
 const bar=useRef<HTMLDivElement>(null),[navHeight,setNavHeight]=useState(0);
 useEffect(()=>{
  if(contained)return;
  const nav=document.querySelector('[data-provider-bottom-nav]');
  const update=()=>{const height=nav?.getBoundingClientRect().height||0;setNavHeight(height);document.documentElement.style.setProperty('--provider-nav-height',height+'px');document.documentElement.style.setProperty('--provider-action-bar-height',(bar.current?.getBoundingClientRect().height||0)+'px');};
  update();const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(update):null;
  if(nav)observer?.observe(nav);if(bar.current)observer?.observe(bar.current);window.addEventListener('resize',update);
  return()=>{observer?.disconnect();window.removeEventListener('resize',update);document.documentElement.style.removeProperty('--provider-nav-height');document.documentElement.style.removeProperty('--provider-action-bar-height')};
 },[contained]);
 useEffect(()=>{setMode(null);setCode('');setError('')},[booking.id]);
 useEffect(()=>{
  if(!mode)return;
  const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  const keyboard=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!busy)setMode(null);}
   if(event.key==='Tab'){
    const controls=document.querySelectorAll<HTMLElement>('[data-visit-otp-dialog] input,[data-visit-otp-dialog] button:not(:disabled)');
    const first=controls[0],last=controls[controls.length-1];
    if(first&&event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(last&&!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
   }
  };
  window.addEventListener('keydown',keyboard,true);
  return()=>{document.body.style.overflow=overflow;window.removeEventListener('keydown',keyboard,true);previous?.focus();};
 },[mode,busy]);
 const status=booking.status.toLowerCase();
 const active=['in_progress','service_started','awaiting_completion_confirmation'].includes(status);
 const unlocked=Boolean(booking.checkinOtpVerifiedAt);
 async function act(kind:'enroute'|'otp'){
  if(busy||disabled)return;setBusy(true);setError('');
  try{
   let updated:Booking;
   if(kind==='enroute')updated=await api.markBookingEnroute(booking.id);
   else{
    if(!/^\d{4}$/.test(code))throw Error('Enter the 4-digit patient OTP');
    if(mode==='checkout')await beforeCheckout?.();
    const result=mode==='checkin'?await api.startBookingService(booking.id,code):await api.verifyCheckoutOtpAndComplete(booking.id,code);
    if(!result.success)throw Error(result.error||'OTP verification failed');
    updated=result.booking||await api.getBooking(booking.id);
    if(mode==='checkin'&&!updated.checkinOtpVerifiedAt)throw Error('The server did not confirm Check-in OTP verification. Please retry.');
    setMode(null);setCode('');
   }
   onChanged(updated);
   if(kind==='otp'&&mode==='checkin'){if(onCheckinVerified)onCheckinVerified(updated);else onOpenChart();}
  }catch(error){setError(error instanceof Error?error.message:'Unable to update the visit. Refresh and retry.');}
  finally{setBusy(false);}
 }
 const button='min-h-12 rounded-xl bg-teal-900 text-white px-3 py-2 font-bold text-sm disabled:opacity-50';
 return <><div ref={bar} data-testid="provider-next-actions" className={contained?'shrink-0 border-t bg-white p-3':'fixed inset-x-0 z-[45] border-t border-teal-200 bg-white p-3 shadow-lg md:bottom-0'}
  style={contained?{paddingBottom:'max(12px,env(safe-area-inset-bottom))'}:{bottom:navHeight,paddingBottom:navHeight?12:'max(12px,env(safe-area-inset-bottom))'}}>
  <div className="max-w-4xl mx-auto space-y-2">
   {error&&!mode&&<p role="alert" className="text-sm text-red-800">{error}</p>}
   {status==='completed'&&<p className="text-sm font-bold">Completed visit · Read-only summary</p>}
   {active&&booking.isCompletedByProvider&&!booking.isCompletedByPatient&&<p role="status" className="text-sm">Your completion is confirmed. Awaiting the patient; you can still update vitals.</p>}
   {active&&booking.isCompletedByPatient&&<p role="status" className="text-sm">Patient completion confirmed. Vitals are read-only; confirm your side to finalize the visit.</p>}
   {disabled&&<p role="alert" className="text-sm">Refresh the visit status before taking the next step.</p>}
   {!unlocked&&status!=='completed'&&<p className="text-xs text-slate-700">Clinical chart and vitals locked until Check-in OTP verification.</p>}
   <div className="flex flex-wrap gap-2 [&>button]:flex-1">
    {['accepted','assigned','confirmed'].includes(status)&&<button className={button} disabled={busy||disabled||booking.isQueuedFollowup} onClick={()=>void act('enroute')}>Start En Route</button>}
    
    {(['enroute','en_route','on_the_way','arrived','arriving'].includes(status)||(active&&!unlocked))&&<button className={button} disabled={busy||disabled} onClick={()=>{setCode('');setError('');setMode('checkin')}}>Verify Check-in OTP</button>}
    {active&&unlocked&&<>{!chartOpen&&<button className={button} disabled={busy||disabled} onClick={onOpenChart}>{canEditVisitVitals(booking)?'Open Chart':'View Clinical Chart'}</button>}{chartOpen&&!booking.isCompletedByProvider&&<button className={button} disabled={busy||disabled} onClick={()=>{setCode('');setError('');setMode('checkout')}}>Confirm My Completion OTP</button>}</>}
    {(!chartOpen||!canEditVisitVitals(booking))&&<button className="min-h-11 border border-teal-300 rounded-xl px-3 font-bold text-sm" onClick={onOpenPrescriptions}>View Prescription</button>}
   </div>
  </div>
 </div>
 {mode&&createPortal(<div className="fixed inset-0 z-[160] bg-slate-950/70 flex items-start justify-center p-4 pt-[max(16px,env(safe-area-inset-top))] overflow-auto" role="dialog" aria-modal="true" aria-label={mode==='checkin'?'Verify Check-in OTP':'Confirm provider completion with Check-out OTP'}>
  <form data-visit-otp-dialog className="bg-white rounded-2xl p-5 space-y-4 w-full max-w-sm" onSubmit={event=>{event.preventDefault();void act('otp')}}>
   <h2 className="font-bold">{mode==='checkin'?'Verify Check-in OTP':'Confirm My Completion OTP'}</h2>
   {mode==='checkin'&&checkinReminder&&<p className="text-sm text-amber-900 bg-amber-50 rounded p-3">{checkinReminder}</p>}
   <label className="block">Patient OTP<input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,''))} className="block border rounded p-3 w-full text-center text-xl"/></label>
   {error&&<p role="alert">{error}</p>}
   <div className="flex gap-3"><button type="button" disabled={busy} onClick={()=>setMode(null)} className="border rounded p-3">Cancel</button><button disabled={busy||disabled} className={button}>{busy?'Verifying…':'Verify OTP'}</button></div>
  </form>
 </div>,document.body)}</>;
}
