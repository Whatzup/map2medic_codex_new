import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  UserCheck,
  ShieldCheck,
  MapPin,
  Clock,
  Bell,
  Check,
  ArrowRight,
  Star,
  Zap,
  Users,
  AlertCircle,
  RotateCcw,
  Timer,
  XCircle,
  Loader2
} from 'lucide-react';
import { HeaderBar } from './HeaderBar';
import { RadarScanner } from './RadarScanner';
import { MediaThumb, CARE_IMAGE_ASSETS } from './MedicalIllustrations';
import { useCareX } from '../../context/CareXContext';

const DISPATCH_CRITERIA_LABELS = [
  { id: 'skills', title: 'Skills & Expertise', desc: 'Matching certified nursing specialists' },
  { id: 'service', title: 'Service Ability', desc: 'Verifying sterile kit capability' },
  { id: 'distance', title: 'Distance', desc: 'Finding nearest available clinicians' },
  { id: 'availability', title: 'Availability', desc: 'Confirming instant slot readiness' },
] as const;

interface Screen3AssignmentProps {
  bookingId?: string;
  onSpecialistAssigned?: () => void;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  deliveryAddress?: string;
}

interface RequestState {
  status: 'NONE' | 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REJECTED' | 'NO_PROVIDER_AVAILABLE' | 'CANCELLED';
  remainingSeconds: number;
  requestId?: string;
  attemptNumber?: number;
  passNumber?: number;
  message?: string;
  providerId?: string;
  selectedProviderId?: string;
  selectedProviderSummary?: {
    id?: string;
    name?: string;
    title?: string;
    avatar?: string;
  } | null;
  provider?: any;
}

export const Screen3Assignment: React.FC<Screen3AssignmentProps> = ({
  bookingId = '',
  onSpecialistAssigned,
  onAddressClick,
  onCallSupportClick,
  deliveryAddress
}) => {
  const {
    activeBooking,
    providers,
    fetchEligibleProviders,
    sendBookingRequestToProvider,
    checkBookingRequestStatus,
    switchToAutoAssign,
    retryBookingDispatch,
    cancelBooking,
    refreshData,
    subscribeRealtimeEvent,
    isRealtimeConnected,
    showToast
  } = useCareX();

  const currentBookingId = bookingId || activeBooking?.id || '';
  const currentMode = (activeBooking?.assignmentMode || 'AUTO').toUpperCase();

  const [assignmentMode, setAssignmentMode] = useState<'AUTO' | 'MANUAL'>(currentMode as 'AUTO' | 'MANUAL');
  const [eligibleProviders, setEligibleProviders] = useState<any[]>([]);
  const [isLoadingProviders, setIsLoadingProviders] = useState(false);
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [requestState, setRequestState] = useState<RequestState>({
    status: 'NONE',
    remainingSeconds: 0
  });
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [isRetryingDispatch, setIsRetryingDispatch] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Feeling better / No longer needed');
  const hasTransitionedRef = useRef(false);
  const wasConnectedRef = useRef(isRealtimeConnected);

  useEffect(() => {
    if (activeBooking?.assignmentMode) {
      setAssignmentMode(activeBooking.assignmentMode);
    }
  }, [activeBooking?.assignmentMode]);

  const loadEligibleProviders = useCallback(async () => {
    setIsLoadingProviders(true);
    setProvidersError(null);
    try {
      const serviceIds: string[] = [];
      if (activeBooking?.bookingItems && Array.isArray(activeBooking.bookingItems)) {
        activeBooking.bookingItems.forEach((item: any) => {
          if (item.serviceId) serviceIds.push(item.serviceId);
        });
      }
      if (serviceIds.length === 0 && activeBooking?.serviceId) {
        serviceIds.push(activeBooking.serviceId);
      }
      const data = await fetchEligibleProviders(serviceIds, undefined, undefined, currentBookingId || undefined, 'choose');
      setEligibleProviders(Array.isArray(data) ? data : []);
    } catch (e: any) {
      console.warn('Failed to load eligible providers:', e);
      setEligibleProviders([]);
      setProvidersError(e?.message || 'Database Connection Error / Service Unavailable');
    } finally {
      setIsLoadingProviders(false);
    }
  }, [activeBooking, currentBookingId, fetchEligibleProviders]);

  useEffect(() => {
    if (assignmentMode === 'MANUAL') {
      loadEligibleProviders();
    }
  }, [assignmentMode, loadEligibleProviders]);

  const pollRequestStatus = useCallback(async () => {
    if (!currentBookingId) return;
    const statusData = await checkBookingRequestStatus(currentBookingId);
    if (statusData && statusData.status) {
      setRequestState({
        status: statusData.status,
        remainingSeconds: statusData.remainingSeconds || 0,
        requestId: statusData.requestId,
        attemptNumber: statusData.attemptNumber,
        passNumber: statusData.passNumber,
        message: statusData.message,
        providerId: statusData.providerId,
        selectedProviderId: statusData.selectedProviderId,
        selectedProviderSummary: statusData.selectedProviderSummary || null,
        provider: statusData.provider
      });

      const resolvedSelectedId = statusData.providerId || statusData.selectedProviderId;
      if (resolvedSelectedId && (statusData.status === 'ACCEPTED' || (statusData.assignmentMode || assignmentMode) === 'MANUAL')) {
        setSelectedProviderId(resolvedSelectedId);
      }

      if (
        statusData.status === 'REJECTED' ||
        statusData.status === 'EXPIRED' ||
        statusData.status === 'NO_PROVIDER_AVAILABLE'
      ) {
        loadEligibleProviders();
      }

      if (statusData.status === 'ACCEPTED' && !hasTransitionedRef.current) {
        hasTransitionedRef.current = true;
        await refreshData();
        showToast('Specialist Confirmed!', `${statusData.provider?.name || 'Care Specialist'} accepted your visit.`, 'success');
        setTimeout(() => {
          onSpecialistAssigned?.();
        }, 900);
      }
    }
  }, [currentBookingId, checkBookingRequestStatus, assignmentMode, loadEligibleProviders, refreshData, showToast, onSpecialistAssigned]);

  // Fetch initial snapshot once on mount / booking change
  useEffect(() => {
    if (!currentBookingId) return;
    hasTransitionedRef.current = false;
    pollRequestStatus();
  }, [currentBookingId, pollRequestStatus]);

  // Re-sync once when WebSocket reconnects after a drop
  useEffect(() => {
    const justReconnected = !wasConnectedRef.current && isRealtimeConnected;
    wasConnectedRef.current = isRealtimeConnected;
    if (justReconnected && currentBookingId) {
      pollRequestStatus();
    }
  }, [isRealtimeConnected, currentBookingId, pollRequestStatus]);

  // Subscribe to real-time WebSocket dispatch & booking events
  useEffect(() => {
    if (!currentBookingId) return;
    return subscribeRealtimeEvent((event) => {
      const eventBookingId = event.bookingId || event.booking?.id;
      if (eventBookingId !== currentBookingId) return;

      if (event.type === 'dispatch_offer' || event.type === 'dispatch_rerouted') {
        const nextRemaining = Number(event.remainingSeconds ?? event.expiresInSeconds ?? 20);
        const mode = (event.assignmentMode || assignmentMode).toUpperCase();
        setRequestState((prev) => ({
          ...prev,
          status: 'PENDING',
          remainingSeconds: Number.isFinite(nextRemaining) && nextRemaining > 0 ? nextRemaining : 20,
          requestId: event.requestId || prev.requestId,
          attemptNumber: event.attemptNumber ?? prev.attemptNumber,
          passNumber: event.passNumber ?? prev.passNumber,
          message: event.message || prev.message,
          selectedProviderId: mode === 'MANUAL' ? (event.providerId || prev.selectedProviderId) : undefined,
          selectedProviderSummary: (event as any).selectedProviderSummary || prev.selectedProviderSummary || null,
        }));
        if (mode === 'MANUAL' && event.providerId) {
          setSelectedProviderId(event.providerId);
        }
      } else if (event.type === 'dispatch_expired') {
        setRequestState((prev) =>
          prev.status === 'ACCEPTED'
            ? prev
            : {
                ...prev,
                status: 'EXPIRED',
                remainingSeconds: 0,
                message: event.message || 'No response within the 20-second window.',
              }
        );
        loadEligibleProviders();
      } else if (event.type === 'booking_declined') {
        setRequestState((prev) =>
          prev.status === 'ACCEPTED'
            ? prev
            : {
                ...prev,
                status: 'REJECTED',
                remainingSeconds: 0,
                message: event.message || 'The practitioner declined this request.',
              }
        );
        loadEligibleProviders();
      } else if (event.type === 'no_provider_available') {
        setRequestState((prev) => ({
          ...prev,
          status: 'NO_PROVIDER_AVAILABLE',
          remainingSeconds: 0,
          message: event.message || 'No providers are currently available. Please retry or choose another specialist.',
        }));
        loadEligibleProviders();
      } else if (event.type === 'booking_accepted') {
        const acceptedProvider = event.provider || (event.booking?.providerId ? {
          id: event.booking.providerId,
          name: event.booking.providerName,
          title: event.booking.providerTitle,
          avatar: event.booking.providerAvatar,
        } : undefined);
        setRequestState((prev) => ({
          ...prev,
          status: 'ACCEPTED',
          remainingSeconds: 0,
          providerId: event.providerId || event.booking?.providerId,
          provider: acceptedProvider || prev.provider,
        }));
        if (event.providerId) {
          setSelectedProviderId(event.providerId);
        }
        if (!hasTransitionedRef.current) {
          hasTransitionedRef.current = true;
          showToast(
            'Specialist Confirmed!',
            `${acceptedProvider?.name || event.providerName || 'Care Specialist'} accepted your visit.`,
            'success'
          );
          setTimeout(() => {
            onSpecialistAssigned?.();
          }, 900);
        }
      } else if (event.type === 'booking_cancelled') {
        setRequestState((prev) => ({
          ...prev,
          status: 'CANCELLED',
          remainingSeconds: 0,
        }));
      }
    });
  }, [currentBookingId, assignmentMode, subscribeRealtimeEvent, loadEligibleProviders, showToast, onSpecialistAssigned]);

  // Purely client-side 1s visual countdown tick while offer is PENDING
  useEffect(() => {
    if (requestState.status !== 'PENDING' || requestState.remainingSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setRequestState((prev) => {
        if (prev.status !== 'PENDING' || prev.remainingSeconds <= 0) return prev;
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [requestState.status, requestState.remainingSeconds > 0]);

  useEffect(() => {
    const s = (activeBooking?.status || '').toLowerCase();
    if (!hasTransitionedRef.current && ['accepted', 'assigned', 'enroute', 'en_route', 'on_the_way', 'arrived', 'in_progress'].includes(s)) {
      hasTransitionedRef.current = true;
      setTimeout(() => {
        onSpecialistAssigned?.();
      }, 600);
    }
  }, [activeBooking?.status, onSpecialistAssigned]);

  const handleSendRequest = async (providerId: string) => {
    if (!currentBookingId || isSubmittingRequest) return;
    setIsSubmittingRequest(true);
    setSelectedProviderId(providerId);
    const chosenProv = eligibleProviders.find((p) => p.id === providerId);
    try {
      const res = await sendBookingRequestToProvider(currentBookingId, providerId);
      if (res && res.success) {
        setRequestState({
          status: 'PENDING',
          remainingSeconds: 20,
          requestId: res.requestId,
          attemptNumber: res.attemptNumber || 1,
          selectedProviderId: providerId,
          selectedProviderSummary: chosenProv
            ? {
                id: chosenProv.id,
                name: chosenProv.name,
                title: chosenProv.title,
                avatar: chosenProv.avatar,
              }
            : null,
          message: res.message,
        });
      } else {
        setRequestState({ status: 'REJECTED', remainingSeconds: 0, message: res?.error || 'Selected provider is no longer available.' });
        loadEligibleProviders();
      }
    } catch (err) {
      console.warn('Error sending request:', err);
      loadEligibleProviders();
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleSwitchToAuto = async () => {
    if (!currentBookingId) return;
    setAssignmentMode('AUTO');
    setSelectedProviderId(null);
    setRequestState({ status: 'PENDING', remainingSeconds: 20, message: 'Finding and confirming your care provider...' });
    const res = await switchToAutoAssign(currentBookingId);
    if (!res || (res.status || '').toUpperCase() === 'NO_PROVIDER_AVAILABLE') {
      setRequestState({
        status: 'NO_PROVIDER_AVAILABLE',
        remainingSeconds: 0,
        message: res?.message || 'No providers are currently available. Please retry or select from available specialists.',
      });
      loadEligibleProviders();
      return;
    }
    pollRequestStatus();
  };

  const handleRetryDispatch = async () => {
    if (!currentBookingId || isRetryingDispatch) return;
    setIsRetryingDispatch(true);
    try {
      const res = await retryBookingDispatch(currentBookingId);
      const resStatus = (res?.status || '').toUpperCase();
      if (!res || resStatus === 'NO_PROVIDER_AVAILABLE') {
        setRequestState({
          status: 'NO_PROVIDER_AVAILABLE',
          remainingSeconds: 0,
          message: res?.message || 'No providers are currently available.',
        });
        loadEligibleProviders();
      } else {
        setRequestState({
          status: 'PENDING',
          remainingSeconds: 20,
          requestId: res?.requestId,
          message: res?.message,
        });
      }
      pollRequestStatus();
    } finally {
      setIsRetryingDispatch(false);
    }
  };

  const handleCancelFromAssignment = async () => {
    const targetId = activeBooking?.id || currentBookingId;
    if (!targetId || isCancelling) return;
    setIsCancelling(true);
    try {
      await cancelBooking(targetId, cancelReason.trim() || 'Cancelled during specialist matching');
      setIsCancelModalOpen(false);
    } catch (err: any) {
      setIsCancelModalOpen(false);
      showToast('Cannot Cancel Visit', err?.message || 'Unable to cancel this visit.', 'error');
    } finally {
      setIsCancelling(false);
    }
  };

  const activeStatusLower = (activeBooking?.status || '').toLowerCase();
  const isAccepted = requestState.status === 'ACCEPTED' || ['accepted', 'assigned', 'enroute', 'en_route', 'on_the_way', 'arrived', 'in_progress'].includes(activeStatusLower);
  const isNoProviderAvailable = !isAccepted && (requestState.status === 'NO_PROVIDER_AVAILABLE' || activeStatusLower === 'no_provider_available');

  // Strict privacy: ONLY read accepted provider details AFTER acceptance
  const confirmedProvider = isAccepted
    ? (requestState.provider || (activeBooking?.providerId ? providers.find(p => p.id === activeBooking.providerId) : undefined))
    : undefined;
  const confirmedName = isAccepted ? (confirmedProvider?.name || activeBooking?.providerName || 'Care Specialist') : 'Matching in Progress';
  const confirmedTitle = isAccepted ? (confirmedProvider?.title || activeBooking?.providerTitle || 'Registered Nurse (RN)') : 'Verified Dispatch';
  const confirmedAvatar = isAccepted ? (confirmedProvider?.avatar || activeBooking?.providerAvatar || CARE_IMAGE_ASSETS.vitalsCheckup) : CARE_IMAGE_ASSETS.vitalsCheckup;

  const steps = [
    { label: 'Confirmed', state: 'completed' },
    { label: isAccepted ? 'Accepted' : 'Matching', state: isAccepted ? 'completed' : 'current' },
    { label: 'On the way', state: isAccepted ? 'current' : 'upcoming' },
    { label: 'Arriving', state: 'upcoming' },
    { label: 'Care Started', state: 'upcoming' },
  ];

  const isPending = !isAccepted && !isNoProviderAvailable && requestState.status === 'PENDING';
  const isExpired = !isAccepted && !isNoProviderAvailable && requestState.status === 'EXPIRED';
  const isRejected = !isAccepted && !isNoProviderAvailable && requestState.status === 'REJECTED';
  const isFailed = isExpired || isRejected;

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left min-h-screen">
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-36 max-w-4xl mx-auto w-full">

        {/* Hero Status Card */}
        <div className="rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-800 text-white p-4 sm:p-5 shadow-md flex items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono-num text-[11px] font-bold text-emerald-200">#{currentBookingId}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider bg-white/15 px-2 py-0.5 rounded">
                {assignmentMode === 'MANUAL' ? 'Self-Selection' : 'Auto-Assign'}
              </span>
            </div>
            <h2 className="text-base sm:text-xl font-bold leading-snug">
              {isAccepted
                ? 'Specialist Confirmed'
                : isNoProviderAvailable
                ? 'All Nearby Providers Busy'
                : 'Booking Confirmed'}
            </h2>
            <p className="text-xs text-teal-100/90 leading-relaxed">
              {isAccepted
                ? `${confirmedName} accepted your visit.`
                : isNoProviderAvailable
                ? 'Nearby clinicians are busy right now. Tap Retry Dispatch below.'
                : assignmentMode === 'MANUAL'
                ? 'Select a verified clinician below for a 20-second direct request.'
                : 'Matching your visit with the nearest verified clinician.'}
            </p>
          </div>

          <div className="shrink-0">
            {isAccepted ? (
              <MediaThumb
                src={confirmedAvatar}
                alt={confirmedName}
                aspectClass="aspect-[4/3]"
                imgClassName="object-top"
                className="w-24 sm:w-28 rounded-xl ring-1 ring-white/25 shadow-md"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl border border-white/20 bg-white/10 flex items-center justify-center">
                <ShieldCheck className="w-8 h-8 text-emerald-200" />
              </div>
            )}
          </div>
        </div>

        {/* 5-Step Process Tracker */}
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between relative">
            <div className="absolute top-3 left-4 right-4 h-0.5 bg-slate-200 z-0" />
            <div className="absolute top-3 left-4 w-1/4 h-0.5 bg-teal-700 z-0" />

            {steps.map((step, idx) => (
              <div key={step.label} className="flex flex-col items-center z-10">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${
                    step.state === 'completed'
                      ? 'bg-teal-700 text-white'
                      : step.state === 'current'
                      ? 'bg-teal-100 text-teal-900 border-2 border-teal-700'
                      : 'bg-white text-slate-400 border border-slate-300'
                  }`}
                >
                  {step.state === 'completed' ? (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </div>
                <span
                  className={`text-[10px] mt-1 text-center ${
                    step.state === 'current'
                      ? 'font-bold text-teal-900'
                      : step.state === 'completed'
                      ? 'font-medium text-slate-700'
                      : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* ACCEPTED CONFIRMATION STATE */}
        {isAccepted ? (
          <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-3">
              <MediaThumb
                src={confirmedAvatar}
                alt={confirmedName}
                className="w-14 h-14 rounded-2xl shrink-0"
                imgClassName="object-top"
              />
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold uppercase text-emerald-700 block">Confirmed</span>
                <h4 className="text-sm font-bold text-emerald-950 truncate">{confirmedName}</h4>
                <p className="text-xs text-emerald-800 truncate">{confirmedTitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSpecialistAssigned}
              className="w-full bg-teal-800 hover:bg-teal-900 text-white min-h-[44px] px-4 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Open Live Tracking &amp; OTP</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : isPending ? (
          /* PENDING REQUEST LOCK: STRICTLY HIDE MODE-SWITCHER, BROWSE BUTTON & PROVIDER SELECTION CARDS */
          <div
            data-testid="awaiting-provider-confirmation-card"
            className="bg-white rounded-2xl p-4 sm:p-5 border-2 border-amber-300 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {requestState.selectedProviderSummary?.avatar ? (
                  <MediaThumb
                    src={requestState.selectedProviderSummary.avatar}
                    alt={requestState.selectedProviderSummary.name || 'Care Specialist'}
                    className="w-12 h-12 rounded-2xl border border-amber-200 shrink-0"
                    imgClassName="object-top"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                    <Timer className="w-6 h-6 text-amber-700 animate-spin" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                      Awaiting Provider Confirmation
                    </span>
                    {requestState.attemptNumber && (
                      <span className="text-[10px] font-mono-num font-bold text-slate-500">
                        Attempt #{requestState.attemptNumber}
                      </span>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 truncate mt-1">
                    {requestState.selectedProviderSummary?.name
                      ? `Waiting for ${requestState.selectedProviderSummary.name}`
                      : 'Confirming Verified Care Specialist'}
                  </h4>
                  <p className="text-[11px] text-slate-600 truncate">
                    {requestState.selectedProviderSummary?.title ||
                      requestState.message ||
                      'Hold on while the specialist reviews and accepts your visit request.'}
                  </p>
                </div>
              </div>

              <div className="text-right bg-amber-50 border border-amber-200 rounded-2xl px-3 py-2 shrink-0">
                <span className="text-[9px] font-bold uppercase text-amber-800 block">Time Left</span>
                <span className="font-mono-num text-lg font-black text-amber-950">
                  00:{String(Math.max(0, requestState.remainingSeconds)).padStart(2, '0')}
                </span>
              </div>
            </div>

            <div className="w-full bg-amber-100 rounded-full h-2 overflow-hidden">
              <div
                className="bg-amber-600 h-full transition-all duration-1000 ease-linear rounded-full"
                style={{
                  width: `${Math.min(100, Math.max(0, (Math.max(0, requestState.remainingSeconds) / 20) * 100))}%`,
                }}
              />
            </div>

            <p className="text-[11px] text-slate-500 text-center">
              Provider selection is locked while this 20-second request is active. Cancel below if you want to stop waiting.
            </p>
          </div>
        ) : isFailed || isNoProviderAvailable || assignmentMode === 'MANUAL' ? (
          /* DECLINED / EXPIRED / NO_PROVIDER RECOVERY OR MANUAL SELECTION UI */
          <div className="space-y-3">
            {(isFailed || isNoProviderAvailable) && (
              <div
                data-testid="dispatch-unavailable-banner"
                className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h4 className="text-xs sm:text-sm font-bold text-rose-950">
                      {isRejected
                        ? 'Provider Declined Request'
                        : isExpired
                        ? '20-Second Request Expired'
                        : 'No Providers Currently Available'}
                    </h4>
                    <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                      {requestState.message ||
                        (isRejected
                          ? 'The requested specialist was unable to accept this visit. Try Auto-Assign or select another available specialist below.'
                          : 'No response was received within 20 seconds. Retry with Auto-Assign or select another specialist below.')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRetryingDispatch}
                    onClick={isNoProviderAvailable ? handleRetryDispatch : handleSwitchToAuto}
                    className="px-4 min-h-[40px] bg-teal-800 hover:bg-teal-900 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    {isRetryingDispatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
                    )}
                    <span>Auto-Assign Best Available Medic</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAssignmentMode('MANUAL');
                      setRequestState({ status: 'NONE', remainingSeconds: 0 });
                      setSelectedProviderId(null);
                      loadEligibleProviders();
                    }}
                    className="px-3.5 min-h-[40px] bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-teal-700" />
                    <span>Refresh Available List</span>
                  </button>
                </div>
              </div>
            )}

            {!isFailed && !isNoProviderAvailable && (
              <div className="flex items-center justify-between gap-2 bg-white p-3.5 rounded-2xl border border-slate-200/80">
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-teal-700 shrink-0" />
                    <span className="truncate">Choose Care Specialist</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">100% skill match • Live availability</p>
                </div>

                <button
                  type="button"
                  onClick={handleSwitchToAuto}
                  className="px-3 min-h-[38px] bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all duration-200 ease-out active:scale-[0.97] shrink-0 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <span>Auto-Assign Best Available Medic</span>
                </button>
              </div>
            )}

            {/* Freshly Fetched Eligible Provider Selection Grid (declined providers excluded by backend) */}
            <div>
              {isLoadingProviders ? (
                <div className="p-8 text-center bg-white rounded-2xl border border-slate-200">
                  <RadarScanner autoProgress={false} />
                  <p className="text-xs font-semibold text-slate-600 mt-2">Checking live availability...</p>
                </div>
              ) : providersError ? (
                <div className="p-6 text-center bg-rose-50 rounded-2xl border border-rose-200 space-y-2.5">
                  <div className="flex items-center justify-center gap-1.5 text-rose-800">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <p className="text-xs font-bold">Database Connection Error / Service Unavailable</p>
                  </div>
                  <button
                    type="button"
                    onClick={loadEligibleProviders}
                    className="px-4 min-h-[40px] bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : eligibleProviders.length === 0 ? (
                <div className="p-6 text-center bg-white rounded-2xl border border-slate-200 space-y-3">
                  <p className="text-xs font-bold text-slate-700">
                    {activeBooking?.serviceName
                      ? `No providers currently online for ${activeBooking.serviceName} in your area`
                      : 'No specialists currently available nearby'}
                  </p>
                  <button
                    type="button"
                    onClick={handleSwitchToAuto}
                    className="px-4 min-h-[42px] bg-teal-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Auto-Assign Best Available Medic
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {eligibleProviders.map((prov, index) => {
                    const isThisSelected = selectedProviderId === prov.id;
                    const isThisFailed = isThisSelected && isFailed;
                    const hasRating = typeof prov.rating === 'number' && prov.rating > 0 && (prov.reviewCount || 0) > 0;

                    return (
                      <div
                        key={prov.id}
                        className={`rounded-2xl border overflow-hidden transition-all text-left bg-white flex flex-col justify-between ${
                          isThisFailed
                            ? 'border-rose-400 bg-rose-50/20'
                            : 'border-slate-200/80 hover:border-teal-500 shadow-2xs'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                          <MediaThumb
                            src={prov.avatar || CARE_IMAGE_ASSETS.vitalsCheckup}
                            alt={prov.name}
                            aspectClass="aspect-[4/3]"
                            imgClassName="object-top"
                            className="w-full h-full"
                          />
                          <span className="font-mono-num absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold">
                            #{index + 1}
                          </span>
                          {hasRating && (
                            <span className="font-mono-num absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-white/95 text-amber-600 text-[10px] font-bold flex items-center gap-0.5 shadow-2xs">
                              <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                              <span>{prov.rating}</span>
                            </span>
                          )}
                        </div>

                        <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-bold text-slate-900 truncate">{prov.name}</h4>
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">
                              {prov.etaMinutes != null
                                ? `ETA ~${prov.etaMinutes}m`
                                : prov.distanceKm != null
                                ? `${prov.distanceKm} km away`
                                : (prov.title || 'Care Specialist')}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={isSubmittingRequest}
                            onClick={() => handleSendRequest(prov.id)}
                            className="w-full min-h-[38px] bg-teal-800 hover:bg-teal-900 active:scale-[0.97] text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all duration-200 ease-out cursor-pointer disabled:opacity-50"
                          >
                            <span>Select</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* INITIAL AUTO-ASSIGN RADAR WHILE FIRST DISPATCH OFFER RESOLVES */
          <div className="space-y-3.5">
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex flex-col items-center text-center space-y-3">
              <div className="w-full flex items-center justify-between text-left bg-teal-50/70 border border-teal-200/70 rounded-xl px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Timer className="w-4 h-4 text-teal-700 animate-spin shrink-0" />
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-slate-900 truncate">
                      Confirming care provider...
                    </h4>
                    <p className="text-[11px] text-slate-600 truncate">
                      Matching nearest verified specialist
                    </p>
                  </div>
                </div>
              </div>

              <RadarScanner autoProgress={false} />

              <p className="text-[11px] text-slate-500 px-2">
                Clinician profile &amp; live map unlock automatically once accepted.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {DISPATCH_CRITERIA_LABELS.map((crit) => (
                <div
                  key={crit.id}
                  className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-2xs flex items-start gap-2 text-left"
                >
                  <div className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    {crit.id === 'skills' && <UserCheck className="w-3.5 h-3.5" />}
                    {crit.id === 'service' && <ShieldCheck className="w-3.5 h-3.5" />}
                    {crit.id === 'distance' && <MapPin className="w-3.5 h-3.5" />}
                    {crit.id === 'availability' && <Clock className="w-3.5 h-3.5" />}
                  </div>
                  <div className="min-w-0">
                    <h5 className="text-xs font-bold text-slate-900 leading-tight truncate">{crit.title}</h5>
                    <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">{crit.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200/80 rounded-2xl p-3 flex items-center gap-2.5">
              <Bell className="w-4 h-4 text-teal-700 shrink-0" />
              <p className="text-xs text-slate-700 font-medium">
                You will be notified immediately once your specialist confirms.
              </p>
            </div>
          </div>
        )}

        {/* Cancel Visit Button */}
        <button
          type="button"
          disabled={isCancelling}
          onClick={() => setIsCancelModalOpen(true)}
          className="w-full min-h-[44px] px-4 rounded-2xl bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
        >
          {isCancelling ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Cancelling Visit...</span>
            </>
          ) : (
            <>
              <XCircle className="w-4 h-4" />
              <span>Cancel Visit</span>
            </>
          )}
        </button>
      </div>

      {/* Cancel Visit Confirmation Modal */}
      {isCancelModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 text-left">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <XCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Cancel Visit</h3>
                  <p className="font-mono-num text-[11px] text-slate-500">#{currentBookingId}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setIsCancelModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="py-4 space-y-3">
              <div className="space-y-1.5">
                {[
                  'Feeling better / No longer needed',
                  'Taking too long to confirm specialist',
                  'Need to reschedule for another time',
                  'Booked by mistake / Wrong address'
                ].map((r) => (
                  <label
                    key={r}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                      cancelReason === r
                        ? 'border-teal-600 bg-teal-50/60 font-bold text-teal-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="assignCancelReason"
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
                className="w-full rounded-xl border border-slate-200 px-3 min-h-[42px] text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setIsCancelModalOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                Keep Visit
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleCancelFromAssignment}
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
      )}
    </div>
  );
};
