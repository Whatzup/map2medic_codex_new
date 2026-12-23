import React,{useEffect,useState} from 'react';
import {api} from '../../api/client';
export function SavedVisitsBanner({onOpen}:{onOpen:()=>void}){
  const [count,setCount]=useState(0);
  useEffect(()=>{
    let active=true;
    const load=()=>{void api.savedCheckouts().then(data=>{if(active)setCount(data.drafts.length)}).catch(()=>{});};
    load(); window.addEventListener('focus',load);
    return ()=>{active=false;window.removeEventListener('focus',load)};
  },[]);
  if(!count)return null;
  return <aside className="m-3 rounded-xl bg-teal-50 border border-teal-200 p-4">
    <p>You have {count===1?'a saved visit':`${count} saved visits`} awaiting confirmation.</p>
    <button className="font-semibold underline" onClick={onOpen}>Review saved visits</button>
  </aside>;
}
