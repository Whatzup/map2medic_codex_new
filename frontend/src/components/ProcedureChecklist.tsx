import React, {useState} from 'react';
import type {Booking} from '../types/carex';
import {api} from '../api/client';
import {canEditVisitVitals} from '../utils/visitPermissions';

export function ProcedureChecklist({booking,onChanged}:{booking:Booking;onChanged?:(updated:Booking)=>void}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const editable=onChanged && canEditVisitVitals(booking);
  if(!Array.isArray(booking.bookingItems)||!booking.bookingItems.length) return null;

  async function update(id:string,done:boolean) {
    if(busy||!editable)return;
    setBusy(true);
    setError('');
    try {
      const updated=await api.updateBookingItemStatus(booking.id,id,done?'In Progress':'Completed');
      onChanged?.(updated);
    } catch(e) {
      setError(e instanceof Error?e.message:'Unable to update this procedure.');
    } finally {setBusy(false);}
  }
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
    <h4 className="font-bold text-slate-900">Procedure checklist</h4>
    {booking.bookingItems.map(item=>{
      const status=String(item.status||'').toLowerCase().replace(/_/g,' ');
      const done=status==='completed';
      const id=item.id||item.serviceId;
      return <div key={id} className="flex items-center justify-between gap-3">
        <span>{item.title} × {item.quantity}</span>
        {editable && id ? <button type="button" disabled={busy} aria-pressed={done}
          className="min-h-11 rounded-xl border px-3 font-bold text-emerald-800 disabled:opacity-50"
          onClick={()=>void update(id,done)}>{done?'✓ Completed':'Mark Complete'}</button>
          : <span className="capitalize">{status||'Not recorded'}{item.completionSource==='visit_closure'?' (at visit closure)':''}</span>}
      </div>;
    })}
    {error&&<p role="alert" className="text-red-700">{error}</p>}
  </section>;
}
