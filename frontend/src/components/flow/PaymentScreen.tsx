import React, { useState } from 'react';
import {
  ChevronLeft,
  ShieldCheck,
  Lock,
  CreditCard,
  Smartphone,
  Building2,
  Banknote,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
  Loader2,
  Wallet
} from 'lucide-react';
import {SavedCheckoutList} from './SavedCheckoutList';
import { HeaderBar } from './HeaderBar';
import { api,type SavedCheckout } from '../../api/client';
import {ApiError,isServiceUnavailableError} from '../../api/transport';
import { PaymentMethod } from '../../types/carex';
import { FlowCartItem } from '../../types/flowTypes';

interface PaymentScreenProps {
  purchaseType?:'PACKAGE';quotedSubtotal?:number;
  bookingDraft?:Record<string,unknown>;
  items?: unknown[];
  prescriptionIds?: string[];
  rxPrescriptionId?: string;
  familyMemberId?: string;
  cartItems: FlowCartItem[];
  totalAmount: number;
  deliveryAddress?: string;
  initialMethod?: PaymentMethod;
  initialGateway?: 'razorpay' | null;
  onBackToCart: () => void;
  onPaymentSuccess: (method: PaymentMethod, details: any) => Promise<void>;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
}

type PendingPayment={purpose?:'PACKAGE'|'VISIT';receipt:string;method:PaymentMethod;orderId:string;paymentId:string;signature:string;mock?:boolean;resumeSaved?:boolean};
function MockNotice(){return <p role="status" className="rounded-lg bg-amber-50 text-amber-950 border border-amber-300 p-3">Mock gateway · Testing mode. No money is transferred.</p>}

export const PaymentScreen: React.FC<PaymentScreenProps> = ({
  purchaseType,quotedSubtotal,bookingDraft,cartItems, items, prescriptionIds, rxPrescriptionId, familyMemberId,
  totalAmount,
  deliveryAddress,
  initialMethod,
  initialGateway = null,
  onBackToCart,
  onPaymentSuccess,
  onAddressClick,
  onCallSupportClick
}) => {
  const [selectedGateway, setSelectedGateway] = useState<'razorpay' | null>(initialGateway);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(initialMethod || 'upi');

  const [pending, setPending] = useState<PendingPayment | null>(null);
  const [hosted,setHosted] = useState<{purpose?:'PACKAGE'|'VISIT';fields:Record<string,string>;receipt:string;orderId:string;method:PaymentMethod}>();
  const [mockCheckout,setMockCheckout]=useState<{purpose?:'PACKAGE'|'VISIT';receipt:string;orderId:string;method:PaymentMethod;amount:number;resumeSaved:boolean}>();
  const [packageComplete,setPackageComplete]=useState(false);
  const [receipt,setReceipt] = useState(()=>crypto.randomUUID());

  const [isProcessing, setIsProcessing] = useState(false);
  const [isPaymentConfirmed, setIsPaymentConfirmed] = useState(false);
  const [confirmedDetails, setConfirmedDetails] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const subTotal = quotedSubtotal ?? cartItems.reduce((acc, i) => acc + i.service.price * i.quantity, 0);
  const convenienceFee = cartItems.length > 0 ? 30 : 0;

  const snapshot = JSON.stringify({purchaseType,bookingDraft,prescriptionIds,rxPrescriptionId,familyMemberId,
    amount:Math.round(totalAmount*100),
    items:items ?? cartItems.map(i=>({serviceId:i.service.id,quantity:i.quantity}))});
  const [attempt,recheck] = useState(0);
  const [check,setCheck] = useState<{
    snapshot:string; attempt:number; error?:string; saved?:Awaited<ReturnType<typeof api.savedCheckouts>>; result?:Awaited<ReturnType<typeof api.pendingCheckout>>;
  }>();
  React.useEffect(() => {
    let current = true;
    api.savedCheckouts().then(async saved=>{
      const result=saved.drafts.length ? undefined : await api.pendingCheckout(JSON.parse(snapshot));
      if(current) setCheck({snapshot,attempt,result,saved});
    }).catch(error=>{
      const message=error instanceof ApiError&&error.status===401?'Your sign-in has expired. Sign in again, then reopen checkout.':
        error instanceof ApiError&&error.status===404?'The payment recovery endpoint is unavailable. Restart the local backend with the latest code, or contact support if this is a hosted site.':
        isServiceUnavailableError(error)?'The booking database is unavailable. Retry after the service is restored.':
        error instanceof ApiError&&error.status===403?'Your account cannot access patient checkout. Sign in with your patient account.':
        'Check your connection and try again.';
      if(current) setCheck({snapshot,attempt,error:message});
    });
    return () => { current=false; };
  },[snapshot,attempt]);

  const isMock=check?.saved?.gateway==='mock'||Boolean(mockCheckout)||Boolean(pending?.mock);
  async function finishPayment(payment:PendingPayment){
    if(payment.purpose==='PACKAGE'){await api.purchasePackage(payment.receipt);setPackageComplete(true);setIsProcessing(false);return;}
    const details={receipt:payment.receipt,orderId:payment.orderId,transactionId:payment.paymentId,
      gateway:payment.mock?'Mock gateway':'Online test',mock:Boolean(payment.mock),resumeSaved:payment.resumeSaved??Boolean(bookingDraft)};
    await onPaymentSuccess(payment.method,details);
    setConfirmedDetails(details);setIsPaymentConfirmed(true);setIsProcessing(false);
  }
  async function simulate(outcome:'success'|'decline'|'cancel'){
    if(!mockCheckout||isProcessing)return;
    setIsProcessing(true);setErrorMsg('');
    try{
      const result=await api.confirmCheckout({orderId:mockCheckout.orderId,mockOutcome:outcome});
      if(!result.success){
        setErrorMsg(outcome==='decline'?'Mock payment declined. No booking was created.':'Mock payment cancelled. No booking was created.');
        if(outcome==='cancel'){setMockCheckout(undefined);setReceipt(crypto.randomUUID());recheck(n=>n+1);}
        return;
      }
      if(!result.paymentId?.startsWith('pay_mock_'))throw new Error('Mock payment reference is missing');
      const payment:PendingPayment={...mockCheckout,mock:true,paymentId:result.paymentId,signature:''};
      setPending(payment);setMockCheckout(undefined);await finishPayment(payment);
    }catch(error){setErrorMsg(error instanceof Error?error.message:'Unable to confirm the mock payment. Check My Bookings before retrying.');}
    finally{setIsProcessing(false);}
  }

  const handlePayNow = async (saved?:SavedCheckout) => {
    if (isProcessing) return;
    setErrorMsg('');
    setIsProcessing(true);
    try {
      let payment = pending;
      if (!payment) {
        if (!saved && selectedMethod === 'cash') {
          if(purchaseType==='PACKAGE')throw new Error('Choose online payment for a prepaid package');
          await onPaymentSuccess('cash', {method:'cash',receipt});
          return;
        }
        const original=saved?.bookingDraft;
        const order = await api.checkoutOrder(original ? {
          purchaseType:saved!.purpose==='PACKAGE'?'PACKAGE':undefined,receipt:saved!.receipt,method:saved!.method,amount:saved!.amount,items:saved!.items,
          familyMemberId:original.familyMemberId,prescriptionIds:original.prescriptionIds,bookingDraft:original,
        } : {...JSON.parse(snapshot),receipt,method:selectedMethod});
        const method=saved?.method ?? selectedMethod;
        if(order.mock){setMockCheckout({purpose:order.purpose,receipt:order.receipt,orderId:order.orderId,method,amount:order.amount,resumeSaved:Boolean(original||bookingDraft)});setIsProcessing(false);return;}
        if (order.payu) {
          setHosted({purpose:order.purpose,fields:order.payu,receipt:order.receipt,orderId:order.orderId,method});
          setIsProcessing(false);
          return;
        }
        if (!(window as any).Razorpay) await new Promise<void>((resolve,reject)=>{
          const script=document.createElement('script');
          script.src='https://checkout.razorpay.com/v1/checkout.js';
          script.onload=()=>resolve();
          script.onerror=()=>reject(new Error('Cannot load secure checkout.'));
          document.head.appendChild(script);
        });
        const result=await new Promise<any>((resolve,reject)=>{
          const checkout=new (window as any).Razorpay({
            key:order.key,order_id:order.orderId,amount:order.amount,currency:'INR',
            name:'Map2Medic test',handler:resolve,
            modal:{ondismiss:()=>reject(new Error('Checkout closed.'))}
          });
          checkout.open();
        });
        payment = {purpose:order.purpose,receipt:order.receipt,method, orderId:order.orderId,paymentId:result.razorpay_payment_id,signature:result.razorpay_signature,resumeSaved:Boolean(original||bookingDraft)};
        setPending(payment);
      }
      const verified = await api.confirmCheckout({orderId:payment.orderId,paymentId:payment.paymentId,signature:payment.signature});
      if (!verified.success) throw new Error('Payment not confirmed');
      await finishPayment(payment);
    } catch (err: any) {
      setIsPaymentConfirmed(false);
      setIsProcessing(false);
      setErrorMsg(err.message || 'Payment transaction failed. Please try again.');
      if(saved)throw err;
    }
  };

  if(packageComplete)return <section className="p-6 space-y-3">{isMock&&<MockNotice/>}<h2 className="font-bold">Care package confirmed</h2><p>Your three visit credits are available in your profile.</p><button onClick={onBackToCart}>Return to profile</button></section>;

  if(mockCheckout)return <section className="p-6 space-y-4">
    <MockNotice/><h2 className="font-bold">Mock checkout · ₹{(mockCheckout.amount/100).toFixed(2)}</h2>
    <p className="break-all">Transaction reference {mockCheckout.orderId}</p>
    <div className="flex flex-wrap gap-3">
      <button disabled={isProcessing} className="rounded-lg bg-teal-800 text-white p-3" onClick={()=>void simulate('success')}>Simulate successful payment</button>
      <button disabled={isProcessing} className="rounded-lg border p-3" onClick={()=>void simulate('decline')}>Simulate declined payment</button>
      <button disabled={isProcessing} className="rounded-lg border p-3" onClick={()=>void simulate('cancel')}>Simulate cancelled payment</button>
    </div>
    {errorMsg&&<p role="alert">{errorMsg}</p>}
    <button disabled={isProcessing} onClick={onBackToCart}>Back to cart</button>
  </section>;

  if(hosted) return <section className="p-6 space-y-4">
    <h2 className="font-bold">PayU sandbox · ₹{hosted.fields.amount}</h2>
    <p className="text-sm break-all">Transaction reference {hosted.orderId}</p>
    <p>Use test details only. Return here after checkout to verify your payment.</p>
    <form action="https://test.payu.in/_payment" method="post" target="_blank" rel="noopener">
      {Object.entries(hosted.fields).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
      <button className="p-3 rounded-xl bg-teal-800 text-white" disabled={isProcessing}>Open PayU test checkout</button>
    </form>
    <button disabled={isProcessing} onClick={async()=>{
      setIsProcessing(true);
      try {
        const verified=await api.confirmCheckout({orderId:hosted.orderId});
        if(!verified.success) throw new Error('Payment is not verified yet.');
        if(hosted.purpose==='PACKAGE'){await api.purchasePackage(hosted.receipt);setPackageComplete(true);return;}
        await onPaymentSuccess(hosted.method,{receipt:hosted.receipt,orderId:hosted.orderId,resumeSaved:Boolean(bookingDraft)});
      } catch(e) {setErrorMsg(e instanceof Error?e.message:'Check payment status before retrying.');}
      finally {setIsProcessing(false);}
    }}>Check payment and confirm visit</button>
    {errorMsg && <p role="alert">{errorMsg}</p>}
    <button disabled={isProcessing} onClick={onBackToCart}>Back to cart</button>
  </section>;

  if (pending && !isPaymentConfirmed) return (
    <section className="p-6 space-y-4" aria-live="polite">
      {isMock&&<MockNotice/>}<h2 className="font-bold">Confirming your booking</h2>
      <p>Payment reference {pending.paymentId}. Do not pay again. If this remains unresolved, share this reference with support.</p>
      {errorMsg && <p role="alert">{errorMsg}</p>}
      <button className="rounded-xl bg-teal-800 text-white p-3" disabled={isProcessing} onClick={()=>void handlePayNow()}>
        {isProcessing ? 'Checking…' : 'Retry confirmation'}
      </button>
    </section>
  );

  if (!check || check.snapshot!==snapshot || check.attempt!==attempt)
    return <p role="status" className="p-6">Checking for previous payments…</p>;

  if(check.saved?.drafts.length) return <>{isMock&&<MockNotice/>}<SavedCheckoutList drafts={check.saved.drafts}
    onBack={onBackToCart} onSupport={onCallSupportClick}
    onContinue={draft=>handlePayNow(draft)}
    onConfirm={async draft=>{if(draft.purpose==='PACKAGE'){await api.purchasePackage(draft.receipt);setPackageComplete(true);}else await onPaymentSuccess(draft.method,{receipt:draft.receipt,orderId:draft.orderId,resumeSaved:true})}}/></>;

  const recovery = check.result?.pending;
  const others = check.result?.captures?.filter(item=>item.receipt!==recovery?.receipt) ?? [];
  if (!check.result || recovery) return (
    <section className="p-6 space-y-4" aria-live="polite">
      <h2 className="font-bold">{recovery ? 'Payment received' : 'Unable to check previous payments'}</h2>
      {recovery && <p>₹{(recovery.amount/100).toFixed(2)} · Reference {recovery.receipt}</p>}
      {others.length>0 && <section>
        <p>Additional payments awaiting review. Contact support before making another payment.</p>
        {others.map(item=><p key={item.receipt}>₹{(item.amount/100).toFixed(2)} · {item.receipt}</p>)}
      </section>}
      {recovery?.resumable && recovery.method ? <>
        <p>Confirm this visit at {deliveryAddress || 'your selected address'}. You won’t be charged again.</p>
        <button className="rounded-xl bg-teal-800 text-white p-3" disabled={isProcessing}
          onClick={async ()=>{
            if(!recovery.method || isProcessing) return;
            setIsProcessing(true);
            setErrorMsg('');
            try {
              await onPaymentSuccess(recovery.method,{receipt:recovery.receipt,orderId:recovery.orderId});
            } catch {
              setErrorMsg('Check My Bookings before retrying. Contact support if the visit is missing.');
            } finally { setIsProcessing(false); }
          }}>Confirm paid booking</button>
      </> : <p role={recovery?undefined:'alert'}>{recovery ? 'We could not match this payment to your current visit. Review your cart or contact support with the reference above.' : check.error||'Check your connection and try again.'} Do not pay again.</p>}
      {errorMsg && <p role="alert">{errorMsg}</p>}
      <div className="flex gap-4">
        <button disabled={isProcessing} onClick={()=>recheck(n=>n+1)}>Check again</button>
        <button disabled={isProcessing} onClick={onBackToCart}>Review cart</button>
        {onCallSupportClick && <button disabled={isProcessing} onClick={onCallSupportClick}>Contact support</button>}
      </div>
    </section>
  );

  if (isPaymentConfirmed) {
    return (
      <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left min-h-screen">
        <HeaderBar
          currentAddress={deliveryAddress}
          onAddressClick={undefined}
          onCallSupportClick={onCallSupportClick}
        />

        {/* Title Bar */}
        <div className="px-3 sm:px-5 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-xs min-h-[40px]">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 stroke-[2.5]" />
            <span>{selectedMethod === 'cash' ? 'Booking Confirmed' : 'Payment Confirmed'}</span>
          </div>

          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />
            Connecting Specialist
          </span>
        </div>

        {/* Confirmation & Dispatch Status Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-8 max-w-lg mx-auto w-full flex flex-col items-center justify-center text-center">
          {/* Animated Success Badge */}
          <div className="relative mb-5">
            <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center border-4 border-emerald-500 shadow-lg shadow-emerald-500/20">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 stroke-[2.5]" />
            </div>
            <div className="absolute -inset-1 rounded-full border-2 border-emerald-400/40 animate-ping pointer-events-none" />
          </div>

          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {selectedMethod === 'cash' ? 'Visit Request Confirmed!' : isMock?'Mock payment successful':'Payment Successful!'}
          </h2>

          <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 bg-emerald-50 border border-emerald-200 rounded-full text-emerald-800 font-bold text-sm">
            <span>₹{totalAmount.toLocaleString('en-IN')}</span>
            <span className="text-emerald-400">•</span>
            <span className="text-xs uppercase tracking-wider font-semibold">
              {selectedMethod === 'cash' ? 'Pay on Visit' : (confirmedDetails?.gateway || 'Online Verified')}
            </span>
          </div>

          {confirmedDetails?.transactionId && (
            <p className="text-[11px] font-mono text-slate-400 mt-2">
              Ref ID: {confirmedDetails.transactionId}
            </p>
          )}

          {/* Dispatch Status Card */}
          <div className="mt-6 w-full bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-sm text-left space-y-3.5">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
              <div className="w-9 h-9 rounded-xl bg-teal-50 flex items-center justify-center text-teal-700 shrink-0">
                <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 leading-tight">Dispatching Care Specialist</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">Searching and notifying nearest verified clinicians</p>
              </div>
            </div>

            {/* Checkpoints */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center gap-2.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{selectedMethod === 'cash' ? 'Visit booking verified' : isMock?'Simulated payment recorded':'Payment cryptographic signature verified'}</span>
              </div>
              <div className="flex items-center gap-2.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Prescription &amp; service cart registered</span>
              </div>
              <div className="flex items-center gap-2.5 text-teal-800 font-bold">
                <div className="w-4 h-4 rounded-full border-2 border-teal-600 border-t-transparent animate-spin shrink-0" />
                <span>Sending live request to specialists...</span>
              </div>
            </div>

            {/* Progress bar */}
            <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-teal-600 to-emerald-500 rounded-full w-4/5 animate-pulse" />
            </div>
          </div>

          <p className="text-[11px] text-slate-400 mt-4 max-w-sm">
            Please stay on this screen while we connect you to an available care specialist...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left min-h-screen">
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      {/* Title Bar */}
      <div className="px-3 sm:px-5 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between">
        <button
          type="button"
          disabled={isProcessing || Boolean(pending)} onClick={onBackToCart}
          className="flex items-center gap-1.5 text-slate-900 font-bold text-xs min-h-[40px] hover:text-teal-800 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
          <span>Checkout &amp; Payment</span>
        </button>

        <span className="text-[11px] font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg border border-teal-200">
          Step 2 of 3
        </span>
      </div>

      {isMock&&<MockNotice/>}
      {/* Scrollable Payment Options */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-36 max-w-3xl mx-auto w-full">
        {/* Payable Amount Banner */}
        <div className="bg-gradient-to-br from-teal-900 to-emerald-800 text-white rounded-2xl p-4 sm:p-5 shadow-md">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-emerald-200">
              Total Payable
            </span>
            <span className="text-xs bg-white/15 px-2.5 py-0.5 rounded-lg font-semibold">
              {cartItems.length} {cartItems.length === 1 ? 'Service' : 'Services'}
            </span>
          </div>

          <div className="flex items-baseline gap-2 mt-1">
            <span className="font-mono-num text-2xl sm:text-3xl font-bold text-white">
              ₹{totalAmount.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-teal-200">taxes &amp; fees included</span>
          </div>

          <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between text-xs text-teal-100">
            <span>Subtotal: ₹{subTotal}</span>
            <span>Convenience fee: ₹{convenienceFee}</span>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-3.5 rounded-2xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Payment Methods */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">Select Payment Method</h3>

          {/* Option 0: Online test Gateway */}
          <div className={`bg-white rounded-2xl border transition-all overflow-hidden ${selectedGateway === 'razorpay' ? 'border-teal-600 ring-1 ring-teal-600/30 shadow-xs' : 'border-slate-200 hover:border-slate-300'}`}>
            <label className="flex items-center justify-between p-3.5 cursor-pointer min-h-[56px]">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={selectedGateway === 'razorpay'}
                  onChange={() => {
                    setSelectedGateway('razorpay');
                    setSelectedMethod('wallet');
                  }}
                  className="w-4 h-4 accent-teal-700"
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center border border-emerald-200">
                    <Wallet className="w-4 h-4 text-emerald-700" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Online test Payment Gateway</span>
                    <span className="text-[11px] text-slate-500">UPI, Cards, Wallets &amp; NetBanking via Online test</span>
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0">
                Recommended
              </span>
            </label>
          </div>

          {/* Option 1: UPI */}
          <div className={`bg-white rounded-2xl border transition-all overflow-hidden ${selectedGateway === null && selectedMethod === 'upi' ? 'border-teal-600 ring-1 ring-teal-600/30 shadow-xs' : 'border-slate-200 hover:border-slate-300'}`}>
            <label className="flex items-center justify-between p-3.5 cursor-pointer min-h-[56px]">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={selectedGateway === null && selectedMethod === 'upi'}
                  onChange={() => {
                    setSelectedGateway(null);
                    setSelectedMethod('upi');
                  }}
                  className="w-4 h-4 accent-teal-700"
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-100">
                    <Smartphone className="w-4 h-4 text-teal-700" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">UPI Instant Pay</span>
                    <span className="text-[11px] text-slate-500">Google Pay, PhonePe, Paytm, or UPI ID</span>
                  </div>
                </div>
              </div>
            </label>

            {selectedMethod==='upi' && <p className="p-3">Choose your UPI app in the secure checkout window.</p>}
          </div>

          {/* Option 2: Credit / Debit Card */}
          <div className={`bg-white rounded-2xl border transition-all overflow-hidden ${selectedGateway === null && selectedMethod === 'card' ? 'border-teal-600 ring-1 ring-teal-600/30 shadow-xs' : 'border-slate-200 hover:border-slate-300'}`}>
            <label className="flex items-center justify-between p-3.5 cursor-pointer min-h-[56px]">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={selectedGateway === null && selectedMethod === 'card'}
                  onChange={() => {
                    setSelectedGateway(null);
                    setSelectedMethod('card');
                  }}
                  className="w-4 h-4 accent-teal-700"
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-100">
                    <CreditCard className="w-4 h-4 text-teal-700" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Credit / Debit Card</span>
                    <span className="text-[11px] text-slate-500">Visa, Mastercard, RuPay, Amex</span>
                  </div>
                </div>
              </div>
            </label>

            {selectedMethod === 'card' && <p className="p-3">Enter card details in the gateway window.</p>}
          </div>

          {/* Option 3: Net Banking */}
          <div className={`bg-white rounded-2xl border transition-all overflow-hidden ${selectedGateway === null && selectedMethod === 'net_banking' ? 'border-teal-600 ring-1 ring-teal-600/30 shadow-xs' : 'border-slate-200 hover:border-slate-300'}`}>
            <label className="flex items-center justify-between p-3.5 cursor-pointer min-h-[56px]">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={selectedGateway === null && selectedMethod === 'net_banking'}
                  onChange={() => {
                    setSelectedGateway(null);
                    setSelectedMethod('net_banking');
                  }}
                  className="w-4 h-4 accent-teal-700"
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-100">
                    <Building2 className="w-4 h-4 text-teal-700" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Net Banking</span>
                    <span className="text-[11px] text-slate-500">All major Indian banks supported</span>
                  </div>
                </div>
              </div>
            </label>

            {selectedMethod==='net_banking' && <p className="p-3">Select your bank in the secure checkout window.</p>}
          </div>

          {/* Option 4: Pay on Visit / Cash */}
          <div className={`bg-white rounded-2xl border transition-all overflow-hidden ${selectedGateway === null && selectedMethod === 'cash' ? 'border-teal-600 ring-1 ring-teal-600/30 shadow-xs' : 'border-slate-200 hover:border-slate-300'}`}>
            <label className="flex items-center justify-between p-3.5 cursor-pointer min-h-[56px]">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={selectedGateway === null && selectedMethod === 'cash'}
                  onChange={() => {
                    setSelectedGateway(null);
                    setSelectedMethod('cash');
                  }}
                  className="w-4 h-4 accent-teal-700"
                />
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-100">
                    <Banknote className="w-4 h-4 text-teal-700" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">Pay on Visit (Cash / UPI)</span>
                    <span className="text-[11px] text-slate-500">Pay clinician directly upon arrival</span>
                  </div>
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Security Note */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-teal-50 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-teal-700" />
          </div>
          <div>
            <h5 className="text-xs font-bold text-slate-900 leading-tight">{isMock?'Local mock checkout':'Verified checkout'}</h5>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isMock?'Only simulated payment outcomes are recorded.':'Payments are verified before booking confirmation. Refunds follow the applicable workflow.'}
            </p>
          </div>
        </div>

        {/* Primary Pay Button */}
        <button
          type="button"
          onClick={()=>void handlePayNow()}
          disabled={isProcessing}
          className="w-full bg-teal-800 hover:bg-teal-900 disabled:opacity-60 text-white font-bold min-h-[48px] px-4 rounded-2xl shadow-md flex items-center justify-between transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer"
        >
          <div className="flex items-center gap-2">
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin text-white" />
            ) : (
              <Lock className="w-4 h-4 text-emerald-200" />
            )}
            <span className="text-xs uppercase tracking-wider font-bold">
              {isProcessing ? 'Processing Payment...' : `Pay ₹${totalAmount.toLocaleString('en-IN')}`}
            </span>
          </div>
          {!isProcessing && <ArrowRight className="w-4 h-4 stroke-[2.5]" />}
        </button>
      </div>
    </div>
  );
};
