import React,{useEffect,useState} from 'react';
import {supportApi,type SupportCase} from '../api/operations';
export function SupportCasesPanel(){
 const [items,setItems]=useState<SupportCase[]>([]),[error,setError]=useState(''),[subject,setSubject]=useState(''),[receipt,setReceipt]=useState(''),[category,setCategory]=useState('BOOKING'),[busy,setBusy]=useState(false),[revision,refresh]=useState(0);
 const [timeline,setTimeline]=useState<Awaited<ReturnType<typeof supportApi.timeline>>>();
 useEffect(()=>{let active=true;supportApi.list().then(r=>{if(active)setItems(r.items)}).catch(()=>{if(active)setError('Unable to load support requests')});return()=>{active=false}},[revision]);
 return <section className="rounded-xl border bg-white p-4 space-y-3"><h2 className="text-lg font-bold">Support requests</h2>
  {error&&<p role="alert">{error}</p>}
  <form className="space-y-2" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{await supportApi.open({category,subject,receipt:receipt||undefined});setSubject('');refresh(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Unable to open request')}finally{setBusy(false)}}}>
   <label className="block">Category<select className="border rounded p-2 w-full" value={category} onChange={e=>setCategory(e.target.value)}>{['BOOKING','PAYMENT','REFUND','DOCUMENT','OTHER'].map(k=><option key={k}>{k}</option>)}</select></label>
   <label className="block">Short subject<input required maxLength={200} className="border rounded p-2 w-full" value={subject} onChange={e=>setSubject(e.target.value)}/></label>
   <label className="block">Checkout reference, if applicable<input className="border rounded p-2 w-full" value={receipt} onChange={e=>setReceipt(e.target.value)}/></label>
   <button disabled={busy} className="rounded bg-teal-800 text-white p-2">Send support request</button>
  </form>
  {items.map(item=><article className="border-t p-2" key={item.id}><p>{item.subject} · {item.status}</p><p className="text-xs break-all">{item.id}</p>
   <button className="underline" disabled={busy} onClick={async()=>{setBusy(true);try{setTimeline(await supportApi.timeline(item.id))}catch{setError('Unable to load updates')}finally{setBusy(false)}}}>View updates</button></article>)}
  {timeline&&<div className="rounded bg-slate-50 p-3"><h3 className="font-bold">{timeline.item.subject}</h3>{timeline.events.map((event,i)=><p key={i}>{event.action} · {event.note}</p>)}</div>}
 </section>;
}
