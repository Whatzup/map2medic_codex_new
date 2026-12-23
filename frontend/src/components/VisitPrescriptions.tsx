import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {API_ROOT,getAuthToken,requestJson} from '../api/transport';

type Prescription={id:string;fileName:string;fileUrl:string};
export function VisitPrescriptions({bookingId,open,onOpenChange}:{bookingId:string;open:boolean;onOpenChange:(open:boolean)=>void}){
 const [items,setItems]=useState<Prescription[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,reload]=useState(0);
 const [selected,setSelected]=useState<string|null>(null),[document,setDocument]=useState<{url:string;type:string}>(),[fileError,setFileError]=useState(''),[fileRevision,retryFile]=useState(0),[zoom,setZoom]=useState(1);
 const closeRef=useRef<HTMLButtonElement>(null),modalRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open)return;
  const abort=new AbortController();setLoading(true);setError('');setItems([]);
  requestJson<{items:Prescription[]}>('/bookings/'+encodeURIComponent(bookingId)+'/prescriptions',{noCache:true,signal:abort.signal})
   .then(result=>{if(!Array.isArray(result?.items))throw Error('The server returned an invalid prescription list. Please retry.');if(!abort.signal.aborted)setItems(result.items)})
   .catch(error=>{if(!abort.signal.aborted)setError(error instanceof Error?error.message:'Unable to load prescriptions')})
   .finally(()=>{if(!abort.signal.aborted)setLoading(false)});
  return()=>abort.abort();
 },[bookingId,revision,open]);
 useEffect(()=>{setSelected(null)},[open,bookingId]);
 useEffect(()=>{
  if(!open)return;
  const previous=window.document.activeElement as HTMLElement|null;
  const overflow=window.document.body.style.overflow;window.document.body.style.overflow='hidden';closeRef.current?.focus();
  const escape=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onOpenChange(false);}
   if(event.key==='Tab'){
    const controls=modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],iframe');
    if(controls?.length){const first=controls[0],last=controls[controls.length-1];if(event.shiftKey&&window.document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&window.document.activeElement===last){event.preventDefault();first.focus()}}
   }
  };
  window.addEventListener('keydown',escape,true);
  return()=>{window.document.body.style.overflow=overflow;window.removeEventListener('keydown',escape,true);previous?.focus()};
 },[open,onOpenChange]);
 useEffect(()=>{
  setDocument(undefined);setFileError('');setZoom(1);
  if(!open||!selected)return;
  const abort=new AbortController();let objectUrl:string|undefined;
  (async()=>{
   const token=getAuthToken();
   const response=await fetch(API_ROOT+'/bookings/'+encodeURIComponent(bookingId)+'/prescriptions/'+encodeURIComponent(selected)+'/file',{
    credentials:'include',cache:'no-store',signal:abort.signal,headers:{'X-Requested-With':'XMLHttpRequest',...(token?{Authorization:'Bearer '+token}:{})}});
   if(!response.ok){const data=await response.json().catch(()=>null);throw Error(data?.error||'Unable to load the prescription file');}
   const type=(response.headers.get('Content-Type')||'').split(';')[0];
   if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(type))throw Error('The prescription file type is unsupported');
   const blob=await response.blob();if(!blob.size)throw Error('The prescription file is empty');
   if(abort.signal.aborted)return;
   objectUrl=URL.createObjectURL(blob);setDocument({url:objectUrl,type});
  })().catch(error=>{if(!abort.signal.aborted)setFileError(error instanceof Error?error.message:'Unable to display prescription')});
  return()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)};
 },[bookingId,open,selected,fileRevision]);
 const list=<>{loading?<p role="status">Loading prescriptions…</p>:error?<div role="alert"><p>{error}</p><button onClick={()=>reload(n=>n+1)} className="underline p-2">Retry prescriptions</button></div>:!items.length?<p>No prescription was uploaded for this visit.</p>:<>
  <p>{items.length} uploaded prescription{items.length===1?'':'s'}</p>
  {items.map(item=><button key={item.id} onClick={()=>{onOpenChange(true);setSelected(item.id)}} className="block underline text-teal-900 p-2 text-left">View Prescription · {item.fileName}</button>)}
 </>}</>;
 if(!open)return null;
 return createPortal(<div ref={modalRef} className="fixed inset-0 z-[150] bg-slate-950/90 flex flex-col" role="dialog" aria-modal="true" aria-label="Prescription viewer" data-testid="visit-prescriptions-page">
   <header className="shrink-0 bg-white p-3 flex justify-between gap-2 items-center"><h2 className="font-bold">{items.find(item=>item.id===selected)?.fileName||'Visit prescriptions'}</h2>
    <button ref={closeRef} className="min-h-11 px-4 border rounded-lg" onClick={()=>onOpenChange(false)}>Close prescription</button></header>
   <div className="flex-1 min-h-0 overflow-auto p-3 bg-slate-100">
    {!selected?list:fileError?<div role="alert" className="p-4 bg-white rounded"><p>{fileError}</p><button className="underline p-2" onClick={()=>retryFile(n=>n+1)}>Retry file</button></div>:!document?<p role="status">Loading prescription file…</p>:document.type==='application/pdf'?
     <iframe src={document.url} title="Uploaded prescription PDF" className="w-full h-full min-h-80 bg-white" onError={()=>setFileError('The PDF could not be displayed. Retry loading the file.')}/>:
     <img src={document.url} alt={items.find(item=>item.id===selected)?.fileName||'Uploaded prescription'} style={{transform:'scale('+zoom+')',transformOrigin:'top center'}} className="max-w-full mx-auto object-contain" onError={()=>setFileError('The prescription image could not be displayed. Retry loading the file.')}/>}
   </div>
   <footer className="shrink-0 bg-white flex gap-3 items-center p-3" style={{paddingBottom:'max(12px, env(safe-area-inset-bottom))'}}>
    <button className="min-h-11 border rounded px-3" onClick={()=>setSelected(null)}>Back to prescriptions</button>
    {document&&document.type!=='application/pdf'&&<><button aria-label="Zoom out prescription" onClick={()=>setZoom(z=>Math.max(.5,z-.25))}>−</button><button aria-label="Zoom in prescription" onClick={()=>setZoom(z=>Math.min(3,z+.25))}>+</button></>}
    {document&&<a className="underline p-2" download={items.find(item=>item.id===selected)?.fileName} href={document.url}>Download file</a>}
   </footer>
  </div>,window.document.body);
}
