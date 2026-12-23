import React,{useState} from 'react';
import {ChevronDown,ChevronUp} from 'lucide-react';
import type {Booking} from '../types/carex';
import {VisitPrescriptions} from './VisitPrescriptions';
export function ProviderVisitCard({booking,expanded,onToggle,onViewSummary,children}:{booking:Booking;expanded:boolean;onToggle:()=>void;onViewSummary:()=>void;children?:React.ReactNode}){
 const [rxOpen,setRxOpen]=useState(false);
 const final=['completed','cancelled'].includes(booking.status);
 return <article className="rounded-2xl border border-slate-200 bg-white overflow-hidden" data-visit-card={booking.id}>
  <button type="button" className="w-full min-h-16 p-4 text-left flex gap-3 items-center justify-between hover:bg-teal-50" aria-expanded={expanded} aria-controls={'visit-content-'+booking.id} onClick={onToggle}>
   <span className="min-w-0 space-y-1"><span className="block font-bold text-sm break-words">{booking.serviceName}</span><span className="block text-xs text-slate-600 break-words">#{booking.id} · {booking.patientName} · {booking.status.replace(/_/g,' ')}</span>
    {(booking.isCompletedByProvider||booking.isCompletedByPatient)&&<span className="block text-xs text-teal-900">Provider: {booking.isCompletedByProvider?'Confirmed':'Pending'} · Patient: {booking.isCompletedByPatient?'Confirmed':'Pending'}</span>}
   </span>{expanded?<ChevronUp className="w-5 h-5 shrink-0"/>:<ChevronDown className="w-5 h-5 shrink-0"/>}
  </button>
  {expanded&&<div id={'visit-content-'+booking.id} className="border-t p-3 space-y-3">
   {final?<><p className="text-sm">{booking.status==='completed'?'Completed visit · Read-only':'Cancelled visit · Read-only record'}</p>
    <button className="min-h-11 rounded-xl border px-4 text-sm" onClick={onViewSummary}>View Visit Summary</button>
    {booking.status==='completed'&&<VisitPrescriptions bookingId={booking.id} open={rxOpen} onOpenChange={setRxOpen}/>}</>:children}
  </div>}
 </article>;
}
