import React,{useState} from 'react';
import type {SavedCheckout} from '../../api/client';

export function SavedCheckoutList({drafts,onConfirm,onContinue,onBack,onSupport}:{
  drafts:SavedCheckout[];onConfirm:(draft:SavedCheckout)=>Promise<void>;onContinue:(draft:SavedCheckout)=>Promise<void>;
  onBack:()=>void;onSupport?:()=>void;
}){
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState('');
  return <section className="p-6 space-y-4" aria-live="polite">
    <h2 className="font-bold text-lg">Your saved checkouts</h2>
    {drafts.map(draft=><article key={draft.receipt} className="rounded-xl border p-4 space-y-2">
      <h3 className="font-semibold">{draft.patientName}</h3>
      {draft.purpose==='PACKAGE'&&<p>Three-visit care package</p>}
      <p>{draft.address}</p>
      <p>{draft.timeSlot} · {draft.assignmentMode==='MANUAL'?'Selected specialist':'Automatic assignment'}</p>
      {draft.items.map((line,index)=><p key={index}>{line.title} × {line.quantity}</p>)}
      {draft.medicalNotes && <p>{draft.medicalNotes}</p>}
      <p>₹{(draft.amount/100).toFixed(2)} · {draft.canResume?'Payment received':'Payment confirmation pending'}</p>
      <p className="break-all text-xs">Reference {draft.receipt}</p>
      {draft.orderId&&<p className="break-all text-xs">Payment transaction reference {draft.orderId}</p>}
      {draft.canResume ? <button disabled={busy!==null} className="rounded-xl bg-teal-800 text-white p-3"
        onClick={async()=>{
          setBusy(draft.receipt);setError('');
          try {await onConfirm(draft);} catch(e){setError(e instanceof Error?e.message:'Unable to confirm. Check My Bookings before retrying.');}
          finally {setBusy(null);}
        }}>{busy===draft.receipt?'Confirming…':draft.purpose==='PACKAGE'?'Confirm original paid package':'Confirm original paid visit'}</button>
         : draft.state==='READY' ? <button disabled={busy!==null} className="rounded-xl bg-teal-800 text-white p-3"
          onClick={async()=>{
            setBusy(draft.receipt);setError('');
            try{await onContinue(draft);}catch(e){setError(e instanceof Error?e.message:'Unable to reopen checkout.');}
            finally{setBusy(null);}
          }}>Continue original checkout</button>
        : <p>Return to the original checkout to complete verification, or contact support with this reference.</p>}
    </article>)}
    {error&&<p role="alert">{error}</p>}
    <div className="flex gap-4">
      <button disabled={busy!==null} onClick={onBack}>Review cart</button>
      {onSupport&&<button disabled={busy!==null} onClick={onSupport}>Contact support</button>}
    </div>
  </section>;
}
