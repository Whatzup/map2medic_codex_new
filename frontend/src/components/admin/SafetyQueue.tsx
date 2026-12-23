import React, {useEffect, useState} from 'react';
import {adminApi, type SafetyAlert} from '../../api/client';

export function SafetyQueue({token}:{token:string}) {
  const [items,setItems]=useState<SafetyAlert[]>([]);
  const [offline,setOffline]=useState(false);
  const [busy,setBusy]=useState<number|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,refresh]=useState(0);
  const [notes,setNotes]=useState<Record<number,string>>({});
  useEffect(()=>{
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    async function load(){
      try {
        const data=await adminApi.openAlerts(token);
        if(live){setItems(data.items);setOffline(false);}
      } catch {if(live) setOffline(true);}
      finally {if(live) timer=setTimeout(load,10000);}
    }
    void load();
    return ()=>{live=false;clearTimeout(timer);};
  },[token,revision]);
  async function update(item:SafetyAlert){
    const id=item.id;
    const resolving=item.status==='ACKNOWLEDGED';
    if(resolving && !window.confirm('Has the response to alert #'+id+' been completed?')) return;
    setBusy(id);setFailed(false);
    try {
      if(resolving) {
        await adminApi.resolveAlert(token,id,notes[id]);
        setItems(prev=>prev.filter(item=>item.id!==id));
      } else await adminApi.acknowledgeAlert(token,id);
    } catch {setFailed(true);}
    finally {setBusy(null);refresh(n=>n+1);}
  }
  if(!offline&&!items.length&&!failed) return null;
  return <section className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-slate-900" aria-live="polite">
    <h2 className="font-bold">Safety alerts</h2>
    {offline && <p role="alert">Unable to refresh alerts. Retrying in 10 seconds.</p>}
    {failed && <p role="alert">Update could not be confirmed. Check the updated queue.</p>}
    <div className="max-h-72 overflow-auto">
    {items.map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-red-200 py-3 text-sm">
      <div>
        <strong>{item.escalation_type==='LONE_WORKER_SOS'?'Clinician SOS':'Doctor requested'} #{item.id} · {item.severity}</strong>
        <p>{item.status} · Visit {item.booking_id} · Provider {item.provider_id}</p>
        <p>{item.latitude!=null && item.longitude!=null ? 'GPS '+item.latitude+', '+item.longitude : 'GPS unavailable'}</p>
      </div>
      {item.status==='ACKNOWLEDGED'&&item.canResolve&&<label>Closure note<textarea aria-label={'Closure note for alert '+item.id} maxLength={2000} value={notes[item.id]??''} onChange={event=>setNotes(prev=>({...prev,[item.id]:event.target.value}))} className="block border rounded bg-white p-2"/></label>}
      <button disabled={busy!==null || (item.status==='ACKNOWLEDGED' && (!item.canResolve||!notes[item.id]?.trim()))} className="rounded-lg bg-red-800 px-4 py-2 font-semibold text-white disabled:opacity-60"
        onClick={()=>void update(item)}>{busy===item.id?'Saving…':item.status==='OPEN'?'Acknowledge':item.canResolve?'Mark resolved':'Assigned to another operator'}</button>
    </article>)}
    </div>
  </section>;
}
