import React,{useEffect,useState} from 'react';
import {adminApi,type FinanceException,type FinanceAction,type FinanceActionRequest} from '../../api/client';
import type {CheckoutRefund} from '../../api/finance';

const rupees=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
type Mode='unlinked'|'refund'|'remittance'|'order';
export function AdminFinanceTab({token,refreshSignal}:{token:string;refreshSignal:number}){
  const [items,setItems]=useState<FinanceException[]>([]);
  const [actions,setActions]=useState<FinanceAction[]>([]);
  const [checkoutRefunds,setCheckoutRefunds]=useState<CheckoutRefund[]>([]);
  const [refundCursor,setRefundCursor]=useState('');
  const [nextRefund,setNextRefund]=useState<string|null>(null);
  const [cursor,setCursor]=useState('');
  const [actionCursor,setActionCursor]=useState('');
  const [next,setNext]=useState<string|null>(null);
  const [nextAction,setNextAction]=useState<string|null>(null);
  const [revision,refresh]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [mode,setMode]=useState<Mode>('refund');
  const [bookingId,setBookingId]=useState('');
  const [amount,setAmount]=useState('');
  const [reason,setReason]=useState('');
  const [reference,setReference]=useState<string>(()=>crypto.randomUUID());
  const [receipt,setReceipt]=useState('');
  const [orderId,setOrderId]=useState('');
  const [refundId,setRefundId]=useState('');
  const [received,setReceived]=useState(false);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState('');
  const [submitted,setSubmitted]=useState(false);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError('');
    Promise.all([adminApi.financeExceptions(token,cursor),adminApi.financeActions(token,actionCursor),adminApi.checkoutRefunds(token,refundCursor)]).then(([data,history,refunds])=>{
      if(current){setItems(data.items);setNext(data.nextCursor);setActions(history.items);setNextAction(history.nextCursor);setCheckoutRefunds(refunds.items);setNextRefund(refunds.nextCursor);}
    }).catch(()=>{if(current)setError('Unable to refresh finance records. Retry before taking action.');})
      .finally(()=>{if(current)setLoading(false)});
    return()=>{current=false};
  },[token,cursor,actionCursor,refundCursor,refreshSignal,revision]);
  function prepareCheckoutRefund(action:CheckoutRefund){
    prepare();setMode('unlinked');setReceipt(action.receipt);setReference(action.reference_id);
    setAmount((action.amount_paise/100).toFixed(2));setReason(action.reason);
    setRefundId(action.gateway_ref??'');setSubmitted(true);
  }
  function prepare(row?:FinanceException,action?:FinanceAction){
    setSubmitted(false);setResult('');setError('');setReceived(false);setRefundId('');
    setReference(action?.reference_id??crypto.randomUUID());
    setBookingId(action?.booking_id??row?.booking_id??'');
    setAmount(action? (action.amount_paise/100).toFixed(2):'');
    setReason(action?.reason??'');
    setReceipt(row?.receipt??'');setOrderId(row?.gateway_order??'');
    if(action) {
      setMode(action.kind==='REFUND'?'refund':'remittance');
      setSubmitted(true);setReceived(action.kind==='REMITTANCE');setRefundId(action.gateway_ref??'');
    } else setMode(row?.reason==='uncertain_order'?'order':row&&!row.booking_id?'unlinked':'refund');
  }
  const textInput='rounded-lg border border-slate-300 bg-white p-2 w-full disabled:bg-slate-100';
  async function submit(event:React.FormEvent){
    event.preventDefault();if(busy)return;
    setError('');setResult('');
    if(mode!=='order' && (!/^\d+(\.\d{1,2})?$/.test(amount)||Number(amount)<=0)){
      setError('Enter a positive amount with at most two decimal places.');return;
    }
    setBusy(true);setSubmitted(true);
    try{
      let response:{state?:string;refundId?:string};
      if(mode==='order') {
        await adminApi.reconcileOrder(token,{receipt,orderId});response={state:'Order verified'};
      } else {
        const payload:FinanceActionRequest={bookingId,amountPaise:Math.round(Number(amount)*100),reference,reason};
        response=mode==='unlinked'?await adminApi.refundCheckout(token,{receipt,amountPaise:payload.amountPaise,reference,reason,...(refundId?{refundId}:{})}):mode==='refund' ? await adminApi.refundPayment(token,{...payload,...(refundId?{refundId}:{})})
          : await adminApi.recordRemittance(token,{...payload,platformReceived:received});
      }
      setResult(response.state??'Request recorded');
      if(response.refundId)setRefundId(response.refundId);
      refresh(n=>n+1);
    }catch(e){setError(e instanceof Error?e.message:'Outcome unconfirmed. Keep this reference and check history before retrying.');}
    finally{setBusy(false);}
  }
  return <section className="space-y-5">
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold">Finance reconciliation</h2>
      <button disabled={busy||loading} onClick={()=>refresh(n=>n+1)} className="rounded-lg border p-2">Refresh records</button>
    </header>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{error}</p>}
    <p className="text-sm">Mock payments use simulated local refunds. External refunds stay disabled in mock mode. Check uncertain submissions using the original reference.</p>
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-sm"><caption className="text-left p-3 font-semibold">Checkout exceptions</caption>
        <thead><tr>{['Reference','Booking','Amount paid','Issue','Action'].map(label=><th key={label} className="p-3 text-left">{label}</th>)}</tr></thead>
        <tbody>{items.map(row=><tr key={row.receipt} className="border-t">
          <td className="p-3 break-all">{row.receipt}</td><td className="p-3">{row.booking_id||'Unlinked'}</td>
          <td className="p-3">{row.payment_id?rupees(row.amount_paise):'Unconfirmed'}</td><td className="p-3">{row.reason.replaceAll('_',' ')}</td>
          <td className="p-3"><button disabled={busy} onClick={()=>prepare(row)} className="underline">Review</button></td>
        </tr>)}</tbody>
      </table>
      {!loading&&!items.length&&<p className="p-3">No checkout exceptions on this page.</p>}
      <div className="flex gap-3 p-3">
        <button disabled={loading||busy||!cursor} onClick={()=>setCursor('')}>First page</button>
        <button disabled={loading||busy||!next} onClick={()=>setCursor(next!)}>Next exceptions</button>
      </div>
    </div>
    <form onSubmit={submit} className="rounded-xl border bg-white p-4 space-y-3">
      <h3 className="font-semibold">Review financial action</h3>
      <label className="block">Action<select className={textInput} value={mode} disabled={submitted||busy}
        onChange={e=>setMode(e.target.value as Mode)}>
        <option value="unlinked">Refund unlinked capture</option><option value="refund">Refund or check refund</option><option value="remittance">Record platform remittance</option>
        <option value="order">Recover original order</option>
      </select></label>
      {mode==='order'?<>
        <label className="block">Checkout receipt<input required className={textInput} value={receipt} disabled={busy||submitted} onChange={e=>setReceipt(e.target.value)}/></label>
        <label className="block">Verified gateway order ID<input required className={textInput} value={orderId} disabled={busy||submitted} onChange={e=>setOrderId(e.target.value)}/></label>
      </>:<>
        <label className="block">{mode==='unlinked'?'Checkout receipt':'Booking ID'}<input required className={textInput} value={mode==='unlinked'?receipt:bookingId} disabled={busy||submitted} onChange={e=>mode==='unlinked'?setReceipt(e.target.value):setBookingId(e.target.value)}/></label>
        <label className="block">Amount in rupees<input required inputMode="decimal" className={textInput} value={amount} disabled={busy||submitted} onChange={e=>setAmount(e.target.value)}/></label>
        <label className="block">Reason<input required maxLength={255} className={textInput} value={reason} disabled={busy||submitted} onChange={e=>setReason(e.target.value)}/></label>
        <p className="break-all text-xs">Action reference {reference}</p>
        {(mode==='refund'||mode==='unlinked')&&<label className="block">Refund ID for checking an existing request<input className={textInput} value={refundId} disabled={busy} onChange={e=>setRefundId(e.target.value)}/></label>}
        {mode==='remittance'&&<label className="flex gap-2"><input type="checkbox" required checked={received} disabled={busy||submitted} onChange={e=>setReceived(e.target.checked)}/>I verified that the platform received this money.</label>}
      </>}
      <div className="flex gap-3">
        <button disabled={busy||loading} className="rounded-lg bg-teal-800 p-3 text-white">{busy?'Checking…':submitted?'Check original request':'Submit reviewed action'}</button>
        <button disabled={busy} type="button" onClick={()=>prepare()} className="rounded-lg border p-3">Start another action</button>
      </div>
      {result&&<p role="status">{result}</p>}
    </form>
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-sm"><caption className="text-left p-3 font-semibold">Unlinked capture and package refund history</caption>
        <thead><tr>{['Reference','Receipt','Amount','State','Action'].map(label=><th className="p-3 text-left" key={label}>{label}</th>)}</tr></thead>
        <tbody>{checkoutRefunds.map(action=><tr key={action.reference_id} className="border-t">
          <td className="p-3 break-all">{action.reference_id}</td><td className="p-3 break-all">{action.receipt}</td>
          <td className="p-3">{rupees(action.amount_paise)}</td><td className="p-3">{action.state}</td>
          <td className="p-3"><button disabled={busy} onClick={()=>prepareCheckoutRefund(action)} className="underline">Check original checkout refund</button></td>
        </tr>)}</tbody>
      </table>
      <div className="flex gap-3 p-3">
        <button disabled={busy||loading||!refundCursor} onClick={()=>setRefundCursor('')}>First checkout refund page</button>
        <button disabled={busy||loading||!nextRefund} onClick={()=>setRefundCursor(nextRefund!)}>Next checkout refunds</button>
      </div>
    </div>
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full text-sm"><caption className="text-left p-3 font-semibold">Financial action history</caption>
        <thead><tr>{['Reference','Booking','Type','Amount','State','Action'].map(label=><th className="p-3 text-left" key={label}>{label}</th>)}</tr></thead>
        <tbody>{actions.map(action=><tr key={action.reference_id} className="border-t">
          <td className="p-3 break-all">{action.reference_id}</td><td className="p-3">{action.booking_id}</td><td className="p-3">{action.kind}</td>
          <td className="p-3">{rupees(action.amount_paise)}</td><td className="p-3">{action.state}</td>
          <td className="p-3"><button disabled={busy} onClick={()=>prepare(undefined,action)} className="underline">Check original action</button></td>
        </tr>)}</tbody>
      </table>
      <div className="flex gap-3 p-3">
        <button disabled={busy||loading||!actionCursor} onClick={()=>setActionCursor('')}>First history page</button>
        <button disabled={busy||loading||!nextAction} onClick={()=>setActionCursor(nextAction!)}>Next history</button>
      </div>
    </div>
  </section>;
}
