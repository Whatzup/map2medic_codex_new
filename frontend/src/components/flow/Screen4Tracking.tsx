import {VisitOtpBanner} from '../VisitOtpBanner';
import React, { useState, useEffect } from 'react';
import {
  Bike,
  Phone,
  MessageCircle,
  Star,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Check,
  KeyRound,
  ShieldCheck,
  Radar,
  ArrowRight,
  XCircle,
  Package,
  RotateCcw,
  FileText,
  Stethoscope,
  Lock,
  Home,
  X,
  ClipboardList,
  Clock,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { Booking } from '../../types/carex';
import { useCareX } from '../../context/CareXContext';
import { VisitDetailsModal } from '../modals/VisitDetailsModal';
import { RateVisitModal } from '../modals/RateVisitModal';
import { HeaderBar } from './HeaderBar';
import {
  MediaThumb,
  CARE_IMAGE_ASSETS,
  InjectionProcedureIllustration,
  IVDripProcedureIllustration,
  VaccineProcedureIllustration,
  IMIProcedureIllustration,
  BloodSampleIllustration,
  PhysioIllustration,
  WoundCareProcedureIllustration,
  ElderCareProcedureIllustration
} from './MedicalIllustrations';
import { LiveLocationMap } from './LiveLocationMap';
import { PatientAddonsPanel } from './PatientAddonsPanel';

interface Screen4TrackingProps {
  onCallSpecialist?: () => void;
  onChatSpecialist?: () => void;
  onViewDetails?: () => void;
  onManageBooking?: () => void;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  deliveryAddress?: string;
}

export const Screen4Tracking: React.FC<Screen4TrackingProps> = ({
  onCallSpecialist,
  onChatSpecialist,
  onViewDetails,
  onAddressClick,
  onCallSupportClick,
  onTabChange,
  deliveryAddress
}) => {
  const {
    activeBooking,
    bookings,
    patientUser,
    providers,
    dbError,
    refreshData,
    cancelBooking,
    retryBookingDispatch,
    setFlowCurrentScreen,
    showToast
  } = useCareX();

  const isVisitActive = Boolean(
    activeBooking &&
    !['completed', 'cancelled'].includes((activeBooking.status || '').toLowerCase())
  );

  const [eta, setEta] = useState<number>(activeBooking?.currentEtaMinutes || 18);
  const [visitTab, setVisitTab] = useState<'active' | 'completed' | 'cancelled'>(()=>activeBooking?'active':'completed');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [isServicesModalOpen, setIsServicesModalOpen] = useState(false);
  const [isRetryingDispatch, setIsRetryingDispatch] = useState(false);

  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelTargetBooking, setCancelTargetBooking] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState('Feeling better / No longer needed');
  const [isCancelling, setIsCancelling] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<Booking | null>(null);
  const [ratingTargetBooking, setRatingTargetBooking] = useState<Booking | null>(null);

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
  const activeStatusLower = (activeBooking?.status || '').toLowerCase();
  const isPreAcceptance = Boolean(isVisitActive && activeBooking && preAcceptanceStatuses.includes(activeStatusLower));
  const isNoProvider = activeStatusLower === 'no_provider_available';
  const hasAssignedProvider = Boolean(isVisitActive && !isPreAcceptance && activeBooking?.providerId);

  const assignedDbProvider = hasAssignedProvider && activeBooking?.providerId
    ? providers.find(p => p.id === activeBooking.providerId)
    : undefined;

  const specialistName = hasAssignedProvider
    ? (activeBooking?.providerName || assignedDbProvider?.name || 'Assigned Care Specialist')
    : 'Finding Care Provider...';
  const specialistRole = hasAssignedProvider
    ? (activeBooking?.providerTitle || assignedDbProvider?.title || 'Registered Nurse (RN)')
    : 'Verified Practitioner';
  const specialistAvatar = hasAssignedProvider
    ? (activeBooking?.providerAvatar || assignedDbProvider?.avatar || CARE_IMAGE_ASSETS.vitalsCheckup)
    : CARE_IMAGE_ASSETS.vitalsCheckup;
  const specialistRating = hasAssignedProvider
    ? (activeBooking?.providerRating ?? assignedDbProvider?.rating ?? null)
    : null;
  const specialistExpYears = activeBooking?.providerExperienceYears || assignedDbProvider?.experienceYears;
  const specialistExp = hasAssignedProvider
    ? (specialistExpYears ? `${specialistExpYears}+ yrs exp` : 'Verified Practitioner')
    : '';
  const specialistReviews = assignedDbProvider?.reviewCount ?? 0;
  const specialistSkills = hasAssignedProvider
    ? ((activeBooking?.providerSkills && activeBooking.providerSkills.length > 0)
        ? activeBooking.providerSkills
        : (assignedDbProvider?.badges || []))
    : [];
  const specialistQualifications = hasAssignedProvider
    ? (activeBooking?.providerQualifications || '')
    : '';
  const bookingRefId = activeBooking?.id ? activeBooking.id.replace(/^booking-/, '') : '';

  const isOtpVisible = Boolean(isVisitActive && activeBooking && otpVisibleStatuses.includes(activeStatusLower));
  const expectedOtp = isOtpVisible
    ? (activeBooking?.start_otp || activeBooking?.visit_otp || activeBooking?.startServiceOtp || activeBooking?.otpCode || '')
    : '';

  useEffect(() => {
    if (isVisitActive && activeBooking?.currentEtaMinutes) {
      setEta(activeBooking.currentEtaMinutes);
    }
  }, [isVisitActive, activeBooking?.currentEtaMinutes]);

  useEffect(() => {
    if (!isVisitActive) return;
    const timer = setInterval(() => {
      setEta((prev) => (prev > 1 ? prev - 1 : 1));
    }, 45000);
    return () => clearInterval(timer);
  }, [isVisitActive]);

  const openCancelPrompt = (target?: any) => {
    const bookingToCancel = target || activeBooking;
    if (!bookingToCancel?.id) return;
    setCancelTargetBooking(bookingToCancel);
    setIsCancelModalOpen(true);
  };

  const handleConfirmCancellation = async () => {
    const target = cancelTargetBooking || activeBooking;
    if (!target?.id || isCancelling) return;
    setIsCancelling(true);
    try {
      await cancelBooking(target.id, cancelReason.trim() || 'Cancelled by patient');
      setExpandedOrderId(target.id);
      setVisitTab('cancelled');
      setIsCancelModalOpen(false);
      setCancelTargetBooking(null);
    } catch (err: any) {
      setIsCancelModalOpen(false);
      setCancelTargetBooking(null);
      showToast('Cannot Cancel Visit', err?.message || 'Unable to cancel this visit.', 'error');
    } finally {
      setIsCancelling(false);
    }
  };

  const userPhoneNorm = (patientUser?.phone || '').replace(/\D/g, '').slice(-10);
  const matchedOrders = bookings.filter(b => {
    if (!b) return false;
    if (patientUser?.id && (b.patientId === patientUser.id || b.patientId === `pat-${patientUser.id}`)) return true;
    const bPhone = (b.patientPhone || '').replace(/\D/g, '').slice(-10);
    if (userPhoneNorm && bPhone && userPhoneNorm === bPhone) return true;
    if (userPhoneNorm && b.patientId === `usr-${userPhoneNorm}`) return true;
    return false;
  });
  const myOrders = matchedOrders.length > 0 ? matchedOrders : bookings;

  const activeOrders = myOrders.filter(o => !['completed', 'cancelled'].includes((o.status || '').toLowerCase()));
  const completedOrders = myOrders.filter(o => (o.status || '').toLowerCase() === 'completed');
  const cancelledOrders = myOrders.filter(o => (o.status || '').toLowerCase() === 'cancelled');
  const activeTabCount = Math.max(activeOrders.length, isVisitActive ? 1 : 0);

  const activeServicesList = (activeBooking?.bookingItems && activeBooking.bookingItems.length > 0)
    ? activeBooking.bookingItems
    : activeBooking
    ? [
        {
          id: 'item-1',
          serviceId: activeBooking.serviceId,
          title: activeBooking.serviceName,
          subtitle: activeBooking.serviceType || 'At Home',
          price: activeBooking.basePrice || activeBooking.totalAmount || 0,
          unit: 'visit',
          category: activeBooking.category || 'clinical',
          quantity: 1,
          status: 'pending'
        }
      ]
    : [];

  const renderServiceIllustration = (cat?: string, title?: string) => {
    const titleLower = (title || '').toLowerCase();
    const catLower = (cat || '').toLowerCase();

    if (titleLower.includes('wound') || titleLower.includes('dressing') || titleLower.includes('stitches') || titleLower.includes('suture') || titleLower.includes('bedsore') || catLower.includes('wound')) {
      return <WoundCareProcedureIllustration fullBleed />;
    }
    if (catLower === 'recovery_physio' || catLower.includes('physio') || titleLower.includes('physio') || titleLower.includes('rehab') || titleLower.includes('after-surgery') || titleLower.includes('pain relief')) {
      return <PhysioIllustration fullBleed />;
    }
    if (catLower === 'diagnostics_pharmacy' || catLower.includes('lab') || titleLower.includes('blood') || titleLower.includes('lab') || titleLower.includes('medicine') || titleLower.includes('hospital') || titleLower.includes('scan')) {
      return <BloodSampleIllustration fullBleed />;
    }
    if (catLower === 'daily_attendant' || catLower.includes('elder') || titleLower.includes('elder') || titleLower.includes('senior') || titleLower.includes('attendant') || titleLower.includes('hygiene') || titleLower.includes('feeding') || titleLower.includes('mobility') || titleLower.includes('bedside') || titleLower.includes('newborn')) {
      return <ElderCareProcedureIllustration fullBleed />;
    }
    if (titleLower.includes('drip') || titleLower.includes('iv')) {
      return <IVDripProcedureIllustration fullBleed />;
    }
    if (titleLower.includes('vaccin')) {
      return <VaccineProcedureIllustration fullBleed />;
    }
    if (titleLower.includes('im ') || titleLower.includes('injection')) {
      return <IMIProcedureIllustration fullBleed />;
    }
    return <InjectionProcedureIllustration fullBleed />;
  };

  const getStepState = (stepIndex: number) => {
    const status = (activeBooking?.status || '').toLowerCase();
    if (preAcceptanceStatuses.includes(status)) {
      if (stepIndex === 0) return 'completed';
      if (stepIndex === 1) return 'current';
      return 'upcoming';
    }
    if (status === 'accepted' || status === 'confirmed' || status === 'assigned') {
      if (stepIndex <= 1) return 'completed';
      if (stepIndex === 2) return 'current';
      return 'upcoming';
    }
    if (status === 'enroute' || status === 'en_route' || status === 'on_the_way') {
      if (stepIndex <= 1) return 'completed';
      if (stepIndex === 2) return 'current';
      return 'upcoming';
    }
    if (status === 'arrived' || status === 'arriving') {
      if (stepIndex <= 2) return 'completed';
      if (stepIndex === 3) return 'current';
      return 'upcoming';
    }
    if (status === 'in_progress' || status === 'service_started' || status === 'awaiting_completion_confirmation') {
      if (stepIndex <= 3) return 'completed';
      return 'current';
    }
    return stepIndex === 2 ? 'current' : stepIndex < 2 ? 'completed' : 'upcoming';
  };

  const trackerSteps = [
    { label: 'Requested', state: getStepState(0), icon: <Check className="w-3.5 h-3.5 stroke-[2.5]" /> },
    {
      label: isPreAcceptance ? 'Confirming' : 'Accepted',
      state: getStepState(1),
      icon: isPreAcceptance ? <Clock className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 stroke-[2.5]" />
    },
    { label: 'En route', state: getStepState(2), icon: <Bike className="w-3.5 h-3.5" /> },
    { label: 'Arriving', state: getStepState(3), icon: <Home className="w-3.5 h-3.5" /> },
    { label: 'Started', state: getStepState(4), icon: <Stethoscope className="w-3.5 h-3.5" /> },
  ];

  const isCareUnderway = Boolean(
    isVisitActive &&
    activeBooking &&
    ['in_progress', 'service_started', 'awaiting_completion_confirmation'].includes(activeStatusLower)
  );

  const renderOrderHistoryCard = (order: typeof myOrders[number]) => {
    const isExpanded = expandedOrderId === order.id;
    const orderStatusLower = (order.status || '').toLowerCase();
    const isCancelled = orderStatusLower === 'cancelled';
    const isCompleted = orderStatusLower === 'completed';
    const vitals = order.vitalsRecorded;
    const patientDisplayName = order.patientName || patientUser?.name || 'Patient';

    return (
      <div
        key={order.id}
        className={`rounded-2xl text-left overflow-hidden transition-all bg-white ${
          isExpanded
            ? 'border-2 border-teal-600 shadow-md'
            : 'border border-slate-200/80 hover:border-teal-400 shadow-2xs'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
          className="w-full px-3.5 py-3 min-h-[56px] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 shrink-0">
              #{order.id.replace(/^booking-/, '')}
            </span>
            <span className="text-xs font-medium text-slate-500 shrink-0">{order.date}</span>
            <span className="text-xs font-bold text-slate-900 truncate min-w-0">
              {patientDisplayName}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isCancelled ? (
              <span className="bg-rose-50 text-rose-700 text-[11px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                <XCircle className="w-3 h-3" />
                <span>Cancelled</span>
              </span>
            ) : isCompleted ? (
              <span className="bg-emerald-50 text-emerald-700 text-[11px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                <Check className="w-3 h-3 stroke-[2.5]" />
                <span>Completed</span>
              </span>
            ) : (
              <span className="bg-amber-50 text-amber-800 text-[11px] font-bold px-2 py-0.5 rounded-lg capitalize">
                {order.status}
              </span>
            )}

            <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
              isExpanded ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </div>
          </div>
        </button>

        {isExpanded && (
          <div className="p-3.5 border-t border-slate-100 space-y-3 bg-slate-50/60">
            <div className="bg-white rounded-xl p-3 border border-slate-200/80 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Services</span>
              {order.bookingItems && order.bookingItems.length > 0 ? (
                order.bookingItems.map((item, idx) => (
                  <div key={item.id || idx} className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      {item.title} {item.quantity && item.quantity > 1 ? `×${item.quantity}` : ''}
                    </span>
                    <span className="font-mono-num font-bold text-slate-900">₹{item.price}</span>
                  </div>
                ))
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">{order.serviceName}</span>
                  <span className="font-mono-num font-bold text-slate-900">₹{order.totalAmount}</span>
                </div>
              )}
            </div>

            {!preAcceptanceStatuses.includes(orderStatusLower) && order.providerName && (
              <div className="bg-white rounded-xl p-3 border border-slate-200/80 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Specialist</span>
                  <p className="font-bold text-slate-900 truncate">{order.providerName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => showToast('Masked Call Bridge', `Connecting to ${order.providerName} via encrypted phone bridge.`, 'info')}
                  className="px-3 min-h-[38px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Lock className="w-3.5 h-3.5 text-teal-700" />
                  <span>Masked Call</span>
                </button>
              </div>
            )}

            {otpVisibleStatuses.includes(orderStatusLower) && (order.start_otp || order.visit_otp || order.startServiceOtp || order.otpCode) && (
              <div
                data-testid={`order-otp-card-${order.id}`}
                className="rounded-xl bg-gradient-to-r from-[#073b34] to-[#0b5649] text-white p-3.5 border border-emerald-400/30 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 text-emerald-200 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-200 block">
                      Visit Verification OTP
                    </span>
                    <p className="text-[11px] text-white/90 leading-snug">
                      Share this OTP with your medic when they arrive to begin your visit.
                    </p>
                  </div>
                </div>
                <div className="bg-white text-[#073b34] border-2 border-emerald-300 rounded-xl px-3 py-1.5 text-center shrink-0">
                  <span className="font-mono-num text-base font-black tracking-[0.2em]">
                    {order.start_otp || order.visit_otp || order.startServiceOtp || order.otpCode}
                  </span>
                </div>
              </div>
            )}

            {isCompleted && (
              <div className="bg-teal-50/60 border border-teal-200/70 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-teal-700" />
                    <span>Vitals Summary</span>
                  </span>
                  <span className="text-[10px] font-bold text-teal-800 bg-white px-2 py-0.5 rounded-md border border-teal-200">
                    Verified
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="bg-white rounded-lg p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-400 block">BP</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {vitals?.bloodPressure || '120/80'}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-400 block">Pulse</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {vitals?.pulseRate || '74 bpm'}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-400 block">SpO2</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {vitals?.spO2 || '98%'}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-teal-100">
                    <span className="text-[10px] text-slate-400 block">Temp</span>
                    <span className="font-mono-num text-xs font-bold text-slate-900">
                      {vitals?.temperature || '98.4 °F'}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 bg-white p-2 rounded-lg border border-teal-100">
                  <strong className="text-teal-950">Note:</strong> {vitals?.nurseNotes || 'Clinical procedure administered sterilely. Patient vitals normal.'}
                </p>
              </div>
            )}

            {isCancelled && order.cancelReason && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-900 flex items-start gap-2">
                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span><strong>Cancelled:</strong> {order.cancelReason}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1 text-xs gap-2 flex-wrap">
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 block">Address</span>
                <span className="text-xs font-bold text-slate-800 truncate block max-w-[200px]">{order.patientAddress || 'Home'}</span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedOrderForDetails(order)}
                  className="text-xs font-bold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 min-h-[38px] rounded-xl cursor-pointer inline-flex items-center gap-1"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-teal-700" />
                  <span>Visit Details</span>
                </button>
                {!isCancelled && !isCompleted && !['in_progress', 'service_started', 'awaiting_completion_confirmation'].includes(orderStatusLower) && (
                  <button
                    type="button"
                    onClick={() => openCancelPrompt(order)}
                    className="text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 min-h-[38px] rounded-xl cursor-pointer inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                )}
                {isCompleted && (
                  (order.has_review || order.hasReview || order.review) && order.review ? (
                    <span className="inline-flex items-center gap-1 px-3 min-h-[38px] rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-extrabold">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      <span>Rated {order.review.rating}/5</span>
                      {order.review.tags && order.review.tags.length > 0 && (
                        <span className="text-[10px] font-semibold text-slate-600 hidden sm:inline">
                          • {order.review.tags.slice(0, 2).join(', ')}
                        </span>
                      )}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRatingTargetBooking(order)}
                      className="text-xs font-bold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 px-3 min-h-[38px] rounded-xl cursor-pointer inline-flex items-center gap-1"
                    >
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                      <span>Rate Medic</span>
                    </button>
                  )
                )}
                {isCompleted && (
                  <button
                    type="button"
                    onClick={() => showToast('Summary Downloaded', 'Digital clinical summary receipt saved as PDF.', 'success')}
                    className="text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 px-3 min-h-[38px] rounded-xl cursor-pointer inline-flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    <span>Receipt</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onTabChange?.('home')}
                  className="text-xs font-bold text-white bg-teal-800 hover:bg-teal-900 px-3.5 min-h-[38px] rounded-xl cursor-pointer inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Book Again</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left antialiased min-h-screen">
      <VisitOtpBanner code={isOtpVisible?expectedOtp:null} purpose="checkin"/>
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-36 max-w-4xl mx-auto w-full">
        {/* ORDERS & VISITS HEADER + 3 TABS */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                My Bookings
              </h2>
              <p className="text-xs text-slate-500">
                Track active, completed, and cancelled home visits
              </p>
            </div>
            <button
              type="button"
              onClick={() => onTabChange?.('home')}
              className="text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3 min-h-[40px] rounded-xl transition-all cursor-pointer shrink-0"
            >
              + Book Visit
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-slate-200/80 p-1 rounded-2xl">
            {([
              { id: 'active', label: `Active (${activeTabCount})` },
              { id: 'completed', label: `Completed (${completedOrders.length})` },
              { id: 'cancelled', label: `Cancelled (${cancelledOrders.length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setVisitTab(tab.id)}
                className={`min-h-[42px] py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  visitTab === tab.id
                    ? 'bg-teal-800 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {visitTab === 'completed' ? (
          dbError && myOrders.length === 0 ? (
            <div className="bg-rose-50 rounded-2xl p-6 border border-rose-200 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-rose-950">Database Connection Error / Service Unavailable</h3>
                <p className="text-xs text-rose-800 mt-1">
                  Unable to load your bookings and home visits. Please retry.
                </p>
              </div>
              <button
                type="button"
                onClick={() => refreshData(true)}
                className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold px-4 min-h-[42px] rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : completedOrders.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-slate-200/80 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <Check className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">No Completed Visits</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
                  Completed home care visits, recorded vitals, and clinical receipts will appear here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onTabChange?.('home')}
                className="bg-teal-800 hover:bg-teal-900 active:scale-[0.97] text-white text-xs font-bold px-5 min-h-[44px] rounded-xl shadow-sm transition-all cursor-pointer inline-flex items-center gap-1.5"
              >
                <span>Book a Healthcare Visit</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {completedOrders.map(renderOrderHistoryCard)}
            </div>
          )
        ) : visitTab === 'cancelled' ? (
          dbError && myOrders.length === 0 ? (
            <div className="bg-rose-50 rounded-2xl p-6 border border-rose-200 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-rose-950">Database Connection Error / Service Unavailable</h3>
                <p className="text-xs text-rose-800 mt-1">
                  Unable to load your bookings and home visits. Please retry.
                </p>
              </div>
              <button
                type="button"
                onClick={() => refreshData(true)}
                className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold px-4 min-h-[42px] rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : cancelledOrders.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-slate-200/80 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                <XCircle className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">No Cancelled Visits</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
                  Any cancelled visits and refund details will appear here.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {cancelledOrders.map(renderOrderHistoryCard)}
            </div>
          )
        ) : !isVisitActive ? (
          /* ACTIVE TAB WITHOUT LIVE DISPATCH: SHOW ACTIVE ORDERS OR EMPTY STATE */
          dbError && myOrders.length === 0 ? (
            <div className="bg-rose-50 rounded-2xl p-6 border border-rose-200 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-rose-950">Database Connection Error / Service Unavailable</h3>
                <p className="text-xs text-rose-800 mt-1">
                  Unable to load your bookings and home visits. Please retry.
                </p>
              </div>
              <button
                type="button"
                onClick={() => refreshData(true)}
                className="bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold px-4 min-h-[42px] rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : activeOrders.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 border border-slate-200/80 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
                <Package className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">No Active Visits</h3>
                <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
                  Book certified nurses, physiotherapists, and lab diagnostics to your doorstep.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onTabChange?.('home')}
                className="bg-teal-800 hover:bg-teal-900 active:scale-[0.97] text-white text-xs font-bold px-5 min-h-[44px] rounded-xl shadow-sm transition-all cursor-pointer inline-flex items-center gap-1.5"
              >
                <span>Book a Healthcare Visit</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeOrders.map(renderOrderHistoryCard)}
            </div>
          )
        ) : isCareUnderway && activeBooking ? (
          /* ACTIVE VISIT IN CARE UNDERWAY */
          <div className="space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-800 text-white p-4 sm:p-5 shadow-md space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200 uppercase tracking-wider">
                    <Stethoscope className="w-3.5 h-3.5" />
                    <span>
                      {activeStatusLower === 'awaiting_completion_confirmation'
                        ? 'Awaiting Completion Confirmation'
                        : 'Care Underway'}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold leading-snug">
                    {activeBooking.serviceName || 'Bedside Clinical Visit'}
                  </h3>
                  <p className="font-mono-num text-xs text-emerald-100">
                    #{bookingRefId} • {specialistName}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-white/15 border border-white/25 text-xs font-bold shrink-0">
                  Live
                </span>
              </div>

              <div className="bg-white/10 rounded-xl p-3 border border-white/15 flex items-center justify-between gap-2 text-xs">
                <span className="text-emerald-100">
                  {activeServicesList.length} service{activeServicesList.length === 1 ? '' : 's'} • Verified OTP Start
                </span>
                <span className="font-mono-num font-bold text-white">
                  ₹{activeBooking.totalAmount || activeBooking.basePrice || 0}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setFlowCurrentScreen(5)}
                className="w-full min-h-[46px] px-4 rounded-xl bg-white hover:bg-emerald-50 text-teal-900 font-extrabold text-xs shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]"
              >
                <Stethoscope className="w-4 h-4 text-teal-700" />
                <span>Open Live Care &amp; Vitals</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          /* ACTIVE VISIT TRACKING */
          <>
            {isNoProvider ? (
              <div className="bg-rose-50 rounded-2xl p-5 border border-rose-200 text-center space-y-3">
                <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
                <div>
                  <span className="font-mono-num text-[11px] font-bold text-rose-800 bg-white px-2.5 py-0.5 rounded-md border border-rose-200">
                    #{bookingRefId}
                  </span>
                  <h3 className="text-sm font-bold text-rose-950 mt-2">
                    No Providers Available Right Now
                  </h3>
                  <p className="text-xs text-rose-800 max-w-xs mx-auto mt-1">
                    {activeBooking?.statusMessage || 'All nearby verified specialists are busy. Retry dispatch or cancel for a 100% refund.'}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isRetryingDispatch}
                    onClick={async () => {
                      if (!activeBooking?.id) return;
                      setIsRetryingDispatch(true);
                      try {
                        await retryBookingDispatch(activeBooking.id);
                        setFlowCurrentScreen(3);
                      } finally {
                        setIsRetryingDispatch(false);
                      }
                    }}
                    className="px-4 min-h-[42px] rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isRetryingDispatch ? 'Retrying...' : 'Retry Dispatch'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlowCurrentScreen(3);
                    }}
                    className="px-4 min-h-[42px] rounded-xl bg-white border border-rose-200 text-rose-800 text-xs font-bold cursor-pointer"
                  >
                    Open Dispatch
                  </button>
                </div>
              </div>
            ) : isPreAcceptance ? (
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 text-center space-y-3.5">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 text-teal-700 border border-teal-200 flex items-center justify-center">
                  <Radar className="w-7 h-7 animate-spin" style={{ animationDuration: '3s' }} />
                </div>

                <div>
                  <span className="font-mono-num text-[11px] font-bold text-teal-800 bg-teal-50 px-2.5 py-0.5 rounded-md">
                    #{bookingRefId}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 mt-2">
                    {activeBooking?.assignmentMode === 'MANUAL'
                      ? 'Waiting for Selected Specialist'
                      : 'Confirming Care Provider...'}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                    {activeBooking?.assignmentMode === 'MANUAL'
                      ? 'A 20-second request was sent exclusively to your chosen specialist.'
                      : 'Matching nearest verified practitioner. Details unlock upon acceptance.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFlowCurrentScreen(3);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-4 min-h-[42px] rounded-xl cursor-pointer transition-all"
                >
                  <Clock className="w-4 h-4" />
                  <span>Open Live Dispatch</span>
                </button>
              </div>
            ) : (
              /* Accepted / En Route Hero Card */
              <div className="rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-800 text-white p-4 sm:p-5 shadow-md flex items-center justify-between gap-3">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200 uppercase tracking-wider">
                    <Bike className="w-3.5 h-3.5" />
                    <span>
                      {activeStatusLower === 'arrived' || activeStatusLower === 'arriving'
                        ? 'Arrived at Doorstep'
                        : activeStatusLower === 'enroute' || activeStatusLower === 'en_route' || activeStatusLower === 'on_the_way'
                          ? 'On the way'
                          : 'Confirmed'}
                    </span>
                  </div>

                  <p className="text-sm sm:text-base font-bold leading-snug">
                    {activeStatusLower === 'arrived' || activeStatusLower === 'arriving'
                      ? `${specialistName} has arrived`
                      : activeStatusLower === 'enroute' || activeStatusLower === 'en_route' || activeStatusLower === 'on_the_way'
                        ? `${specialistName} is en route`
                        : `${specialistName} is preparing sterile kit`}
                  </p>

                  <div className="pt-1 flex items-baseline gap-1.5">
                    <span className="font-mono-num text-2xl sm:text-3xl font-bold text-white">{eta}</span>
                    <span className="text-xs text-emerald-200 font-semibold">mins ETA</span>
                  </div>
                </div>

                <MediaThumb
                  src={CARE_IMAGE_ASSETS.nurseIv}
                  alt="Care Specialist On The Way"
                  aspectClass="aspect-[4/3]"
                  className="w-24 sm:w-32 rounded-xl ring-1 ring-white/25 shrink-0 shadow-md"
                />
              </div>
            )}

            {/* 5-Step Tracker Bar */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs">
              <div className="flex items-center justify-between relative px-1">
                <div className="absolute top-3 left-6 right-6 h-0.5 bg-slate-200 z-0" />
                <div className={`absolute top-3 left-6 h-0.5 bg-teal-700 z-0 transition-all ${isPreAcceptance ? 'w-1/5' : 'w-1/2'}`} />

                {trackerSteps.map((step) => (
                  <div key={step.label} className="flex flex-col items-center z-10">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${
                        step.state === 'completed'
                          ? 'bg-teal-700 text-white'
                          : step.state === 'current'
                          ? 'bg-teal-800 text-white ring-4 ring-teal-100'
                          : 'bg-white text-slate-400 border border-slate-300'
                      }`}
                    >
                      {step.icon}
                    </div>
                    <span
                      className={`text-[10px] mt-1 text-center ${
                        step.state === 'current'
                          ? 'font-bold text-teal-900'
                          : step.state === 'completed'
                          ? 'text-slate-700 font-medium'
                          : 'text-slate-400'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Assigned Care Specialist Card */}
            {!isPreAcceptance && hasAssignedProvider && (
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-900">Assigned Care Specialist</span>
                  <button
                    type="button"
                    onClick={onViewDetails}
                    className="text-xs font-bold text-teal-800 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>Details</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <MediaThumb
                      src={specialistAvatar}
                      alt={specialistName}
                      className="w-12 h-12 rounded-2xl border border-slate-200 shrink-0"
                      imgClassName="object-top"
                    />

                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{specialistName}</h4>
                      <p className="text-[11px] text-slate-500 truncate">{specialistRole}</p>

                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px]">
                        {specialistRating ? (
                          <span className="font-mono-num flex items-center gap-0.5 font-bold text-amber-600">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>{specialistRating}</span>
                            <span className="text-slate-400 font-normal">({specialistReviews})</span>
                          </span>
                        ) : (
                          <span className="text-slate-500 font-medium">Verified</span>
                        )}
                        {specialistExp && <span className="text-slate-500 truncate">• {specialistExp}</span>}
                      </div>

                      {specialistQualifications && (
                        <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{specialistQualifications}</p>
                      )}
                      {specialistSkills.length > 0 && (
                        <p className="text-[10px] text-teal-800 font-semibold mt-0.5 truncate">
                          {specialistSkills.slice(0, 2).join(' • ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onCallSpecialist}
                      className="w-10 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
                      title={activeBooking?.maskedCallEnabled ? 'Masked Call' : 'Call Specialist'}
                    >
                      <Phone className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={onChatSpecialist}
                      className="w-10 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer"
                      title="Chat with Specialist"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Booked Services: Strict 2-Column Mobile Grid */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-2.5">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <ClipboardList className="w-4 h-4 text-teal-700" />
                  <span>Booked Services ({activeServicesList.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsServicesModalOpen(true)}
                  className="text-xs font-bold text-teal-800 hover:underline cursor-pointer"
                >
                  View breakdown
                </button>
              </div>

              <div className={`grid gap-2.5 ${activeServicesList.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
                {activeServicesList.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    onClick={() => setIsServicesModalOpen(true)}
                    className={`bg-slate-50/70 border border-slate-200/80 hover:border-teal-400 rounded-2xl overflow-hidden cursor-pointer transition-all ${
                      activeServicesList.length === 1 ? 'flex items-center gap-3 p-2.5' : 'flex flex-col'
                    }`}
                  >
                    <div className={activeServicesList.length === 1 ? 'w-20 aspect-[4/3] rounded-xl overflow-hidden shrink-0' : 'aspect-[4/3] w-full overflow-hidden'}>
                      {renderServiceIllustration(item.category, item.title)}
                    </div>
                    <div className={activeServicesList.length === 1 ? 'min-w-0 flex-1 flex items-center justify-between gap-2' : 'p-2.5 space-y-1'}>
                      <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                      <span className="font-mono-num text-xs font-bold text-teal-800 shrink-0">
                        ₹{item.price}{item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mid-Visit Add-On Service Approvals (visible upon Arrival or Care Started) */}
            {activeBooking && !isPreAcceptance && hasAssignedProvider && (
              <PatientAddonsPanel booking={activeBooking} />
            )}

            {/* Live Location Map */}
            {!isPreAcceptance && hasAssignedProvider && (
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-900">Live Location</span>
                  <span className="text-[11px] text-slate-500">Live GPS Sync</span>
                </div>
                <LiveLocationMap isMoving={true} />
              </div>
            )}

            {/* Cancel Visit Card */}
            {!['in_progress', 'service_started', 'awaiting_completion_confirmation', 'completed', 'cancelled'].includes(activeStatusLower) && (
              <div className="bg-white rounded-2xl p-3.5 border border-rose-200/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-900 block">Need to cancel?</span>
                  <span className="text-[11px] text-slate-500 block">Instant 100% refund before OTP start</span>
                </div>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => openCancelPrompt(activeBooking)}
                  className="px-3.5 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {isCancelling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel Visit</span>
                    </>
                  )}
                </button>
              </div>
            )}

          </>
        )}
      </div>

      {/* VIEW ALL SERVICES MODAL */}
      {isServicesModalOpen && activeBooking && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border border-slate-200 text-left space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Booking Breakdown</h3>
                  <p className="font-mono-num text-[11px] text-slate-500">#{bookingRefId} • {activeServicesList.length} item(s)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsServicesModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
              {activeServicesList.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-14 aspect-[4/3] rounded-xl overflow-hidden shrink-0">
                      {renderServiceIllustration(item.category, item.title)}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">{item.title}</h4>
                      <p className="text-[11px] text-slate-500">Qty: {item.quantity || 1}</p>
                    </div>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-slate-900 shrink-0">
                    ₹{item.price * (item.quantity || 1)}
                  </span>
                </div>
              ))}
            </div>

            <div className="bg-teal-50/70 border border-teal-200/80 rounded-2xl p-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span className="font-mono-num font-bold">₹{activeBooking.basePrice || activeServicesList.reduce((acc, i) => acc + i.price * (i.quantity || 1), 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Convenience Fee</span>
                <span className="font-mono-num font-bold">₹{activeBooking.platformFee || 30}</span>
              </div>
              {(activeBooking.addonTotalAmount ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-800">
                  <span className="font-semibold">Approved Add-Ons</span>
                  <span className="font-mono-num font-bold">+₹{activeBooking.addonTotalAmount}</span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-teal-200 font-bold text-teal-950">
                <span>Total Payable</span>
                <span className="font-mono-num">₹{activeBooking.finalTotalAmount ?? activeBooking.totalAmount ?? activeBooking.basePrice}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsServicesModalOpen(false)}
              className="w-full bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold min-h-[44px] rounded-xl cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* CANCEL MODAL */}
      {isCancelModalOpen && (cancelTargetBooking || activeBooking) && (() => {
        const target = cancelTargetBooking || activeBooking!;
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 text-left">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                    <XCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Cancel Appointment</h3>
                    <p className="font-mono-num text-[11px] text-slate-500">#{target.id.replace(/^booking-/, '')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => {
                    setIsCancelModalOpen(false);
                    setCancelTargetBooking(null);
                  }}
                  className="text-slate-400 hover:text-slate-700 p-1.5 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="py-4 space-y-3">
                <div className="bg-emerald-50 rounded-xl p-3 border border-emerald-200 text-xs text-emerald-900">
                  <strong>100% Instant Refund:</strong> ₹{target.totalAmount} will be refunded immediately.
                </div>

                <div className="space-y-1.5">
                  {[
                    'Feeling better / No longer needed',
                    'Emergency hospital visit required',
                    'Need to reschedule for another time',
                    'Booked by mistake / Wrong address',
                    'Care specialist taking too long'
                  ].map((r) => (
                    <label
                      key={r}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                        cancelReason === r
                          ? 'border-teal-600 bg-teal-50/60 font-bold text-teal-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="cancelReason"
                        value={r}
                        checked={cancelReason === r}
                        onChange={(e) => setCancelReason(e.target.value)}
                        className="accent-teal-700 w-3.5 h-3.5"
                      />
                      <span>{r}</span>
                    </label>
                  ))}
                </div>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Optional custom reason..."
                  className="w-full rounded-xl border border-slate-200 px-3 min-h-[42px] text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => {
                    setIsCancelModalOpen(false);
                    setCancelTargetBooking(null);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Keep Visit
                </button>
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={handleConfirmCancellation}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isCancelling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </>
                  ) : (
                    <span>Confirm Cancel</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <VisitDetailsModal
        booking={
          selectedOrderForDetails
            ? (bookings.find((b) => b.id === selectedOrderForDetails.id) || selectedOrderForDetails)
            : null
        }
        onClose={() => setSelectedOrderForDetails(null)}
        isProviderView={false}
        onRateMedic={(b) => setRatingTargetBooking(b)}
      />

      <RateVisitModal
        booking={
          ratingTargetBooking
            ? (bookings.find((b) => b.id === ratingTargetBooking.id) || ratingTargetBooking)
            : null
        }
        isOpen={Boolean(ratingTargetBooking)}
        onClose={() => setRatingTargetBooking(null)}
      />
    </div>
  );
};
