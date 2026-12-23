import {ProcedureChecklist} from '../ProcedureChecklist';
import {VisitOtpBanner} from '../VisitOtpBanner';
import {canEditVisitVitals} from '../../utils/visitPermissions';
import {ProviderVisitActionBar} from '../ProviderVisitActionBar';
import {VisitPrescriptions} from '../VisitPrescriptions';
import React, { useState, useEffect } from 'react';
import { Booking, BookingStatus } from '../../types/carex';
import { ServiceIcon } from '../ServiceIcon';
import { 
  X, 
  Activity, 
  HeartPulse, 
  Calendar, 
  Clock, 
  MapPin, 
  User, 
  Phone, 
  CheckCircle2, 
  ShieldCheck, 
  FileText, 
  DollarSign, 
  AlertTriangle,
  Stethoscope,
  Printer,
  Sparkles,
  Save,
  Check,
  Truck,
  ArrowRight,
  ExternalLink,
  FileCheck,
  KeyRound,
  Star
} from 'lucide-react';

interface VisitDetailsModalProps {
  booking: Booking | null;
  onClose: () => void;
  onBookingUpdated?: (booking:Booking)=>void;
  onSaveVitals?: (bookingId: string, vitals: NonNullable<Booking['vitalsRecorded']>) => Promise<void>;
  onUpdateStatus?: (bookingId: string, status: BookingStatus) => Promise<void>;
  onRateMedic?: (booking: Booking) => void;
  isProviderView?: boolean;
}

export const VisitDetailsModal: React.FC<VisitDetailsModalProps> = ({
  booking:initialBooking,
  onClose,
  onBookingUpdated,
  onSaveVitals,
  onUpdateStatus,
  onRateMedic,
  isProviderView = false
}) => {
  const [booking,setBooking]=useState(initialBooking);
  const [rxOpen,setRxOpen]=useState(false);
  const [saveError,setSaveError]=useState('');
  useEffect(()=>{setBooking(initialBooking)},[initialBooking]);
  const canEditVitals=Boolean(isProviderView&&canEditVisitVitals(booking));
  const vitals = booking?.vitalsRecorded || {};

  // Editable vitals state (all hooks declared unconditionally before any early return)
  const [bpSys, setBpSys] = useState(vitals.bloodPressure?.split('/')[0] || (vitals as any).bp?.split('/')[0] || '');
  const [bpDia, setBpDia] = useState(vitals.bloodPressure?.split('/')[1] || (vitals as any).bp?.split('/')[1] || '');
  const [pulse, setPulse] = useState(vitals.pulseRate || (vitals as any).pulse || '');
  const [temp, setTemp] = useState(vitals.temperature || (vitals as any).temp || '');
  const [spo2, setSpo2] = useState(vitals.spO2 || (vitals as any).spo2 || '');
  const [glucose, setGlucose] = useState(vitals.bloodSugar?.match(/\d+/)?.[0] || vitals.nurseNotes?.match(/Glucose:\s*(\d+)/i)?.[1] || '');
  const [notes, setNotes] = useState(vitals.nurseNotes || '');
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const hasUserEditedVitalsRef = React.useRef(false);
  const priorVisitId=React.useRef(booking?.id);
  const editRevision=React.useRef(0);
  const saveQueue=React.useRef<Promise<unknown>>(Promise.resolve());

  // Sync vitals inputs whenever a different booking is opened
  useEffect(() => {
    if(priorVisitId.current===booking?.id&&hasUserEditedVitalsRef.current)return;
    priorVisitId.current=booking?.id;
    const v = booking?.vitalsRecorded || {};
    hasUserEditedVitalsRef.current = false;
    setBpSys(v.bloodPressure?.split('/')[0]?.replace(/[^\d]/g, '') || (v as any).bp?.split('/')[0] || '');
    setBpDia(v.bloodPressure?.split('/')[1]?.replace(/[^\d]/g, '') || (v as any).bp?.split('/')[1] || '');
    setPulse((v.pulseRate || (v as any).pulse || '').toString().replace(/\s*bpm/i, ''));
    setTemp((v.temperature || (v as any).temp || '').toString().replace(/\s*°F/i, ''));
    setSpo2((v.spO2 || (v as any).spo2 || '').toString().replace(/%/g, ''));
    setGlucose(v.bloodSugar?.match(/\d+/)?.[0] || v.nurseNotes?.match(/Glucose:\s*(\d+)/i)?.[1] || '');
    setNotes(v.nurseNotes || '');
    setSavedSuccess(false);
    setAutoSaveState('idle');
  }, [booking?.id, booking?.vitalsRecorded]);

  // Serialize manual and automatic saves; do not close or complete with dirty vitals.
  const pendingRevision=React.useRef<{revision:number;promise:Promise<unknown>}|null>(null);
  async function persistVitals(force=false):Promise<void>{
    if(!booking||!onSaveVitals||!canEditVitals)return;
    const revision=editRevision.current;
    if(pendingRevision.current?.revision===revision){await pendingRevision.current.promise;return;}
    if(!force&&!hasUserEditedVitalsRef.current){await saveQueue.current;return;}
    const bp=bpSys&&bpDia?`${bpSys.trim()}/${bpDia.trim()}`:bpSys.trim();
    const snapshot={bloodPressure:bp?`${bp} mmHg`:'',pulseRate:pulse.trim()?`${pulse.trim()} bpm`:'',
      temperature:temp.trim()?`${temp.trim()} °F`:'',spO2:spo2.trim()?`${spo2.trim()}%`:'',bloodSugar:glucose.trim()?`${glucose.trim()} mg/dL`:'',nurseNotes:notes,recordedAt:new Date().toISOString()};
    setAutoSaveState('saving');setSaveError('');
    const pending=saveQueue.current.catch(()=>{}).then(()=>onSaveVitals(booking.id,snapshot));
    saveQueue.current=pending;pendingRevision.current={revision,promise:pending};
    try{await pending;if(editRevision.current===revision){hasUserEditedVitalsRef.current=false;setAutoSaveState('saved');}}
    catch(error){setAutoSaveState('idle');setSaveError(error instanceof Error?error.message:'Unable to save vitals. Your edits are still on screen.');throw error;}
    finally{if(pendingRevision.current?.promise===pending)pendingRevision.current=null;}
  }
  async function requestClose(){
    if(isSaving)return;
    setIsSaving(true);
    try{await persistVitals();onClose();}catch{/* Keep the edited chart open with the save error. */}finally{setIsSaving(false);}
  }
  useEffect(()=>{
    if(!canEditVitals||!onSaveVitals||!hasUserEditedVitalsRef.current)return;
    const timer=window.setTimeout(()=>void persistVitals().catch(()=>{}),700);
    return()=>window.clearTimeout(timer);
  },[booking,canEditVitals,onSaveVitals,bpSys,bpDia,pulse,temp,spo2,glucose,notes]);

  // Keyboard Escape listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && booking) {
        void requestClose();
      }
    };
    if (booking) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [booking, onClose, bpSys, bpDia, pulse, temp, spo2, glucose, notes, isSaving]);

  if (!booking) return null;

  const hasRecordedVitals = Boolean(
    vitals.bloodPressure || 
    vitals.pulseRate || 
    vitals.temperature || 
    vitals.spO2 || 
    vitals.nurseNotes ||
    (vitals as any).bp
  );

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!onSaveVitals||!canEditVitals) return;

    setIsSaving(true);setSaveError('');
    try {
      await persistVitals(true);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      setSaveError(err instanceof Error?err.message:'Unable to save vitals. Your edits are still on screen.');
    } finally {
      setIsSaving(false);
    }
  };

  const statusLower = (booking.status || '').toLowerCase();
  const preAcceptanceStatuses = [
    'requested',
    'searching',
    'assigning',
    'awaiting_provider_approval',
    'reassigning',
    'provider_cancelled',
    'pending',
    'no_provider_available'
  ];
  const isPreAcceptance = !isProviderView && preAcceptanceStatuses.includes(statusLower);
  const otpVisibleStatuses = [
    'accepted',
    'assigned',
    'confirmed',
    'enroute',
    'en_route',
    'on_the_way',
    'arrived',
    'arriving'
  ];
  const visitStartOtp =
    !isProviderView && otpVisibleStatuses.includes(statusLower)
      ? (booking.start_otp || booking.visit_otp || booking.startServiceOtp || booking.otpCode || '')
      : '';
  const hasSubmittedReview = Boolean(booking.has_review || booking.hasReview || booking.review);

  const getStatusBadge = (status: BookingStatus) => {
    const s = (status || '').toLowerCase();
    switch (s) {
      case 'completed':
        return <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-extrabold uppercase tracking-wider flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Completed Visit</span>;
      case 'in_progress':
      case 'service_started':
      case 'awaiting_completion_confirmation':
        return <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-extrabold uppercase tracking-wider flex items-center gap-1 animate-pulse"><Activity className="w-3.5 h-3.5" /> Care In Progress</span>;
      case 'arrived':
      case 'arriving':
        return <span className="px-3 py-1 rounded-full bg-sky-100 text-sky-800 border border-sky-300 text-xs font-extrabold uppercase tracking-wider">Arrived on Site 🏠</span>;
      case 'enroute':
      case 'en_route':
      case 'on_the_way':
        return <span className="px-3 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-xs font-extrabold uppercase tracking-wider">En Route 🚗</span>;
      case 'accepted':
      case 'assigned':
        return <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-extrabold uppercase tracking-wider">Accepted &amp; Assigned</span>;
      case 'requested':
      case 'confirmed':
        return <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold uppercase tracking-wider animate-pulse">Confirming Specialist ⏳</span>;
      case 'no_provider_available':
        return <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-xs font-extrabold uppercase tracking-wider">No Provider Available</span>;
      case 'cancelled':
        return <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-xs font-extrabold uppercase tracking-wider">Cancelled / Declined</span>;
      default:
        return <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-800 border border-slate-300 text-xs font-extrabold uppercase tracking-wider">{String(status).replace(/_/g, ' ')}</span>;
    }
  };

  const changed=(updated:Booking)=>{setBooking(updated);onBookingUpdated?.(updated)};
  if(isProviderView&&!booking.checkinOtpVerifiedAt&&statusLower!=='completed')return <div role="dialog" aria-modal="true" aria-label="Visit before check-in" className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-3">
    <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[95dvh] flex flex-col overflow-hidden">
      <header className="p-4 border-b flex justify-between"><h2 className="font-bold">Visit #{booking.id}</h2><button onClick={()=>void requestClose()} className="min-h-11 px-3 border rounded">Close visit</button></header>
      <div className="p-4 space-y-4 flex-1 min-h-0 overflow-auto"><p>{booking.patientName} · {booking.serviceName}</p><p role="status">Clinical chart and vitals are locked until the patient Check-in OTP is verified.</p><VisitPrescriptions key={booking.id} bookingId={booking.id} open={rxOpen} onOpenChange={setRxOpen}/></div>
      <ProviderVisitActionBar contained chartOpen={Boolean(booking.checkinOtpVerifiedAt)} disabled={isSaving} beforeCheckout={()=>persistVitals()} booking={booking} onChanged={changed} onOpenChart={()=>{}} onOpenPrescriptions={()=>setRxOpen(true)}/>
    </div>
  </div>;

  return (
    <div 
      onClick={(e) => {
        if (e.target === e.currentTarget) void requestClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="visit-details-title"
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto"
    >
      <div className="relative bg-white rounded-3xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden my-auto max-h-[92dvh] flex flex-col text-slate-800 animate-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-[#073b34] to-[#0a4a40] text-white p-4 px-5 relative shrink-0">
          <button
            onClick={()=>void requestClose()}
            aria-label="Close visit details dialog"
            title="Close dialog (Esc)"
            className="absolute top-3.5 right-3.5 w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-emerald-100 hover:text-white transition-all active:scale-95 cursor-pointer z-30 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-wrap items-center gap-2 mb-2 pr-12">
            <span className="font-mono text-[10px] font-bold text-emerald-100 bg-white/10 px-2 py-0.5 rounded border border-emerald-400/30">
              #{booking.id}
            </span>
            {getStatusBadge(booking.status)}
            <span className="px-2 py-0.5 rounded bg-emerald-400/20 text-emerald-100 text-[10px] font-bold uppercase">
              {booking.serviceType}
            </span>
          </div>

          <h2 id="visit-details-title" className="text-base sm:text-lg font-extrabold font-heading text-white flex items-center gap-2">
            <ServiceIcon category={booking.category} serviceName={booking.serviceName} className="w-5 h-5 text-emerald-300 shrink-0" />
            <span>{canEditVitals?'Record Vitals':booking.serviceName}</span>
          </h2>
          <p className="text-xs text-emerald-100 mt-0.5 flex items-center gap-3">
            <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5 text-emerald-300" /> {booking.date}</span>
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-emerald-300" /> {booking.timeSlot}</span>
          </p>
        </div>

        {/* Modal Body Scrollable */}
        {!isProviderView&&<><VisitOtpBanner code={visitStartOtp||(!booking.isCompletedByProvider?booking.completeServiceOtp:null)} purpose={visitStartOtp?'checkin':'completion'}/><button className="min-h-11 border rounded-xl m-3" onClick={()=>setRxOpen(true)}>View Prescription</button></>}
        <div className="p-4 sm:p-6 space-y-6 overflow-y-auto min-h-0 flex-1">
          {saveError&&<p role="alert" className="text-red-800 text-sm">{saveError}</p>}
          {isProviderView&&booking.isCompletedByPatient&&<p role="status" className="rounded-xl bg-slate-100 p-3 text-sm">The patient has confirmed completion. Vitals are read-only.</p>}
          {/* SECTION 2: EDITABLE VITALS FORM FOR IN-PROGRESS VISITS / PROVIDERS (Locked when completed) */}
          {canEditVitals && onSaveVitals && (
            <form data-clinical-vitals-form onSubmit={handleSave} onChange={() => { hasUserEditedVitalsRef.current = true;editRevision.current++; }} className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 uppercase tracking-wider">
                  <Sparkles className="w-4 h-4 text-emerald-700" />
                  <span>Record / Update Vitals For This Visit</span>
                </h4>
                {(savedSuccess || autoSaveState === 'saved') ? (
                  <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                    <Check className="w-3.5 h-3.5 text-emerald-600" /> Saved
                  </span>
                ) : autoSaveState === 'saving' ? (
                  <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                    Saving...
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">BP Sys/Dia</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={bpSys}
                      onChange={(e) => setBpSys(e.target.value)}
                      aria-label="Blood pressure systolic" placeholder="120" autoFocus
                      className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                    />
                    <span>/</span>
                    <input
                      type="text"
                      value={bpDia}
                      onChange={(e) => setBpDia(e.target.value)}
                      placeholder="80"
                      className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">Pulse (bpm)</label>
                  <input
                    type="text"
                    value={pulse}
                    onChange={(e) => setPulse(e.target.value)}
                    placeholder="72"
                    className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">SpO2 (%)</label>
                  <input
                    type="text"
                    value={spo2}
                    onChange={(e) => setSpo2(e.target.value)}
                    placeholder="98%"
                    className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">Temp (°F)</label>
                  <input
                    type="text"
                    value={temp}
                    onChange={(e) => setTemp(e.target.value)}
                    placeholder="98.6°F"
                    className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">Glucose (mg/dL)</label>
                  <input
                    type="text"
                    value={glucose}
                    onChange={(e) => setGlucose(e.target.value)}
                    placeholder="110"
                    className="w-full text-center py-1.5 px-1 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5 uppercase tracking-wider">Visit Clinical Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Record observations, dressing condition, or medication administered during this visit..."
                  className="w-full p-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:ring-1 focus:ring-emerald-600 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 flex-wrap pt-2 border-t border-emerald-200/60">
                <button
                  type="button"
                  disabled={isSaving || autoSaveState==='saving'}
                  onClick={(e) => handleSave(e)}
                  className="px-3.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-slate-500" />
                  <span>{isSaving ? 'Saving...' : 'Save Vitals (Draft)'}</span>
                </button>
                <button type="button" onClick={()=>setRxOpen(true)} className="min-h-11 px-3 border rounded-xl font-bold text-sm">View Prescription</button>
              </div>
            </form>
          )}





          {/* PATIENT RATING / REVIEW SUMMARY OR CTA ON COMPLETED VISITS */}
          {!isProviderView && statusLower === 'completed' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {hasSubmittedReview && booking.review ? (
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                      Your Visit Review
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white border border-amber-300 text-amber-700 font-mono-num text-xs font-extrabold">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span>{booking.review.rating} / 5</span>
                    </span>
                  </div>
                  {booking.review.tags && booking.review.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {booking.review.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[10px] font-bold text-slate-700"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {booking.review.reviewText && (
                    <p className="text-xs text-slate-700 italic">&ldquo;{booking.review.reviewText}&rdquo;</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0" />
                      <span>Rate {booking.providerName || 'Your Medic'}</span>
                    </h4>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Share your bedside care experience to help other patients.
                    </p>
                  </div>
                  {onRateMedic && (
                    <button
                      type="button"
                      onClick={() => onRateMedic(booking)}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
                    >
                      <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                      <span>Rate Medic</span>
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          
          {/* SECTION 1: VITALS RECORDED DURING THIS SPECIFIC VISIT */}
          <div className="bg-gradient-to-br from-slate-50 to-emerald-50/40 rounded-2xl p-4 sm:p-5 border border-emerald-100 space-y-4">
            <div className="flex items-center justify-between border-b border-emerald-200/60 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#084d3e] text-white flex items-center justify-center font-bold shadow-xs">
                  <Activity className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 font-heading">
                    Clinical Vitals Recorded For Visit #{booking.id}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {vitals.recordedAt ? `Logged on ${new Date(vitals.recordedAt).toLocaleString()}` : (hasRecordedVitals ? 'Recorded by attending practitioner' : 'Visit Vitals Status')}
                  </p>
                </div>
              </div>

              {hasRecordedVitals ? (
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-full border border-emerald-300">
                  Saved Visit Record
                </span>
              ) : (
                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full border border-amber-300">
                  Pending Practitioner Entry
                </span>
              )}
            </div>

            {/* Vitals Display Grid */}
            {hasRecordedVitals ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3 rounded-xl border border-emerald-200/80 shadow-2xs">
                  <span className="text-[10px] font-bold text-emerald-800 uppercase block">Blood Pressure</span>
                  <p className="text-lg font-extrabold text-emerald-950 font-heading mt-0.5">
                    {vitals.bloodPressure || (vitals as any).bp || 'Not Recorded'}
                  </p>
                  <span className="text-[9px] text-emerald-700 font-medium">Systolic / Diastolic</span>
                </div>

                <div className="bg-white p-3 rounded-xl border border-emerald-200/80 shadow-2xs">
                  <span className="text-[10px] font-bold text-emerald-800 uppercase block">Pulse / Heart Rate</span>
                  <p className="text-lg font-extrabold text-emerald-950 font-heading mt-0.5">
                    {vitals.pulseRate || (vitals as any).pulse || 'Not Recorded'}
                  </p>
                  <span className="text-[9px] text-emerald-700 font-medium">Beats per minute</span>
                </div>

                <div className="bg-white p-3 rounded-xl border border-sky-200/80 shadow-2xs">
                  <span className="text-[10px] font-bold text-sky-800 uppercase block">Oxygen SpO2</span>
                  <p className="text-lg font-extrabold text-sky-950 font-heading mt-0.5">
                    {vitals.spO2 || (vitals as any).spo2 || 'Not Recorded'}
                  </p>
                  <span className="text-[9px] text-sky-700 font-medium">Oxygen Saturation</span>
                </div>

                <div className="bg-white p-3 rounded-xl border border-amber-200/80 shadow-2xs">
                  <span className="text-[10px] font-bold text-amber-800 uppercase block">Body Temperature</span>
                  <p className="text-lg font-extrabold text-amber-950 font-heading mt-0.5">
                    {vitals.temperature || (vitals as any).temp || 'Not Recorded'}
                  </p>
                  <span className="text-[9px] text-amber-700 font-medium">Temperature in °F</span>
                </div>
              </div>
            ) : (
              <div className="bg-white/80 p-4 rounded-xl border border-dashed border-amber-300 text-center space-y-1">
                <p className="text-xs font-bold text-amber-900">No Vitals Recorded For This Visit Yet</p>
                <p className="text-[11px] text-slate-500">
                  Vitals for Visit #{booking.id} will appear here once recorded on site by your assigned medical specialist ({isPreAcceptance ? 'Care Specialist — confirming' : (booking.providerName || 'Care Specialist')}).
                </p>
              </div>
            )}

            {/* Practitioner's Notes Recorded for THIS Specific Visit */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Practitioner Observations &amp; Clinical Notes For Visit #{booking.id}:
              </span>
              <p className="text-xs text-slate-800 font-medium leading-relaxed">
                {vitals.nurseNotes || booking.medicalNotes || (booking.status === 'completed' ? 'No clinical notes were recorded.' : 'Awaiting clinical notes from visiting specialist.')}
              </p>
            </div>
          </div>

          <VisitPrescriptions key={booking.id} bookingId={booking.id} open={rxOpen} onOpenChange={setRxOpen}/>

          <ProcedureChecklist key={'procedures-'+booking.id} booking={booking} onChanged={canEditVitals?changed:undefined}/>

          {/* SECTION 4: PATIENT INTAKE & VISIT CONTEXT */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-emerald-700" /> Patient Details
              </h4>
              <div className="space-y-1 text-slate-700">
                <p><strong>Name:</strong> {booking.patientName}</p>
                <p><strong>Age / Gender:</strong> {booking.patientAge!=null?`${booking.patientAge} yrs`:'Age not recorded'} • {booking.patientGender || 'Gender not recorded'}</p>
                <p><strong>Phone:</strong> {booking.patientPhone || '--'}</p>
                <p><strong>Visit Address:</strong> {booking.patientAddress}</p>
                {booking.landmark && <p><strong>Landmark:</strong> {booking.landmark}</p>}
                {booking.intakeIntent && <p><strong>Intake Intent:</strong> {booking.intakeIntent}</p>}
                {booking.careDuration && <p><strong>Care Duration:</strong> {booking.careDuration}</p>}
                {booking.mobilityStatus && <p><strong>Mobility Status:</strong> {booking.mobilityStatus}</p>}
                {booking.recentlyDischarged && <p><strong>Recently Discharged:</strong> {booking.recentlyDischarged}</p>}
                {booking.liftAvailability && <p><strong>Lift Availability:</strong> {booking.liftAvailability}</p>}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <h4 className="font-bold text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1">
                <Stethoscope className="w-3.5 h-3.5 text-emerald-700" /> Assigned Specialist, OTP &amp; Billing
              </h4>
              <div className="space-y-1 text-slate-700">
                <p><strong>Practitioner:</strong> {isPreAcceptance ? 'Provider confirmation in progress' : (booking.providerName || 'Name not recorded')}</p>
                <p><strong>Phone:</strong> {isPreAcceptance ? 'Unlocked upon confirmation' : (booking.maskedCallEnabled ? 'Masked Call Bridge Active' : (booking.providerPhone || 'Phone not recorded'))}</p>
                <p>
                  <strong>OTP Verification:</strong>{' '}
                  {booking.checkinOtpVerifiedAt ? (
                    <span className="text-emerald-800 font-bold">
                      Verified ✓{booking.checkinOtpVerifiedAt ? ` (${new Date(booking.checkinOtpVerifiedAt).toLocaleString()})` : ''}
                    </span>
                  ) : (
                    <span className="text-slate-500">Pending bedside OTP check</span>
                  )}
                </p>
                <p><strong>Base Service Fee:</strong> ₹{booking.basePrice}</p>
                {typeof booking.platformFee === 'number' && booking.platformFee > 0 && (
                  <p><strong>Platform Fee:</strong> ₹{booking.platformFee}</p>
                )}
                {typeof booking.discount === 'number' && booking.discount > 0 && (
                  <p><strong>Discount:</strong> -₹{booking.discount}</p>
                )}
                {booking.addons && booking.addons.length > 0 && (
                  <p><strong>Add-ons:</strong> {booking.addons.map(a => `${a.name} (+₹${a.price})`).join(', ')}</p>
                )}
                <p><strong>Payment Method:</strong> {booking.paymentMethod?.toUpperCase()}</p>
                <p><strong>Total Paid:</strong> <span className="font-bold text-emerald-900">₹{booking.totalAmount}</span> ({booking.paymentStatus})</p>
                {isProviderView && (
                  <p>
                    <strong>Provider Payout:</strong>{' '}
                    <span className="font-bold text-emerald-800">
                      {typeof booking.providerPayout === 'number'?`₹${booking.providerPayout}`:'Payout not recorded'}
                    </span>
                  </p>
                )}
                {booking.cancelReason && (
                  <p className="text-rose-700"><strong>Cancellation / Outcome:</strong> {booking.cancelReason}</p>
                )}
                {booking.emergencyContactPhone && <p><strong>Emergency Contact:</strong> {booking.emergencyContactPhone}</p>}
              </div>
            </div>
          </div>

        </div>

        {/* Footer */}
        {isProviderView&&<ProviderVisitActionBar contained chartOpen={Boolean(booking.checkinOtpVerifiedAt)} disabled={isSaving} beforeCheckout={()=>persistVitals()} booking={booking} onChanged={changed} onOpenChart={()=>{const form=document.querySelector('[data-clinical-vitals-form]');form?.scrollIntoView({block:'start'});(form?.querySelector('input') as HTMLInputElement|null)?.focus()}} onOpenPrescriptions={()=>setRxOpen(true)}/>}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-between items-center shrink-0">
          <span className="text-[11px] text-slate-500 font-mono">
            Patient Visit Record
          </span>
          <button
            onClick={()=>void requestClose()}
            className="px-4 py-1.5 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
          >
            Close Visit Record
          </button>
        </div>

      </div>
    </div>
  );
};
