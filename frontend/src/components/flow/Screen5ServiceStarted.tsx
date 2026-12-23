import {VisitOtpBanner} from '../VisitOtpBanner';
import {VisitPrescriptions} from '../VisitPrescriptions';
import React, { useState, useEffect } from 'react';
import { Stethoscope, Clock, Phone, MessageCircle, Star, ChevronRight, Check, Headphones, Award, RefreshCw, KeyRound, Activity } from 'lucide-react';
import confetti from 'canvas-confetti';
import { useCareX } from '../../context/CareXContext';
import { HeaderBar } from './HeaderBar';
import {
  MediaThumb,
  CARE_IMAGE_ASSETS,
  InjectionsCategoryIcon,
  WoundCareCategoryIcon,
  VitalsCategoryIcon,
  LabTestsCategoryIcon,
  PhysioCategoryIcon,
  ElderCareCategoryIcon
} from './MedicalIllustrations';
import { ServiceProgressItem } from '../../types/flowTypes';
import { RateVisitModal } from '../modals/RateVisitModal';
import { PatientAddonsPanel } from './PatientAddonsPanel';

interface Screen5ServiceStartedProps {
  onCallSpecialist?: () => void;
  onChatSpecialist?: () => void;
  onViewDetails?: () => void;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  onResetFlow?: () => void;
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  deliveryAddress?: string;
}

const parseTimestampMs = (ts?: string | null): number | null => {
  if (!ts) return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = hasTz ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
};

const formatElapsedDuration = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
};

export const Screen5ServiceStarted: React.FC<Screen5ServiceStartedProps> = ({
  onCallSpecialist,
  onChatSpecialist,
  onViewDetails,
  onAddressClick,
  onCallSupportClick,
  onResetFlow,
  deliveryAddress
}) => {
  const { activeBooking, providers, completeBookingByPatient } = useCareX();
  const [progressItems, setProgressItems] = useState<ServiceProgressItem[]>([]);
  const isPatientConfirmed = Boolean(activeBooking?.isCompletedByPatient);
  const isProviderConfirmed = Boolean(activeBooking?.isCompletedByProvider);
  const isCompleted = activeBooking?.status === 'completed' || (isPatientConfirmed && isProviderConfirmed);
  const isWaitingForProvider = !isCompleted && isPatientConfirmed && !isProviderConfirmed;
  const isWaitingForPatient = !isCompleted && !isPatientConfirmed && isProviderConfirmed;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [completionError,setCompletionError]=useState('');
  const [rxOpen,setRxOpen]=useState(false);
  const [isSubmittingCompletion, setIsSubmittingCompletion] = useState(false);
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);

  const [bp, setBp] = useState(activeBooking?.vitalsRecorded?.bloodPressure || '');
  const [pulse, setPulse] = useState(activeBooking?.vitalsRecorded?.pulseRate || '');
  const [spo2, setSpo2] = useState(activeBooking?.vitalsRecorded?.spO2 || '');
  const [temp, setTemp] = useState(activeBooking?.vitalsRecorded?.temperature || '');
  const [careNotes, setCareNotes] = useState(activeBooking?.vitalsRecorded?.nurseNotes || '');

  useEffect(() => {
    const v = activeBooking?.vitalsRecorded;
    setBp(v?.bloodPressure||'');setPulse(v?.pulseRate||'');setSpo2(v?.spO2||'');setTemp(v?.temperature||'');setCareNotes(v?.nurseNotes||'');
  }, [activeBooking?.id,activeBooking?.vitalsRecorded]);

  useEffect(() => {
    if (!activeBooking?.serviceStartedAt || isCompleted) {
      return;
    }
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [activeBooking?.serviceStartedAt, isCompleted]);

  const serviceStartMs = parseTimestampMs(activeBooking?.serviceStartedAt);
  const completionEndMs = isCompleted
    ? Math.max(
        parseTimestampMs(activeBooking?.serviceEndedAt) ?? 0,
        parseTimestampMs(activeBooking?.completedByProviderAt) ?? 0,
        parseTimestampMs(activeBooking?.completedByPatientAt) ?? 0
      ) || nowMs
    : nowMs;
  const elapsedSeconds =
    serviceStartMs !== null ? Math.max(0, Math.floor((completionEndMs - serviceStartMs) / 1000)) : null;

  const assignedDbProvider = activeBooking?.providerId
    ? providers.find(p => p.id === activeBooking.providerId)
    : undefined;
  const specialistName = activeBooking?.providerName || assignedDbProvider?.name || 'Care Specialist';
  const specialistRole = activeBooking?.providerTitle || assignedDbProvider?.title || 'Registered Nurse (RN)';
  const specialistAvatar = activeBooking?.providerAvatar || assignedDbProvider?.avatar || CARE_IMAGE_ASSETS.vitalsCheckup;
  const specialistRating = activeBooking?.providerRating ?? assignedDbProvider?.rating ?? null;
  const expYears = activeBooking?.providerExperienceYears || assignedDbProvider?.experienceYears;
  const specialistExp = expYears ? `${expYears}+ Yrs Exp` : '';
  const specialistReviews = assignedDbProvider?.reviewCount ?? 0;

  useEffect(() => {
    if (activeBooking?.bookingItems && Array.isArray(activeBooking.bookingItems) && activeBooking.bookingItems.length > 0) {
      setProgressItems(activeBooking.bookingItems.map((bi: any) => ({
        id: bi.id,
        title: bi.title,
        timeEstimate: bi.duration || 'Duration not recorded',
        category: bi.category || '',
        status: String(bi.status).toLowerCase() === 'completed' ? 'completed' : String(bi.status).toLowerCase().replace(' ','_') === 'in_progress' ? 'in_progress' : 'pending',
      })));
    } else if (activeBooking?.serviceName) {
      setProgressItems([{
        id: activeBooking.id,
        title: activeBooking.serviceName,
        timeEstimate: activeBooking.careDuration || 'Duration not recorded',
        category: activeBooking.category || '',
        status: activeBooking.status === 'completed' ? 'completed' : 'in_progress',
      }]);
    } else {
      setProgressItems([]);
    }
  }, [activeBooking]);

  const renderServiceIcon = (category: string, title?: string) => {
    const catLower = (category || '').toLowerCase();
    const titleLower = (title || '').toLowerCase();
    if (catLower === 'wound' || titleLower.includes('wound') || titleLower.includes('dressing') || titleLower.includes('stitches')) {
      return <WoundCareCategoryIcon size={36} />;
    }
    if (catLower === 'diagnostics_pharmacy' || catLower === 'lab' || titleLower.includes('lab') || titleLower.includes('blood') || titleLower.includes('medicine')) {
      return <LabTestsCategoryIcon size={36} />;
    }
    if (catLower === 'recovery_physio' || catLower === 'physio' || titleLower.includes('physio') || titleLower.includes('rehab')) {
      return <PhysioCategoryIcon size={36} />;
    }
    if (catLower === 'daily_attendant' || catLower === 'elder' || titleLower.includes('elder') || titleLower.includes('attendant')) {
      return <ElderCareCategoryIcon size={36} />;
    }
    if (catLower === 'emergency_consult' || catLower === 'vitals') {
      return <VitalsCategoryIcon size={36} />;
    }
    return <InjectionsCategoryIcon size={36} />;
  };

  const trackerSteps = [
    { label: 'Confirmed', state: 'completed' },
    { label: 'Assigned', state: 'completed' },
    { label: 'On the way', state: 'completed' },
    { label: 'Care Started', state: isCompleted ? 'completed' : 'current' },
    { label: 'Completed', state: isCompleted ? 'completed' : 'pending' },
  ];


  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left min-h-screen">
      <VisitOtpBanner code={!isCompleted&&!isProviderConfirmed?activeBooking?.completeServiceOtp:null} purpose="completion"/>
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-36 max-w-4xl mx-auto w-full">
        {activeBooking&&<><button className="min-h-11 border rounded-xl px-4 bg-white font-bold" onClick={()=>setRxOpen(true)}>View Prescription</button><VisitPrescriptions bookingId={activeBooking.id} open={rxOpen} onOpenChange={setRxOpen}/></>}
        {/* Hero Card: Service Started / Dual-Completion State */}
        <div className="rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-800 text-white p-4 sm:p-5 shadow-md flex items-center justify-between gap-3">
          <div className="space-y-1.5 flex-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200 uppercase tracking-wider">
              <Stethoscope className="w-3.5 h-3.5" />
              <span>
                {isCompleted
                  ? 'Visit Completed'
                  : isWaitingForPatient
                  ? 'Action Required'
                  : isWaitingForProvider
                  ? 'Awaiting Specialist'
                  : 'Service Started'}
              </span>
            </span>
            <h2 className="text-base sm:text-xl font-bold leading-snug">
              {isCompleted
                ? 'Care Completed'
                : isWaitingForPatient
                ? 'Specialist Marked Visit Complete'
                : isWaitingForProvider
                ? 'Patient Confirmation Recorded'
                : 'Care Underway'}
            </h2>
            <p className="text-xs text-teal-100/90">
              {isCompleted
                ? 'Both you and your care specialist have confirmed visit completion.'
                : isWaitingForPatient
                ? `${specialistName} has marked this visit complete. Please confirm below to finalize.`
                : isWaitingForProvider
                ? `Waiting for ${specialistName} to confirm and close the visit.`
                : 'Clinician has arrived and started your home care procedure.'}
            </p>
            <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-100 bg-white/10 px-2.5 py-1 rounded-lg font-mono-num">
              <Clock className="w-3 h-3" />
              <span>
                {elapsedSeconds !== null
                  ? isCompleted
                    ? `Completed in ${formatElapsedDuration(elapsedSeconds)}`
                    : `${formatElapsedDuration(elapsedSeconds)} elapsed`
                  : isCompleted
                  ? 'Visit completed'
                  : 'Session in progress'}
              </span>
            </div>
          </div>

          <MediaThumb
            src={CARE_IMAGE_ASSETS.elderBedside}
            alt="Care Specialist Procedure"
            aspectClass="aspect-[4/3]"
            className="w-24 sm:w-32 rounded-xl ring-1 ring-white/25 shrink-0 shadow-md"
          />
        </div>

        {/* 5-Step Status Tracker */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between relative">
            <div className="absolute top-3 left-4 right-4 h-0.5 bg-teal-700 z-0" />

            {trackerSteps.map((step) => (
              <div key={step.label} className="flex flex-col items-center z-10">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    step.state === 'current'
                      ? 'bg-teal-800 text-white ring-4 ring-teal-100'
                      : 'bg-teal-700 text-white'
                  }`}
                >
                  {step.state === 'current' ? (
                    <Stethoscope className="w-3.5 h-3.5 text-white" />
                  ) : (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                </div>
                <span className="text-[10px] mt-1 text-center font-bold text-teal-900">
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Assigned Care Specialist Card */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-900">Assigned Specialist</span>
            <button
              type="button"
              onClick={onViewDetails}
              className="text-xs font-bold text-teal-800 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <span>Details</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <MediaThumb
                src={specialistAvatar}
                alt={specialistName}
                className="w-12 h-12 rounded-2xl border border-teal-200 shrink-0"
                imgClassName="object-top"
              />
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{specialistName}</h4>
                <p className="text-[11px] text-slate-500 truncate">{specialistRole}</p>
                <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                  {specialistRating ? (
                    <span className="font-mono-num flex items-center gap-0.5 font-bold text-amber-600">
                      <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                      <span>{specialistRating}</span>
                      <span className="text-slate-400 font-normal">({specialistReviews})</span>
                    </span>
                  ) : (
                    <span className="text-slate-500 font-medium">Verified</span>
                  )}
                  {specialistExp && <span className="text-slate-500 truncate">• {specialistExp}</span>}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onCallSpecialist}
                className="w-10 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
                title={`Call ${specialistName}`}
              >
                <Phone className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onChatSpecialist}
                className="w-10 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
                title={`Chat with ${specialistName}`}
              >
                <MessageCircle className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Mid-Visit Add-On Service Approvals & Live Bill */}
        {activeBooking && <PatientAddonsPanel booking={activeBooking} />}

        {/* Service Progress Checklist */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">Procedure Checklist</span>
            <span className="text-[11px] text-slate-400">Recorded by your provider</span>
          </div>

          <div className="space-y-2">
            {progressItems.map((item) => {
              const isInProgress = item.status === 'in_progress';
              const isDone = item.status === 'completed';

              return (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    isDone
                      ? 'bg-emerald-50/60 border-emerald-200 text-slate-800'
                      : isInProgress
                      ? 'bg-white border-teal-300 ring-1 ring-teal-200/60'
                      : 'bg-slate-50/70 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : isInProgress
                          ? 'bg-teal-100 text-teal-800 border border-teal-400'
                          : 'bg-white border border-slate-300'
                      }`}
                    >
                      {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                      {isInProgress && <RefreshCw className="w-3 h-3 animate-spin text-teal-700" />}
                    </div>

                    <div className="shrink-0">
                      {renderServiceIcon(item.category, item.title)}
                    </div>

                    <div className="min-w-0">
                      <h5 className="text-xs font-bold text-slate-900 truncate">{item.title}</h5>
                      <p className="text-[10px] text-slate-400">{item.timeEstimate}</p>
                    </div>
                  </div>

                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                    isDone
                      ? 'bg-teal-100 text-teal-800'
                      : isInProgress
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'text-slate-400'
                  }`}>
                    {isDone ? 'Done' : isInProgress ? 'Active' : 'Pending'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Post-Visit Vitals Recording */}
          {!isCompleted && !isPatientConfirmed && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5 text-teal-700" />
                  <span>Clinical Vitals &amp; Notes</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] text-slate-500 font-semibold mb-1">Blood Pressure</label>
                  <input
                    type="text"
                    value={bp}
                    readOnly
                    placeholder="120/80 mmHg"
                    className="w-full bg-white border border-slate-200 rounded-xl px-2.5 min-h-[40px] font-mono-num font-bold text-slate-900 text-xs focus:ring-1 focus:ring-teal-600 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 font-semibold mb-1">Pulse Rate</label>
                  <input
                    type="text"
                    value={pulse}
                    readOnly
                    placeholder="74 bpm"
                    className="w-full bg-white border border-slate-200 rounded-xl px-2.5 min-h-[40px] font-mono-num font-bold text-slate-900 text-xs focus:ring-1 focus:ring-teal-600 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 font-semibold mb-1">Oxygen (SpO2)</label>
                  <input
                    type="text"
                    value={spo2}
                    readOnly
                    placeholder="98%"
                    className="w-full bg-white border border-slate-200 rounded-xl px-2.5 min-h-[40px] font-mono-num font-bold text-slate-900 text-xs focus:ring-1 focus:ring-teal-600 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 font-semibold mb-1">Temperature</label>
                  <input
                    type="text"
                    value={temp}
                    readOnly
                    placeholder="98.4 °F"
                    className="w-full bg-white border border-slate-200 rounded-xl px-2.5 min-h-[40px] font-mono-num font-bold text-slate-900 text-xs focus:ring-1 focus:ring-teal-600 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 font-semibold mb-1">Observations</label>
                <textarea
                  rows={2}
                  value={careNotes}
                  readOnly
                  placeholder="Clinical observation notes..."
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-slate-900 text-xs focus:ring-1 focus:ring-teal-600 focus:outline-hidden"
                />
              </div>
            </div>
          )}


          {isCompleted ? (
            <div className="space-y-3">
              <div className="bg-teal-50/70 border border-teal-200 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-teal-200/70">
                  <div className="flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-teal-800" />
                    <span className="text-xs font-bold text-teal-950 uppercase">Digital Visit Summary</span>
                  </div>
                  <span className="text-[10px] font-bold text-teal-800 bg-white px-2 py-0.5 rounded-md border border-teal-200">
                    Dual-Verified
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="bg-white rounded-xl p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-500 block">BP</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {activeBooking?.vitalsRecorded?.bloodPressure || bp}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-500 block">Pulse</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {activeBooking?.vitalsRecorded?.pulseRate || pulse}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-500 block">SpO2</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {activeBooking?.vitalsRecorded?.spO2 || spo2}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-500 block">Temp</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {activeBooking?.vitalsRecorded?.temperature || temp}
                    </span>
                  </div>
                </div>

                <div className="bg-white rounded-xl p-2.5 border border-teal-100 text-xs text-slate-700">
                  <span className="font-bold text-teal-900 block mb-0.5">Clinical Note:</span>
                  {activeBooking?.vitalsRecorded?.nurseNotes || careNotes}
                </div>
              </div>

              {activeBooking && (
                (activeBooking.has_review || activeBooking.hasReview || activeBooking.review) && activeBooking.review ? (
                  <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">Your Specialist Review</span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white border border-amber-300 font-mono-num font-extrabold text-amber-700">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                        <span>{activeBooking.review.rating}/5</span>
                      </span>
                    </div>
                    {activeBooking.review.tags && activeBooking.review.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {activeBooking.review.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-[10px] font-bold text-slate-700"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {activeBooking.review.reviewText && (
                      <p className="text-[11px] text-slate-700 italic">&ldquo;{activeBooking.review.reviewText}&rdquo;</p>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsRateModalOpen(true)}
                    className="w-full min-h-[44px] bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-xs font-extrabold rounded-xl shadow-2xs transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Star className="w-4 h-4 fill-amber-500 text-amber-600" />
                    <span>Rate {specialistName}</span>
                  </button>
                )
              )}

              <button
                type="button"
                onClick={onResetFlow}
                className="w-full min-h-[44px] bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold rounded-xl shadow-sm transition-all active:scale-[0.98] cursor-pointer"
              >
                Book Another Visit
              </button>
            </div>
          ) : isWaitingForProvider ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-center text-amber-900 text-xs font-bold space-y-1">
              <p className="flex items-center justify-center gap-1.5 text-emerald-700">
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Confirmed by Patient</span>
              </p>
              <p className="text-[11px] text-amber-800 font-medium">
                Waiting for {specialistName} confirmation to finalize and close the visit.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeBooking?.vitalsRecorded && (
                <div className="bg-white rounded-2xl p-3.5 border border-teal-200/80 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-teal-700" />
                      <span>Live Vitals &amp; Clinical Log</span>
                    </span>
                    <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                      Live Sync
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">BP</span>
                      <span className="font-mono-num text-xs font-bold text-slate-900">
                        {activeBooking.vitalsRecorded.bloodPressure || '—'}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Pulse</span>
                      <span className="font-mono-num text-xs font-bold text-slate-900">
                        {activeBooking.vitalsRecorded.pulseRate || '—'}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">SpO2</span>
                      <span className="font-mono-num text-xs font-bold text-slate-900">
                        {activeBooking.vitalsRecorded.spO2 || '—'}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <span className="text-[10px] text-slate-500 block">Temp</span>
                      <span className="font-mono-num text-xs font-bold text-slate-900">
                        {activeBooking.vitalsRecorded.temperature || '—'}
                      </span>
                    </div>
                  </div>
                  {activeBooking.vitalsRecorded.nurseNotes && (
                    <p className="text-[11px] text-slate-700 bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <strong className="text-slate-900">Notes: </strong>
                      {activeBooking.vitalsRecorded.nurseNotes}
                    </p>
                  )}
                </div>
              )}

              {isWaitingForPatient && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-emerald-950 text-xs space-y-1">
                  <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    <span>Waiting for Your Confirmation</span>
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    {specialistName} has already confirmed visit completion. Tap below to confirm and finalize.
                  </p>
                </div>
              )}

              {completionError&&<p role="alert" className="text-red-800 text-sm">{completionError}</p>}
              <button
                type="button"
                disabled={isSubmittingCompletion||isPatientConfirmed||!isProviderConfirmed}
                onClick={async () => {
                  if (isSubmittingCompletion || !activeBooking?.id) return;
                  setIsSubmittingCompletion(true);setCompletionError('');
                  try {
                    const updated = await completeBookingByPatient(activeBooking.id);
                    if(!updated?.id)throw Error('The server did not confirm your completion. Please retry.');
                    if (
                      updated?.status === 'completed' ||
                      (updated?.isCompletedByPatient && updated?.isCompletedByProvider)
                    ) {
                      confetti({
                        particleCount: 110,
                        spread: 75,
                        origin: { y: 0.6 }
                      });
                    }
                  } catch(error){setCompletionError(error instanceof Error?error.message:'Unable to confirm completion. Please retry.');}
                  finally {
                    setIsSubmittingCompletion(false);
                  }
                }}
                className="w-full min-h-[46px] bg-teal-800 hover:bg-teal-900 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-sm transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>
                  {isSubmittingCompletion
                    ? 'Confirming Completion...'
                    : isWaitingForPatient
                    ? 'Confirm & Finalize Visit'
                    : 'Awaiting Provider Completion OTP'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Support Card */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h5 className="text-xs font-bold text-slate-900 truncate">24/7 Clinical Helpline</h5>
              <p className="text-[11px] text-slate-500 truncate">Need help during this visit?</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCallSupportClick}
            className="flex items-center gap-1.5 bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold px-3 min-h-[40px] rounded-xl shrink-0 active:scale-[0.97] transition-all cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Call SOS</span>
          </button>
        </div>
      </div>

      <RateVisitModal
        booking={activeBooking || null}
        isOpen={isRateModalOpen}
        onClose={() => setIsRateModalOpen(false)}
      />
    </div>
  );
};
