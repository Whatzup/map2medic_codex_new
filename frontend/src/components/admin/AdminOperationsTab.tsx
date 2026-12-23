import React,{useState,useEffect} from 'react';
import {operationsApi,type SupportCase} from '../../api/operations';
export function AdminOperationsTab({token,supervisor}:{token:string;supervisor:boolean}){
 const [cases,setCases]=useState<SupportCase[]>([]),[roster,setRoster]=useState<Awaited<ReturnType<typeof operationsApi.roster>>['items']>([]),[status,setStatus]=useState<any>(),[jobs,setJobs]=useState<any[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[rev,refresh]=useState(0);
 const [selected,setSelected]=useState(''),[note,setNote]=useState(''),[operator,setOperator]=useState(''),[action,setAction]=useState('ASSIGNED');
 const [alertId,setAlertId]=useState(''),[alertAction,setAlertAction]=useState('REASSIGN'),[alertNote,setAlertNote]=useState(''),[alertOperator,setAlertOperator]=useState('');
 useEffect(()=>{let active=true;Promise.all([operationsApi.cases(token),operationsApi.roster(token),...(supervisor?[operationsApi.status(token),operationsApi.jobs(token)]:[])]).then(([c,r,s,j])=>{
  if(active){setCases(c.items);setRoster(r.items);setStatus(s);setJobs(j?.items??[]);setError('');}
 }).catch(()=>{if(active)setError('Unable to refresh operations data')});return()=>{active=false}},[token,supervisor,rev]);
 async function perform(fn:()=>Promise<unknown>){setBusy(true);setError('');try{await fn();refresh(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Update failed')}finally{setBusy(false)}}
 return <section className="space-y-4"><div className="flex justify-between"><h2 className="text-xl font-bold">Operations and support</h2><button disabled={busy} onClick={()=>refresh(n=>n+1)}>Refresh</button></div>
  {error&&<p role="alert">{error}</p>}
  {status&&<div className="grid grid-cols-2 md:grid-cols-4 gap-2">{Object.entries(status.counts??{}).map(([key,value])=><article key={key} className="rounded border bg-white p-3"><p className="text-sm">{key}</p><strong>{String(value)}</strong></article>)}</div>}
  {status&&<details><summary>Worker and database metrics</summary><pre className="overflow-auto text-xs">{JSON.stringify({workers:status.workers,telemetry:status.telemetry,jobs},null,2)}</pre></details>}
  <section className="rounded-xl border bg-white p-4"><h3 className="font-bold">Safety duty roster</h3>
   {roster.map(user=><article className="flex flex-wrap justify-between border-t p-2 gap-2" key={user.uid}><p>{user.name} · {user.available_until?new Date(user.available_until).toLocaleString():'No duty shift'} · Priority {user.priority??'—'}</p>
    {supervisor&&<div className="flex gap-3"><button disabled={busy} onClick={()=>perform(()=>operationsApi.duty(token,{uid:user.uid,hours:8,priority:1}))}>Primary, 8 hours</button>
     <button disabled={busy} onClick={()=>perform(()=>operationsApi.duty(token,{uid:user.uid,hours:8,priority:2}))}>Backup, 8 hours</button>
     <button disabled={busy} onClick={()=>perform(()=>operationsApi.duty(token,{uid:user.uid,hours:0,priority:1}))}>End duty</button></div>}</article>)}
  </section>
  <form className="rounded-xl border bg-white p-4 space-y-3" onSubmit={e=>{e.preventDefault();void perform(()=>operationsApi.changeSafety(token,Number(alertId),{action:alertAction,note:alertNote,uid:alertOperator||undefined}))}}>
   <h3 className="font-bold">Safety handover and reopening</h3>
   <p className="text-sm">The assigned operator or a supervisor can record a handover. Reopening resumes reminders for a resolved alert.</p>
   <label className="block">Alert number<input type="number" min="1" required className="border p-2" value={alertId} onChange={e=>setAlertId(e.target.value)}/></label>
   <label className="block">Action<select className="border p-2" value={alertAction} onChange={e=>setAlertAction(e.target.value)}><option value="REASSIGN">Hand over</option><option value="REOPEN">Reopen resolved alert</option></select></label>
   {alertAction==='REASSIGN'&&<label className="block">Receiving operator<select required className="border p-2" value={alertOperator} onChange={e=>setAlertOperator(e.target.value)}><option value="">Choose operator</option>{roster.map(user=><option key={user.uid} value={user.uid}>{user.name}</option>)}</select></label>}
   <label className="block">Operational note<textarea required maxLength={2000} className="border p-2 w-full" value={alertNote} onChange={e=>setAlertNote(e.target.value)}/></label>
   <button disabled={busy} className="rounded bg-teal-800 text-white p-2">Record safety update</button>
  </form>
  <section className="rounded-xl border bg-white p-4 space-y-3"><h3 className="font-bold">Support queue</h3>
   {cases.map(item=><article className="border-t p-2" key={item.id}><p>{item.subject} · {item.category} · {item.status}</p><button disabled={busy} className="underline" onClick={()=>setSelected(item.id)}>Review request</button></article>)}
   {selected&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void perform(()=>operationsApi.updateCase(token,selected,{status:action,note,assignedUid:operator||undefined}))}}>
    <p className="break-all">Request {selected}</p><label className="block">Status<select className="border p-2" value={action} onChange={e=>setAction(e.target.value)}>{['ASSIGNED','RESOLVED','CLOSED','OPEN'].map(value=><option key={value}>{value}</option>)}</select></label>
    <label className="block">Assign operator<select className="border p-2" value={operator} onChange={e=>setOperator(e.target.value)}><option value="">Keep assignment</option>{roster.map(user=><option key={user.uid} value={user.uid}>{user.name}</option>)}</select></label>
    <label className="block">Update visible to the requester<textarea required maxLength={2000} className="border p-2 w-full" value={note} onChange={e=>setNote(e.target.value)}/></label>
    <button className="rounded bg-teal-800 text-white p-2" disabled={busy}>Record update</button>
   </form>}
  </section>
 </section>;
}
