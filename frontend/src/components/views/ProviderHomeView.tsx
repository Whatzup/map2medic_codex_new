import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  MapPin,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Star,
  Stethoscope,
  Truck,
  User,
} from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import { CredentialVerificationStatus, ProviderProfileOverview } from '../../types/carex';
import { MediaThumb } from '../flow/MedicalIllustrations';
import { NearbyView } from './NearbyView';

const STATUS_BADGE_MAP: Record<
  CredentialVerificationStatus,
  { label: string; badgeClass: string; bannerClass: string; title: string; defaultDesc: string; ctaLabel: string }
> = {
  UNVERIFIED: {
    label: 'Unverified',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    bannerClass: 'bg-amber-50 border-amber-300 text-amber-950',
    title: 'Complete Your Professional Credentials to Go Online',
    defaultDesc: 'Submit your council registration number, license certificate, and government ID to unlock live dispatch.',
    ctaLabel: 'Complete Credentials',
  },
  PENDING_REVIEW: {
    label: 'Pending Review',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
    bannerClass: 'bg-sky-50 border-sky-300 text-sky-950',
    title: 'Credential Verification Under Review',
    defaultDesc: 'Our medical compliance team is reviewing your documents. Duty toggle activates automatically once verified.',
    ctaLabel: 'Review Credentials',
  },
  VERIFIED: {
    label: 'Verified Clinician',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    bannerClass: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    title: 'Credentials Verified & Dispatch Active',
    defaultDesc: 'Your professional license and identity are verified and eligible for live patient dispatches.',
    ctaLabel: 'View Credentials',
  },
  EXPIRING_SOON: {
    label: 'Expiring Soon',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    bannerClass: 'bg-amber-50 border-amber-300 text-amber-950',
    title: 'Professional License Expiring Soon',
    defaultDesc: 'Please renew and upload your updated council registration certificate before expiry to avoid dispatch suspension.',
    ctaLabel: 'Renew License',
  },
  EXPIRED: {
    label: 'Expired',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    bannerClass: 'bg-rose-50 border-rose-300 text-rose-950',
    title: 'Professional License Expired — Dispatch Blocked',
    defaultDesc: 'Your license expiry date has passed. Update your registration expiry and upload your renewed certificate to go online.',
    ctaLabel: 'Renew License',
  },
  REJECTED: {
    label: 'Action Required',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    bannerClass: 'bg-rose-50 border-rose-300 text-rose-950',
    title: 'Credential Submission Requires Attention',
    defaultDesc: 'Please review admin remarks, update your details, and re-upload clear documents for re-verification.',
    ctaLabel: 'Fix Credentials',
  },
};

const ACTIVE_VISIT_STATUSES = [
  'accepted',
  'assigned',
  'confirmed',
  'enroute',
  'en_route',
  'on_the_way',
  'arrived',
  'arriving',
  'in_progress',
  'service_started',
  'awaiting_completion_confirmation',
];

export const ProviderHomeView: React.FC = () => {
  const {
    providers,
    bookings,
    activeProviderId,
    isLoggedIn,
    isAuthResolved,
    authenticatedRole,
    isLoadingDb,
    dbError,
    refreshData,
    toggleProviderAvailability,
    togglePauseNewRequests,
    availabilitySettings,
    startActiveBookingJourney,
    openProviderSubRoute,
    setActiveTab,
    openAuthModal,
  } = useCareX();

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;

  const [overview, setOverview] = useState<ProviderProfileOverview | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState<boolean>(false);
  const [isTogglingDuty, setIsTogglingDuty] = useState<boolean>(false);
  const [isTogglingPause, setIsTogglingPause] = useState<boolean>(false);

  const loadOverview = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    setIsLoadingOverview(true);
    try {
      const res = await api.getProviderOverview(currentProvider.id);
      if (res?.overview) {
        setOverview(res.overview);
      }
    } catch {
      // Fall back cleanly to live provider context fields if overview temporarily unreachable
    } finally {
      setIsLoadingOverview(false);
    }
  }, [isAuthResolved, currentProvider?.id]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const { activePrimaryVisit, queuedFollowupVisit } = useMemo(() => {
    if (!currentProvider?.id) return { activePrimaryVisit: null, queuedFollowupVisit: null };
    const activeList = bookings.filter((b) => {
      if (!b || b.providerId !== currentProvider.id) return false;
      const st = (b.status || '').toLowerCase();
      return ACTIVE_VISIT_STATUSES.includes(st);
    });
    const primary = activeList.find((b) => !b.isQueuedFollowup) || null;
    const queued =
      activeList.find((b) => Boolean(b.isQueuedFollowup) && b.id !== primary?.id) ||
      activeList.find((b) => b.id !== primary?.id) ||
      null;
    return { activePrimaryVisit: primary, queuedFollowupVisit: queued };
  }, [bookings, currentProvider?.id]);

  if (dbError) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-14 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-rose-200 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">
            Database Connection Error / Service Unavailable
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">{dbError}</p>
          <button
            type="button"
            onClick={() => refreshData(true)}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Database Connection</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentProvider) {
    if (!isAuthResolved || (isProviderSession && isLoadingDb)) {
      return (
        <div className="min-h-screen bg-[#f6f8f7] py-6 px-3.5 sm:px-6 lg:px-8 pb-28">
          <div className="max-w-7xl mx-auto space-y-4">
            <div className="h-32 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-24 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-16 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <Stethoscope className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">Provider Sign In Required</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Sign in with your Map2Medic Care Provider account to view live dispatch demand and manage your On-Duty status.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('provider', 'login')}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs cursor-pointer"
          >
            Sign In as Care Provider
          </button>
        </div>
      </div>
    );
  }

  const verificationStatus: CredentialVerificationStatus =
    overview?.verificationStatus ||
    currentProvider.credentialVerificationStatus ||
    ((currentProvider.verificationStatus || 'UNVERIFIED').toUpperCase() as CredentialVerificationStatus);
  const statusMeta = STATUS_BADGE_MAP[verificationStatus] || STATUS_BADGE_MAP.UNVERIFIED;
  const isDispatchEligible =
    typeof overview?.isDispatchEligible === 'boolean'
      ? overview.isDispatchEligible
      : Boolean(currentProvider.isDispatchEligible);
  const isOnline =
    typeof overview?.isAvailable === 'boolean' ? overview.isAvailable : Boolean(currentProvider.isAvailable);
  const daysToExpiry = overview?.daysToExpiry ?? currentProvider.daysToExpiry ?? null;
  const completedVisits = overview?.completedVisits ?? currentProvider.completedVisits ?? 0;
  const monthlyEarnings = overview?.totalEarningsMonth ?? currentProvider.totalEarningsMonth ?? 0;
  const ratingValue = overview?.rating ?? currentProvider.rating ?? 0;
  const reviewCount = overview?.reviewCount ?? currentProvider.reviewCount ?? 0;
  const radiusKm = Number(
    availabilitySettings?.serviceRadiusKm ??
      overview?.serviceRadiusKm ??
      currentProvider.serviceRadiusKm ??
      8
  );
  const pauseNewRequests = Boolean(
    availabilitySettings?.pauseNewRequests ??
      overview?.pauseNewRequests ??
      currentProvider.pauseNewRequests
  );
  const withinShiftWindow = overview?.withinShiftWindow ?? currentProvider.withinShiftWindow;
  const showAlertBanner = verificationStatus !== 'VERIFIED';

  const handleToggleDuty = async () => {
    if (!currentProvider?.id || isTogglingDuty) return;
    setIsTogglingDuty(true);
    try {
      await toggleProviderAvailability(currentProvider.id);
      await loadOverview();
    } finally {
      setIsTogglingDuty(false);
    }
  };

  const handleTogglePause = async () => {
    if (!currentProvider?.id || isTogglingPause) return;
    setIsTogglingPause(true);
    try {
      await togglePauseNewRequests(!pauseNewRequests, currentProvider.id);
      await loadOverview();
    } finally {
      setIsTogglingPause(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-5 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* COMPLIANCE ALERT BANNER */}
        {showAlertBanner && (
          <div
            role="status"
            className={`rounded-2xl border p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${statusMeta.bannerClass}`}
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-white/80 border border-current/15 flex items-center justify-center shrink-0 mt-0.5">
                {verificationStatus === 'PENDING_REVIEW' ? (
                  <Clock className="w-5 h-5" />
                ) : (
                  <ShieldAlert className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xs sm:text-sm font-extrabold whitespace-normal break-words">
                    {statusMeta.title}
                  </h2>
                  {typeof daysToExpiry === 'number' && verificationStatus === 'EXPIRING_SOON' && (
                    <span className="px-2 py-0.5 rounded-lg bg-white/80 text-[10px] font-extrabold font-mono-num border border-amber-300">
                      {daysToExpiry === 0 ? 'Expires today' : `${daysToExpiry}d left`}
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed opacity-90 whitespace-normal break-words">
                  {overview?.adminRemarks || overview?.complianceWarning || overview?.blockReason || statusMeta.defaultDesc}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openProviderSubRoute('credentials')}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold shadow-2xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-[0.98]"
            >
              <span>{statusMeta.ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* CLINICIAN DISPATCH HEADER & DUTY TOGGLE */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
            <div className="relative shrink-0">
              {currentProvider.profilePhotoUrl || currentProvider.avatar ? (
                <MediaThumb
                  src={currentProvider.profilePhotoUrl || currentProvider.avatar}
                  alt={currentProvider.name}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 border-emerald-600 shadow-2xs"
                />
              ) : (
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-[#084d3e] to-[#047857] text-white font-extrabold text-lg flex items-center justify-center border-2 border-emerald-500 shadow-2xs">
                  {currentProvider.name
                    ? currentProvider.name
                        .split(' ')
                        .map((n) => n[0])
                        .join('')
                        .substring(0, 2)
                        .toUpperCase()
                    : <User className="w-6 h-6" />}
                </div>
              )}
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                  isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900 whitespace-normal break-words">
                  {currentProvider.name}
                </h1>
                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border whitespace-normal break-words ${statusMeta.badgeClass}`}>
                  {statusMeta.label}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs text-slate-500 font-medium whitespace-normal break-words">
                  {currentProvider.title} ·{' '}
                  <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                    <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                    {availabilitySettings?.baseLocalityLabel || currentProvider.currentLocationName || 'Service Zone Unset'}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => openProviderSubRoute('availability')}
                  className="px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10.5px] font-extrabold font-mono-num cursor-pointer"
                >
                  {radiusKm.toFixed(1)} km radius
                </button>
              </div>
            </div>
          </div>

          {/* ON-DUTY / OFF-DUTY GUARDED SWITCH & PAUSE BUTTON */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isOnline}
              disabled={isTogglingDuty}
              onClick={handleToggleDuty}
              className={`min-h-[48px] px-4 py-2.5 rounded-xl border flex items-center justify-between gap-4 transition-all cursor-pointer disabled:opacity-70 ${
                isOnline
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-2xs'
                  : !isDispatchEligible
                  ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="text-left">
                <span className="block text-xs font-extrabold">
                  {isOnline ? 'On-Duty · Online' : 'Off-Duty · Offline'}
                </span>
                <span className="block text-[10px] font-semibold opacity-75">
                  {isOnline
                    ? pauseNewRequests
                      ? 'New requests paused'
                      : 'Receiving live doorstep dispatches'
                    : !isDispatchEligible
                    ? 'Verification required to go online'
                    : 'Tap to accept new dispatches'}
                </span>
              </div>

              {isTogglingDuty ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700 shrink-0" />
              ) : (
                <span
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                    isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-2xs ${
                      isOnline ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={isTogglingPause}
              onClick={handleTogglePause}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                pauseNewRequests
                  ? 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-950'
                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {isTogglingPause ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : pauseNewRequests ? (
                <PlayCircle className="w-3.5 h-3.5 text-amber-800" />
              ) : (
                <PauseCircle className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span>{pauseNewRequests ? 'Resume Requests' : 'Pause New Requests'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                refreshData(true);
                loadOverview();
              }}
              disabled={isLoadingOverview || isLoadingDb}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isLoadingOverview || isLoadingDb ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {/* OUTSIDE SHIFT WINDOW NOTICE */}
        {isOnline && withinShiftWindow === false && (
          <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-extrabold">Outside Configured Shift Window</p>
                <p className="text-amber-900/90 mt-0.5">
                  On-shift clinicians receive first dispatch priority. Update your weekly shift hours anytime.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openProviderSubRoute('availability')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold shrink-0 cursor-pointer"
            >
              Edit Shifts
            </button>
          </div>
        )}

        {/* ACTIVE VISIT QUICK RESUME CARD */}
        {activePrimaryVisit && (
          <div className="bg-gradient-to-r from-[#073b34] to-[#0a4a40] text-white rounded-2xl p-4 shadow-md border border-emerald-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-400/20 border border-emerald-300/30 text-emerald-200 flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-400/20 text-emerald-100 border border-emerald-300/30">
                    Active Visit In Progress
                  </span>
                  <span className="text-[11px] font-mono-num text-emerald-200">#{activePrimaryVisit.id}</span>
                </div>
                <p className="text-sm font-extrabold mt-1 whitespace-normal break-words">
                  {activePrimaryVisit.serviceName} · {activePrimaryVisit.patientName}
                </p>
                <p className="text-xs text-emerald-100/90 whitespace-normal break-words">
                  {activePrimaryVisit.patientAddress}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('provider-visits')}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-[#073b34] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
            >
              <span>Open Active Visit</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* NEXT-IN-QUEUE FOLLOW-UP CARD */}
        {queuedFollowupVisit && (
          <div className="bg-white rounded-2xl border-2 border-teal-500/60 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                <Repeat className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-teal-100 text-teal-900 border border-teal-200">
                    {queuedFollowupVisit.isQueuedFollowup ? 'Up Next in Queue' : 'Ready to Depart'}
                  </span>
                  <span className="text-[11px] font-mono-num text-slate-500">#{queuedFollowupVisit.id}</span>
                </div>
                <p className="text-sm font-extrabold text-slate-900 mt-1 whitespace-normal break-words">
                  {queuedFollowupVisit.serviceName} · {queuedFollowupVisit.patientName}
                </p>
                <p className="text-xs text-slate-600 whitespace-normal break-words">
                  {queuedFollowupVisit.patientAddress || queuedFollowupVisit.localityAreaName}
                </p>
              </div>
            </div>

            {!queuedFollowupVisit.isQueuedFollowup &&
            ['accepted', 'assigned', 'confirmed'].includes((queuedFollowupVisit.status || '').toLowerCase()) ? (
              <button
                type="button"
                onClick={async () => {
                  await startActiveBookingJourney(queuedFollowupVisit.id);
                  setActiveTab('provider-visits');
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Truck className="w-4 h-4" />
                <span>Start En Route Now</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('provider-visits')}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span>View Queue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* COMPACT QUICK METRICS GRID (2-Col Mobile / 4-Col Desktop) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Completed Visits</span>
            <p className="text-xl font-extrabold text-slate-900 font-mono-num">{completedVisits}</p>
            <span className="text-[10.5px] text-emerald-700 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 shrink-0" /> Verified fulfillment
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('provider-earnings')}
            className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 hover:border-emerald-300 shadow-2xs space-y-1 text-left cursor-pointer transition-colors"
          >
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Monthly Earnings</span>
            <p className="text-xl font-extrabold text-emerald-900 font-mono-num flex items-center">
              <IndianRupee className="w-4 h-4 shrink-0" />
              <span>{monthlyEarnings.toLocaleString()}</span>
            </p>
            <span className="text-[10.5px] text-slate-500 font-medium block">Tap to view payouts →</span>
          </button>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Patient Rating</span>
            <p className="text-xl font-extrabold text-slate-900 font-mono-num flex items-center gap-1">
              <Star className="w-4 h-4 fill-amber-500 text-amber-500 shrink-0" />
              <span>{ratingValue ? Number(ratingValue).toFixed(1) : 'New'}</span>
            </p>
            <span className="text-[10.5px] text-slate-500 font-medium block font-mono-num">
              {reviewCount} verified reviews
            </span>
          </div>

          <button
            type="button"
            onClick={() => openProviderSubRoute('credentials')}
            className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 hover:border-emerald-300 shadow-2xs space-y-1 text-left cursor-pointer transition-colors"
          >
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Dispatch Eligibility
            </span>
            <p
              className={`text-sm sm:text-base font-extrabold flex items-center gap-1.5 ${
                isDispatchEligible ? 'text-emerald-800' : 'text-rose-700'
              }`}
            >
              {isDispatchEligible ? (
                <>
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Eligible</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Locked</span>
                </>
              )}
            </p>
            <span className="text-[10.5px] text-slate-500 font-medium block whitespace-normal break-words">
              {isDispatchEligible ? 'Compliant credentials' : 'Update credentials →'}
            </span>
          </button>
        </div>

        {/* LIVE DEMAND RADAR & INCOMING 20S DISPATCH OFFERS */}
        <NearbyView embedded={true} />
      </div>
    </div>
  );
};
