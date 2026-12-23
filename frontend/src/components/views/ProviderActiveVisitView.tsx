import {ProcedureChecklist} from '../ProcedureChecklist';
import {canEditVisitVitals} from '../../utils/visitPermissions';
import {ProviderVisitAuditDrawer} from '../modals/ProviderVisitAuditDrawer';
import {ProviderVisitActionBar} from '../ProviderVisitActionBar';
import {VisitPrescriptions} from '../VisitPrescriptions';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileCheck,
  HeartPulse,
  KeyRound,
  MapPin,
  Minus,
  PackageCheck,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Truck,
  User,
  UserCheck,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import type {
  AddonCatalogService,
  Booking,
  BookingAddonRequest,
  VisitBriefing,
  VisitBriefingPrescription,
  VisitEscalation,
  VisitKitChecklistItem,
} from '../../types/carex';
import { VisitDetailsModal } from '../modals/VisitDetailsModal';
import { ServiceIcon } from '../ServiceIcon';

const ACTIVE_PRIORITY: Record<string, number> = {
  in_progress: 1,
  service_started: 1,
  awaiting_completion_confirmation: 1,
  arrived: 2,
  arriving: 2,
  enroute: 3,
  en_route: 3,
  on_the_way: 3,
  accepted: 4,
  assigned: 4,
  confirmed: 5,
  requested: 6,
};

export const ProviderActiveVisitView: React.FC<{visitId?:string;onSelectVisit?:(id:string)=>void}> = ({visitId,onSelectVisit}) => {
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
    openAuthModal,
    fetchProviderVisits,
    invalidateProviderVisitsCache,
    fetchVisitDetail,
    updateBookingStatus,
    verifyOtpAndStartService,
    verifyCheckoutOtpAndComplete,
    startActiveBookingJourney,
    subscribeRealtimeEvent,
    setActiveTab,
    showToast,
  } = useCareX();

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;

  const queueRequest=useRef(0);
  const [activeQueue, setActiveQueue] = useState<Booking[]>([]);
  const [selectedVisitId, setSelectedVisitId] = useState<string>(visitId||'');
  const [isLoadingQueue, setIsLoadingQueue] = useState<boolean>(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);

  // Phase 3: Clinical Briefing, Sterile Kit, Add-Ons, Doctor Escalation & Lone-Worker SOS
  const [briefing, setBriefing] = useState<VisitBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState<boolean>(true);
  const [briefingError,setBriefingError]=useState('');
  const phaseRequest=useRef(0);
  const [kitBusyKey, setKitBusyKey] = useState<string | null>(null);
  const [rxOpen,setRxOpen]=useState(false);
  const [queueError,setQueueError]=useState('');

  const [visitAddons, setVisitAddons] = useState<BookingAddonRequest[]>([]);
  const [billingSummary, setBillingSummary] = useState<{
    baseTotalAmount: number;
    addonTotalAmount: number;
    finalTotalAmount: number;
  } | null>(null);
  const [isAddonModalOpen, setIsAddonModalOpen] = useState<boolean>(false);
  const [addonCatalog, setAddonCatalog] = useState<AddonCatalogService[]>([]);
  const [addonCatalogLoading, setAddonCatalogLoading] = useState<boolean>(false);
  const [addonSearch, setAddonSearch] = useState<string>('');
  const [selectedAddonService, setSelectedAddonService] = useState<AddonCatalogService | null>(null);
  const [addonQty, setAddonQty] = useState<number>(1);
  const [addonReason, setAddonReason] = useState<string>('');
  const [addonSubmitting, setAddonSubmitting] = useState<boolean>(false);

  const [escalations, setEscalations] = useState<VisitEscalation[]>([]);
  const [helplineNumber, setHelplineNumber] = useState<string>('');
  const [isEscalateModalOpen, setIsEscalateModalOpen] = useState<boolean>(false);
  const [escalateSeverity, setEscalateSeverity] = useState<'ROUTINE' | 'URGENT' | 'CRITICAL'>('URGENT');
  const [escalateNote, setEscalateNote] = useState<string>('');
  const [escalateSubmitting, setEscalateSubmitting] = useState<boolean>(false);

  const [isSosConfirmOpen, setIsSosConfirmOpen] = useState<boolean>(false);
  const [sosNote, setSosNote] = useState<string>('');
  const [sosHoldProgress, setSosHoldProgress] = useState<number>(0);
  const [sosSubmitting, setSosSubmitting] = useState<boolean>(false);
  const sosHoldTimerRef = useRef<number | null>(null);
  const sosHoldStartRef = useRef<number>(0);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadActiveQueue = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    const request=++queueRequest.current;
    setIsLoadingQueue(true);setQueueError('');
    try {
      const res = await api.getVisits({providerId:currentProvider.id,status:'active',search:''});
      if(request!==queueRequest.current)return;
      const sorted = [...(res?.visits || [])]
        .filter((v) => v.providerId === currentProvider.id)
        .sort((a, b) => {
          const qa = a.isQueuedFollowup ? 1 : 0;
          const qb = b.isQueuedFollowup ? 1 : 0;
          if (qa !== qb) return qa - qb;
          const pa = ACTIVE_PRIORITY[(a.status || '').toLowerCase()] ?? 99;
          const pb = ACTIVE_PRIORITY[(b.status || '').toLowerCase()] ?? 99;
          return pa - pb;
        });
      setActiveQueue(sorted);
    } catch (error) {
      if(request===queueRequest.current)setQueueError(error instanceof Error?error.message:'Unable to refresh the live visit status');
    } finally {
      if(request===queueRequest.current)setIsLoadingQueue(false);
    }
  }, [isAuthResolved, currentProvider?.id]);

  const applyLiveBooking=(updated:Booking)=>{invalidateProviderVisitsCache(currentProvider?.id);queueRequest.current++;setIsLoadingQueue(false);setQueueError('');setActiveQueue(previous=>previous.some(v=>v.id===updated.id)?previous.map(v=>v.id===updated.id?updated:v):[updated,...previous]);};

  useEffect(() => {
    loadActiveQueue();
  }, [loadActiveQueue]);

  useEffect(() => {
    if (!currentProvider?.id) return;
    return subscribeRealtimeEvent((event) => {
      if (!event.providerId || event.providerId === currentProvider.id) {
        loadActiveQueue();
      }
    });
  }, [currentProvider?.id, subscribeRealtimeEvent, loadActiveQueue]);

  const mergedQueue = activeQueue;
  const primaryCandidate = mergedQueue.find((v) => !v.isQueuedFollowup) || mergedQueue[0] || null;
  const activeVisit: Booking | null =
    visitId?mergedQueue.find(v=>v.id===visitId)||null:mergedQueue.find((v) => v.id === selectedVisitId) || primaryCandidate;
  const queuedFollowups = mergedQueue.filter(
    (v) => v.id !== activeVisit?.id && Boolean(v.isQueuedFollowup)
  );

  const activeStatusLower = (activeVisit?.status || '').toLowerCase();
  const isArrived = activeStatusLower === 'arrived' || activeStatusLower === 'arriving';
  const isInTreatment =
    activeStatusLower === 'in_progress' ||
    activeStatusLower === 'service_started' ||
    activeStatusLower === 'awaiting_completion_confirmation';
  const canUseAddonsAndSafety = isArrived || isInTreatment;

  const loadPhase3VisitData = useCallback(async (bookingId: string) => {
    if (!bookingId) return;
    const request=++phaseRequest.current;setBriefingLoading(true);setBriefingError('');
    try {
      const [briefRes, addonRes, escRes] = await Promise.all([
        api.getProviderVisitBriefing(bookingId),
        api.getProviderVisitAddons(bookingId).catch(() => null),
        api.getVisitEscalations(bookingId).catch(() => null),
      ]);
      if(request!==phaseRequest.current)return;
      if (briefRes) {
        setBriefing(briefRes);
      }
      if (addonRes) {
        setVisitAddons(Array.isArray(addonRes.addons) ? addonRes.addons : []);
        setBillingSummary({
          baseTotalAmount: Number(addonRes.baseTotalAmount || 0),
          addonTotalAmount: Number(addonRes.addonTotalAmount || 0),
          finalTotalAmount: Number(addonRes.finalTotalAmount || 0),
        });
      }
      if (escRes) {
        setEscalations(Array.isArray(escRes.escalations) ? escRes.escalations : []);
      }
    } catch(error){if(request===phaseRequest.current){setBriefing(null);setBriefingError(error instanceof Error?error.message:'Unable to load the clinical briefing');}} finally {
      if(request===phaseRequest.current)setBriefingLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeVisit?.id || !currentProvider?.id) {
      setBriefing(null);
      setVisitAddons([]);
      setBillingSummary(null);
      setEscalations([]);
      return;
    }
    setBriefing(null);setVisitAddons([]);setBillingSummary(null);setEscalations([]);setRxOpen(false);
    void loadPhase3VisitData(activeVisit.id);
    return()=>{phaseRequest.current++};
  }, [activeVisit?.id, currentProvider?.id, loadPhase3VisitData]);

  useEffect(() => {
    if (!activeVisit?.id) return;
    return subscribeRealtimeEvent((event) => {
      if (
        event.bookingId === activeVisit.id &&
        [
          'addon_requested',
          'addon_responded',
          'visit_escalation_created',
          'lone_worker_sos',
          'booking_status_updated',
        ].includes(event.type)
      ) {
        loadPhase3VisitData(activeVisit.id);
      }
    });
  }, [activeVisit?.id, subscribeRealtimeEvent, loadPhase3VisitData]);

  useEffect(() => {
    if (!isInTreatment || !activeVisit?.serviceStartedAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isInTreatment, activeVisit?.serviceStartedAt]);

  useEffect(() => {
    return () => {
      if (sosHoldTimerRef.current) {
        window.clearInterval(sosHoldTimerRef.current);
      }
    };
  }, []);

  const formatDurationHms = (startedAt?: string | null) => {
    if (!startedAt) return null;
    const startMs = Date.parse(startedAt);
    if (Number.isNaN(startMs)) return null;
    const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleSaveVitals = async (
    bookingId: string,
    vitals: NonNullable<Booking['vitalsRecorded']>
  ) => {
    try {
      if(!activeVisit||activeVisit.id!==bookingId||!canEditVisitVitals(activeVisit))throw Error('Verify the Check-in OTP before editing clinical records');
      const result=await api.saveVisitVitals(bookingId,vitals);
      if(!result.booking?.id)throw Error('The server did not return the saved visit');
      applyLiveBooking(result.booking);
      showToast('Vitals Saved', 'Clinical vitals saved to Hostinger MySQL.', 'success');
    } catch (err: any) {
      showToast('Vitals Save Failed', err?.message || 'Could not record vitals.', 'error');
      throw err;
    }
  };

  const handleToggleKitItem = async (item: VisitKitChecklistItem) => {
    if (!activeVisit?.id || kitBusyKey) return;
    const nextState = !item.isConfirmed;
    setKitBusyKey(item.itemKey);
    // Optimistic update backed immediately by MySQL response
    setBriefing((prev) => {
      if (!prev) return prev;
      const updated = prev.kitChecklist.map((k) =>
        k.itemKey === item.itemKey ? { ...k, isConfirmed: nextState } : k
      );
      return {
        ...prev,
        kitChecklist: updated,
        kitConfirmedCount: updated.filter((k) => k.isConfirmed).length,
      };
    });
    try {
      const res = await api.toggleProviderKitChecklistItem(
        activeVisit.id,
        item.itemKey,
        nextState
      );
      setBriefing((prev) =>
        prev
          ? {
              ...prev,
              kitChecklist: res.kitChecklist,
              kitConfirmedCount: res.confirmedCount,
              kitTotalCount: res.totalCount,
            }
          : prev
      );
    } catch (err: any) {
      showToast('Checklist Error', err?.message || 'Could not update sterile kit check.', 'error');
      await loadPhase3VisitData(activeVisit.id);
    } finally {
      setKitBusyKey(null);
    }
  };

  const openAddonCatalogModal = async () => {
    if (!activeVisit?.id) return;
    setIsAddonModalOpen(true);
    setAddonSearch('');
    setSelectedAddonService(null);
    setAddonQty(1);
    setAddonReason('');
    if (addonCatalog.length === 0) {
      setAddonCatalogLoading(true);
      try {
        const res = await api.getProviderAddonCatalog(activeVisit.id);
        setAddonCatalog(Array.isArray(res?.services) ? res.services : []);
      } catch (err: any) {
        showToast('Catalog Load Failed', err?.message || 'Unable to load add-on catalog.', 'error');
      } finally {
        setAddonCatalogLoading(false);
      }
    }
  };

  const handleSubmitAddonRequest = async () => {
    if (!activeVisit?.id || !selectedAddonService || addonSubmitting) return;
    setAddonSubmitting(true);
    try {
      const res = await api.requestProviderVisitAddon(activeVisit.id, {
        serviceId: selectedAddonService.id,
        quantity: addonQty,
        clinicalReason: addonReason.trim() || undefined,
      });
      showToast(
        'Add-On Request Sent',
        `Sent ${res.addon.serviceName} (₹${res.addon.totalPrice}) to patient for approval.`,
        'success'
      );
      setIsAddonModalOpen(false);
      await loadPhase3VisitData(activeVisit.id);
    } catch (err: any) {
      showToast('Add-On Request Failed', err?.message || 'Could not send add-on request.', 'error');
    } finally {
      setAddonSubmitting(false);
    }
  };

  const handleSubmitDoctorEscalation = async () => {
    if (!activeVisit?.id || escalateSubmitting) return;
    setEscalateSubmitting(true);
    try {
      const res = await api.escalateVisitToDoctor(activeVisit.id, {
        severity: escalateSeverity,
        note: escalateNote.trim() || undefined,
        currentVitals: activeVisit.vitalsRecorded || undefined,
      });
      if (res.helplineNumber) {
        setHelplineNumber(res.helplineNumber);
      }
      showToast(
        'Doctor consultation requested',
        `[${res.escalation.severity}] clinical escalation logged with latest vitals snapshot.`,
        'success'
      );
      setIsEscalateModalOpen(false);
      setEscalateNote('');
      await loadPhase3VisitData(activeVisit.id);
    } catch (err: any) {
      showToast('Escalation Failed', err?.message || 'Could not notify Duty Doctor.', 'error');
    } finally {
      setEscalateSubmitting(false);
    }
  };

  const executeLoneWorkerSos = useCallback(
    async (customNote?: string) => {
      if (!activeVisit?.id || sosSubmitting) return;
      setSosSubmitting(true);
      try {
        const coords = await new Promise<{ lat: number | null; lng: number | null }>((resolve) => {
          if (typeof navigator === 'undefined' || !navigator.geolocation) {
            resolve({ lat: null, lng: null });
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                lat: Number(pos.coords.latitude.toFixed(7)),
                lng: Number(pos.coords.longitude.toFixed(7)),
              }),
            () => resolve({ lat: null, lng: null }),
            { enableHighAccuracy: true, timeout: 3500, maximumAge: 15000 }
          );
        });

        const res = await api.triggerLoneWorkerSos(activeVisit.id, {
          latitude: coords.lat,
          longitude: coords.lng,
          note: customNote?.trim() || 'Lone-Worker SOS Alert triggered from active bedside visit',
        });
        if (res.helplineNumber) {
          setHelplineNumber(res.helplineNumber);
        }
        setIsSosConfirmOpen(false);
        setSosNote('');
        showToast(
          'SOS recorded',
          `Alert #${res.escalation.id} saved. ${coords.lat==null||coords.lng==null?'GPS unavailable.':'GPS included.'} Operations acknowledgement pending.`,
          'warning'
        );
        await loadPhase3VisitData(activeVisit.id);
      } catch (err: any) {
        showToast('SOS Dispatch Failed', err?.message || 'Could not send SOS alert.', 'error');
      } finally {
        setSosSubmitting(false);
      }
    },
    [activeVisit?.id, sosSubmitting, showToast, loadPhase3VisitData]
  );

  const startSosHold = () => {
    if (sosSubmitting) return;
    if (sosHoldTimerRef.current) {
      window.clearInterval(sosHoldTimerRef.current);
    }
    sosHoldStartRef.current = Date.now();
    setSosHoldProgress(5);
    sosHoldTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - sosHoldStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / 1000) * 100));
      setSosHoldProgress(pct);
      if (elapsed >= 1000) {
        if (sosHoldTimerRef.current) {
          window.clearInterval(sosHoldTimerRef.current);
          sosHoldTimerRef.current = null;
        }
        setSosHoldProgress(0);
        void executeLoneWorkerSos();
      }
    }, 50);
  };

  const endSosHold = () => {
    if (sosHoldTimerRef.current) {
      window.clearInterval(sosHoldTimerRef.current);
      sosHoldTimerRef.current = null;
    }
    const elapsed = Date.now() - sosHoldStartRef.current;
    setSosHoldProgress(0);
    if (elapsed > 0 && elapsed < 1000) {
      setIsSosConfirmOpen(true);
    }
  };

  const filteredAddonCatalog = useMemo(() => {
    const q = addonSearch.trim().toLowerCase();
    if (!q) return addonCatalog;
    return addonCatalog.filter((svc) =>
      [svc.name, svc.clinicalName, svc.subtitle, svc.subCategoryName, svc.categoryCode]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [addonCatalog, addonSearch]);

  if (dbError) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-14 px-4 flex items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-rose-200 max-w-md shadow-2xs space-y-4">
          <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
          <h2 className="text-base font-extrabold text-slate-900">Database Connection Error</h2>
          <p className="text-xs text-slate-500">{dbError}</p>
          <button
            type="button"
            onClick={() => refreshData(true)}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!currentProvider) {
    if (!isAuthResolved || (isProviderSession && isLoadingDb)) {
      return (
        <div className="min-h-screen bg-[#f6f8f7] py-6 px-3.5 sm:px-6 lg:px-8 pb-28">
          <div className="max-w-4xl mx-auto h-64 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#f6f8f7] py-16 px-4 flex items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 max-w-md shadow-2xs space-y-4">
          <Stethoscope className="w-8 h-8 text-emerald-700 mx-auto" />
          <h2 className="text-base font-extrabold text-slate-900">Provider Sign In Required</h2>
          <p className="text-xs text-slate-500">
            Sign in as a Care Provider to manage your active doorstep visit.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('provider', 'login')}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            Sign In as Care Provider
          </button>
        </div>
      </div>
    );
  }

  if(activeVisit?.status==='completed')return <ProviderVisitAuditDrawer bookingId={activeVisit.id} onClose={()=>{setActiveQueue(previous=>previous.filter(v=>v.id!==activeVisit.id));void loadActiveQueue();setActiveTab('provider-visits')}}/>;

  if(!activeVisit&&(queueError||isLoadingQueue))return <div className="min-h-screen p-6 pb-28"><div className="max-w-xl mx-auto rounded-xl border bg-white p-5 space-y-3">
    {queueError?<><p role="alert">{queueError}</p><button className="min-h-11 rounded border px-4" onClick={()=>void loadActiveQueue()}>Retry live visits</button></>:<p role="status">Loading live visit status…</p>}
  </div></div>;

  if (!activeVisit) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] py-8 px-3.5 sm:px-6 lg:px-8 pb-28">
        <div className="max-w-3xl mx-auto bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-10 text-center shadow-2xs space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <Activity className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold font-heading text-slate-900">
              No Active Visit Underway
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              Accept an incoming doorstep request from Live Demand on your Home screen or review upcoming bookings in Visits.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-md mx-auto pt-2">
            <button
              type="button"
              onClick={() => setActiveTab('provider-home')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold cursor-pointer"
            >
              Go to Home Dispatch
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('provider-visits')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold cursor-pointer"
            >
              View All Visits
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stageSteps = [
    { id: 'accepted', label: 'Accepted', num: 1 },
    { id: 'enroute', label: 'En Route', num: 2 },
    { id: 'checkin', label: 'Check-in OTP', num: 3 },
    { id: 'in_progress', label: 'Care Started', num: 4 },
    { id: 'completed', label: 'Completed', num: 5 },
  ];
  const currentStepNum =
    activeStatusLower === 'accepted' || activeStatusLower === 'assigned'
      ? 1
      : activeStatusLower === 'enroute' ||
        activeStatusLower === 'en_route' ||
        activeStatusLower === 'on_the_way'
      ? 2
      : activeStatusLower === 'arrived' || activeStatusLower === 'arriving'
      ? 3
      : isInTreatment
      ? 4
      : 1;


  const kitChecklist = briefing?.kitChecklist || [];
  const kitConfirmedCount = briefing?.kitConfirmedCount ?? 0;
  const kitTotalCount = briefing?.kitTotalCount ?? kitChecklist.length;
  const unconfirmedKitCount = Math.max(0, kitTotalCount - kitConfirmedCount);

  const displayedFinalTotal =
    billingSummary?.finalTotalAmount ??
    activeVisit.finalTotalAmount ??
    activeVisit.totalAmount;
  const displayedAddonTotal =
    billingSummary?.addonTotalAmount ?? activeVisit.addonTotalAmount ?? 0;
  const displayedBaseTotal =
    billingSummary?.baseTotalAmount ??
    activeVisit.baseTotalAmount ??
    Math.max(0, displayedFinalTotal - displayedAddonTotal);

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-3 px-3.5 sm:px-6 lg:px-8" style={{paddingBottom:'calc(var(--provider-nav-height, 60px) + var(--provider-action-bar-height, 170px) + 16px)'}}>
      <div className="max-w-4xl mx-auto space-y-4">
        {queueError&&<p role="alert" className="rounded bg-red-50 p-3 text-red-900">{queueError}</p>}
        {!activeVisit.checkinOtpVerifiedAt&&<p className="text-xs text-slate-700">Clinical chart and vitals locked until Check-in OTP verification.</p>}
        <VisitPrescriptions key={activeVisit.id} bookingId={activeVisit.id} open={rxOpen} onOpenChange={setRxOpen}/>
        {/* Top Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ServiceIcon
                category={activeVisit.category}
                serviceName={activeVisit.serviceName}
                className="w-5 h-5 text-emerald-700"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900 whitespace-normal break-words">
                {activeVisit.serviceName}
              </h1>
              <p className="text-[11px] font-mono-num text-slate-500 font-bold whitespace-normal break-words">
                Active Visit #{activeVisit.id} · ₹{displayedFinalTotal}
                {displayedAddonTotal > 0 ? ` (incl. ₹${displayedAddonTotal} add-on)` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              await loadActiveQueue();
              await loadPhase3VisitData(activeVisit.id);
              if (currentProvider.id) {
                await fetchVisitDetail(activeVisit.id, currentProvider.id).catch(() => null);
              }
            }}
            disabled={isLoadingQueue || briefingLoading}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-emerald-700 ${
                isLoadingQueue || briefingLoading ? 'animate-spin' : ''
              }`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Multi-active switcher */}
        {mergedQueue.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {mergedQueue.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectVisit?onSelectVisit(v.id):setSelectedVisitId(v.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                  v.id === activeVisit.id
                    ? 'bg-[#084d3e] text-white border-[#084d3e]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                }`}
              >
                {v.isQueuedFollowup ? 'Queued: ' : ''}#{v.id} · {v.patientName}
              </button>
            ))}
          </div>
        )}

        {/* Up Next in Queue Strip */}
        {queuedFollowups.length > 0 && (
          <div className="bg-teal-50/80 border border-teal-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <Repeat className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" />
              <div className="min-w-0 text-xs">
                <p className="font-extrabold text-teal-950">
                  Up Next in Queue: {queuedFollowups[0].serviceName} (#{queuedFollowups[0].id})
                </p>
                <p className="text-teal-900/90 whitespace-normal break-words">
                  {queuedFollowups[0].patientName} ·{' '}
                  {queuedFollowups[0].patientAddress || queuedFollowups[0].localityAreaName}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectVisit?onSelectVisit(queuedFollowups[0].id):setSelectedVisitId(queuedFollowups[0].id)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-teal-100 border border-teal-300 text-teal-950 text-xs font-extrabold shrink-0 cursor-pointer"
            >
              Preview Next Visit
            </button>
          </div>
        )}

        {/* Live Treatment Timer */}
        {isInTreatment && activeVisit.serviceStartedAt && (
          <div className="bg-teal-900 text-white rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Clock className="w-5 h-5 text-emerald-300 shrink-0" />
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-200 block">
                  Live Bedside Treatment Timer
                </span>
                <span className="text-xs text-teal-100">
                  Started at doorstep after Start-Care OTP verification
                </span>
              </div>
            </div>
            <span className="text-xl font-black font-mono-num tracking-wider text-emerald-300">
              {formatDurationHms(activeVisit.serviceStartedAt)}
            </span>
          </div>
        )}

        {/* Step Progress Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
              Doorstep Care Lifecycle
            </span>
            <span className="text-xs font-bold font-mono-num text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
              Step {currentStepNum} of 5
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {stageSteps.map((s) => {
              const isPassed = currentStepNum > s.num;
              const isCurrent = currentStepNum === s.num;
              return (
                <div key={s.id} className="space-y-1 text-center">
                  <div
                    className={`h-2 rounded-full ${
                      isPassed ? 'bg-emerald-500' : isCurrent ? 'bg-[#084d3e]' : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`block text-[10px] font-bold ${
                      isCurrent
                        ? 'text-[#084d3e] font-extrabold'
                        : isPassed
                        ? 'text-emerald-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {s.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Patient & Address Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 whitespace-normal break-words">
                    {briefing?.patientDisplayName || activeVisit.patientName}
                  </h2>
                  {briefing?.relationshipLabel && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-900">
                      Patient: {briefing.relationshipLabel}
                    </span>
                  )}
                  {briefing?.bloodGroup && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-extrabold text-rose-800">
                      {briefing.bloodGroup}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium flex items-center gap-2 flex-wrap">
                  {(briefing?.age ?? activeVisit.patientAge) ? (
                    <span>{briefing?.age ?? activeVisit.patientAge} yrs</span>
                  ) : null}
                  {(briefing?.gender ?? activeVisit.patientGender) ? (
                    <span>· {briefing?.gender ?? activeVisit.patientGender}</span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                    {activeVisit.date} · {activeVisit.timeSlot}
                  </span>
                </p>
              </div>
            </div>

            {activeVisit.patientPhone && (
              <a
                href={`tel:${activeVisit.patientPhone}`}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call Patient</span>
              </a>
            )}
          </div>

          <div className="p-3 rounded-xl bg-[#f6f8f7] border border-slate-200/70 flex items-start gap-2.5 text-xs text-slate-700">
            <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                Visit Address
              </span>
              <p className="font-semibold text-slate-900 whitespace-normal break-words">
                {activeVisit.patientAddress}
              </p>
              {activeVisit.landmark && (
                <p className="text-[11px] text-slate-500 whitespace-normal break-words">
                  Landmark: {activeVisit.landmark}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* PHASE 3: PRE-VISIT CLINICAL BRIEFING CARD (Strictly Member-Scoped) */}
        <div
          data-testid="provider-clinical-briefing-card"
          className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <HeartPulse className="w-4 h-4 text-[#084d3e] shrink-0" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 whitespace-normal break-words">
                Pre-Visit Clinical Briefing
              </h3>
            </div>
            <span className="text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-md whitespace-normal break-words">
              Scoped to {briefing?.relationshipLabel || 'Patient'}
            </span>
          </div>

          {briefingError?<p role="alert" className="p-3 text-red-900">{briefingError}</p>:briefingLoading && !briefing ? (
            <div className="h-24 rounded-xl bg-slate-100 skeleton-shimmer" />
          ) : (
            <div className="space-y-3">
              {/* High-Contrast Allergies Alert Banner */}
              {briefing && briefing.allergies.length > 0 ? (
                <div
                  data-testid="allergies-alert-banner"
                  className="p-3.5 rounded-xl bg-rose-50 border-2 border-rose-300 text-rose-950 space-y-2"
                >
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-rose-800">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Allergies Alert — Check Before Administering Medication</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {briefing.allergies.map((allergen, idx) => (
                      <span
                        key={`${allergen}-${idx}`}
                        className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-xs font-extrabold text-rose-900 whitespace-normal break-words"
                      >
                        {allergen}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="no-allergies-tag"
                  className="px-3 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs font-semibold text-emerald-900 flex items-center gap-2"
                >
                  <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="whitespace-normal break-words">
                    No known allergies recorded for {briefing?.patientDisplayName || activeVisit.patientName}.
                  </span>
                </div>
              )}

              {/* Medical Conditions & Intake Context */}
              {(briefing?.medicalConditions?.length || activeVisit.medicalNotes) && (
                <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2 text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
                    Clinical Context &amp; Intake Notes
                  </span>
                  {briefing && briefing.medicalConditions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {briefing.medicalConditions.map((cond, idx) => (
                        <span
                          key={`${cond}-${idx}`}
                          className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-[11px] font-semibold text-slate-800 whitespace-normal break-words"
                        >
                          {cond}
                        </span>
                      ))}
                    </div>
                  )}
                  {activeVisit.medicalNotes && (
                    <p className="text-xs text-slate-800 whitespace-normal break-words leading-relaxed">
                      {activeVisit.medicalNotes}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#f6f8f7] border border-slate-200/80 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Emergency Contact (Next of Kin)
                  </span>
                  {briefing?.emergencyContact ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 whitespace-normal break-words">
                          {briefing.emergencyContact.name}
                        </p>
                        <p className="text-[11px] text-slate-500 whitespace-normal break-words">
                          {briefing.emergencyContact.relationship}
                          {briefing.emergencyContact.phone
                            ? ` · ${briefing.emergencyContact.phone}`
                            : ''}
                        </p>
                      </div>
                      {briefing.emergencyContact.phone && (
                        <a
                          href={`tel:${briefing.emergencyContact.phone}`}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <PhoneCall className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Call</span>
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No emergency next-of-kin recorded on profile.
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[#f6f8f7] border border-slate-200/80 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Ordered Services ({briefing?.orderedServices?.length || 1})
                  </span>
                  <div className="space-y-1">
                    {(briefing?.orderedServices || [
                      {
                        serviceId: activeVisit.serviceId,
                        name: activeVisit.serviceName,
                        quantity: 1,
                        price: activeVisit.basePrice || activeVisit.totalAmount,
                      },
                    ]).map((srv, idx) => (
                      <div
                        key={`${srv.serviceId}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-bold text-slate-800 whitespace-normal break-words">
                          {srv.name}
                          {srv.quantity > 1 ? ` ×${srv.quantity}` : ''}
                        </span>
                        <span className="font-mono-num font-bold text-slate-900 shrink-0">
                          ₹{srv.price}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* PHASE 3: STERILE KIT & CONSUMABLES CHECKLIST (Persisted to MySQL) */}
        {kitChecklist.length > 0 && (
          <div
            data-testid="sterile-kit-checklist-card"
            className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <PackageCheck className="w-4 h-4 text-[#084d3e]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  Sterile Kit &amp; Consumables Readiness
                </h3>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold font-mono-num border ${
                  kitConfirmedCount === kitTotalCount
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                {kitConfirmedCount} / {kitTotalCount} Ready
              </span>
            </div>

            <div className="space-y-2">
              {kitChecklist.map((item) => (
                <button
                  key={item.itemKey}
                  type="button"
                  disabled={kitBusyKey === item.itemKey}
                  onClick={() => handleToggleKitItem(item)}
                  className={`w-full min-h-[46px] p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    item.isConfirmed
                      ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                      : 'bg-slate-50/70 border-slate-200 hover:border-emerald-300 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        item.isConfirmed
                          ? 'bg-[#084d3e] border-[#084d3e] text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {item.isConfirmed && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>
                    <span className="text-xs font-bold whitespace-normal break-words leading-snug">
                      {item.itemLabel}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-extrabold shrink-0 ${
                      item.isConfirmed ? 'text-emerald-800' : 'text-slate-400'
                    }`}
                  >
                    {item.isConfirmed ? 'Sealed & Ready' : 'Tap to Confirm'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {canEditVisitVitals(activeVisit) && <ProcedureChecklist key={activeVisit.id} booking={activeVisit} onChanged={applyLiveBooking}/>}

        {/* PHASE 3: MID-VISIT ADD-ON SERVICE REQUESTS (Visible when Arrived or In Care) */}
        {canUseAddonsAndSafety && (
          <div
            data-testid="provider-addons-panel"
            className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  Mid-Visit Add-On Services
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Requires live patient approval before adding to the final visit bill
                </p>
              </div>
              <button
                type="button"
                onClick={openAddonCatalogModal}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4 text-[#084d3e]" />
                <span>Request Add-On Service</span>
              </button>
            </div>

            {/* Live Bill Breakdown */}
            <div className="p-3 rounded-xl bg-[#f6f8f7] border border-slate-200/80 grid grid-cols-3 gap-2 text-center text-xs">
              <div>
                <span className="text-[10px] font-bold text-slate-500 block">Base Visit</span>
                <span className="font-mono-num font-extrabold text-slate-900">
                  ₹{displayedBaseTotal}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-500 block">Approved Add-Ons</span>
                <span className="font-mono-num font-extrabold text-emerald-700">
                  +₹{displayedAddonTotal}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-500 block">Final Total</span>
                <span className="font-mono-num font-extrabold text-[#084d3e]">
                  ₹{displayedFinalTotal}
                </span>
              </div>
            </div>

            {visitAddons.length > 0 && (
              <div className="space-y-2">
                {visitAddons.map((addon) => {
                  const st = String(addon.status || '').toUpperCase();
                  const isApproved = st === 'APPROVED';
                  const isRejected = st === 'REJECTED';
                  return (
                    <div
                      key={addon.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-extrabold text-slate-900 whitespace-normal break-words">
                          {addon.serviceName} × {addon.quantity}
                        </p>
                        {addon.clinicalReason && (
                          <p className="text-[11px] text-slate-600 whitespace-normal break-words">
                            Reason: {addon.clinicalReason}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="font-mono-num text-xs font-extrabold text-slate-900">
                          ₹{addon.totalPrice}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                            isApproved
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                              : isRejected
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {isApproved
                            ? 'Approved • Added to Bill'
                            : isRejected
                            ? 'Declined by Patient'
                            : 'Pending Patient Approval'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PHASE 3: DOCTOR ESCALATION & LONE-WORKER SOS SAFETY STRIP */}
        {canUseAddonsAndSafety && (
          <div
            data-testid="safety-escalation-bar"
            className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#084d3e]" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                  Clinical Escalation &amp; Clinician Safety
                </h3>
              </div>
              {helplineNumber && <a
                href={`tel:${helplineNumber}`}
                className="text-[11px] font-bold text-teal-800 hover:underline inline-flex items-center gap-1"
              >
                <Phone className="w-3 h-3" />
                <span>Helpline: {helplineNumber}</span>
              </a>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsEscalateModalOpen(true)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Stethoscope className="w-4 h-4 text-amber-800 shrink-0" />
                <span>Escalate to Duty Doctor</span>
              </button>

              <button
                type="button"
                disabled={sosSubmitting}
                onPointerDown={startSosHold}
                onPointerUp={endSosHold}
                onPointerLeave={() => {
                  if (sosHoldTimerRef.current) {
                    window.clearInterval(sosHoldTimerRef.current);
                    sosHoldTimerRef.current = null;
                    setSosHoldProgress(0);
                  }
                }}
                onClick={() => {
                  // Keyboard/accessibility fallback when pointer hold isn't used
                  if (sosHoldProgress === 0 && !sosSubmitting) {
                    setIsSosConfirmOpen(true);
                  }
                }}
                className="relative overflow-hidden min-h-[48px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer select-none"
              >
                {sosHoldProgress > 0 && (
                  <span
                    className="absolute inset-y-0 left-0 bg-rose-900/40 transition-all"
                    style={{ width: `${sosHoldProgress}%` }}
                  />
                )}
                <AlertOctagon className="w-4 h-4 relative z-10 shrink-0" />
                <span className="relative z-10">
                  {sosSubmitting
                    ? 'Dispatching SOS...'
                    : sosHoldProgress > 0
                    ? `Hold to Trigger SOS (${sosHoldProgress}%)`
                    : 'Hold 1s for Lone-Worker SOS'}
                </span>
              </button>
            </div>

            {escalations.length > 0 && (
              <div className="space-y-2 pt-1">
                {escalations.map((esc) => {
                  const isSos = esc.escalationType === 'LONE_WORKER_SOS';
                  return (
                    <div
                      key={esc.id}
                      className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2.5 flex-wrap ${
                        isSos
                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                          : 'bg-amber-50/70 border-amber-200 text-amber-950'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-extrabold">
                          {isSos ? 'Lone-Worker SOS Alert' : 'Duty Doctor Escalation'} ·{' '}
                          <span className="font-mono-num">[{esc.severity}]</span>
                        </p>
                        {esc.providerNote && (
                          <p className="text-[11px] opacity-90 whitespace-normal break-words">
                            {esc.providerNote}
                          </p>
                        )}
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-current/20 text-[10px] font-extrabold font-mono-num shrink-0">
                        {esc.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {!isDetailModalOpen&&<ProviderVisitActionBar checkinReminder={unconfirmedKitCount>0?`${unconfirmedKitCount} sterile kit items remain unconfirmed. Check your sterile tray before beginning care.`:undefined} booking={activeVisit} disabled={Boolean(queueError)||isLoadingQueue}
          onChanged={updated=>{applyLiveBooking(updated);void loadPhase3VisitData(updated.id)}}
          onCheckinVerified={()=>setIsDetailModalOpen(true)}
          onOpenChart={()=>{if(activeVisit.checkinOtpVerifiedAt)setIsDetailModalOpen(true)}} onOpenPrescriptions={()=>setRxOpen(true)}/>}

      </div>

      {/* Clinical Chart / Auto-saving Vitals Modal */}
      {isDetailModalOpen && activeVisit.checkinOtpVerifiedAt && (
        <VisitDetailsModal
          booking={activeVisit}
          onClose={() => setIsDetailModalOpen(false)}
          onSaveVitals={handleSaveVitals}
          onUpdateStatus={async(id,status)=>{
            if(status!=='completed')throw Error('Use the visit next-step actions to change its status');
            const updated=await api.completeBookingByProvider(id);
            if(!updated?.id)throw Error('The server did not return the completion record');
            applyLiveBooking(updated);
          }}
          isProviderView={true}
          onBookingUpdated={applyLiveBooking}
        />
      )}

      {/* Mid-Visit Add-On Service Catalog Modal */}
      {isAddonModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsAddonModalOpen(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full max-h-[90vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#084d3e] text-white px-5 py-4 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h4 className="font-bold text-sm">Request Mid-Visit Add-On</h4>
                <p className="text-[11px] text-emerald-100">
                  Catalog prices sourced directly from Map2Medic DB
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddonModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={addonSearch}
                  onChange={(e) => setAddonSearch(e.target.value)}
                  placeholder="Search dressing, injection, vitals check, IV..."
                  className="w-full pl-9 pr-3 min-h-[42px] rounded-xl border border-slate-200 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#084d3e]"
                />
              </div>

              {addonCatalogLoading ? (
                <div className="h-32 rounded-xl bg-slate-100 skeleton-shimmer" />
              ) : filteredAddonCatalog.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  No priced services match "{addonSearch}".
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {filteredAddonCatalog.map((svc) => {
                    const isSelected = selectedAddonService?.id === svc.id;
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setSelectedAddonService(svc)}
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-emerald-50 border-[#084d3e] ring-1 ring-[#084d3e]'
                            : 'bg-slate-50/70 border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-extrabold text-slate-900 whitespace-normal break-words">
                            {svc.name}
                          </p>
                          <p className="text-[11px] text-slate-500 whitespace-normal break-words">
                            {svc.subCategoryName || svc.subtitle} · {svc.duration || 'Duration not recorded'}
                          </p>
                        </div>
                        <span className="font-mono-num text-xs font-extrabold text-[#084d3e] shrink-0">
                          ₹{svc.price}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedAddonService && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 whitespace-normal break-words">
                      Selected: {selectedAddonService.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAddonQty((q) => Math.max(1, q - 1))}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono-num text-xs font-extrabold w-5 text-center">
                        {addonQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAddonQty((q) => Math.min(20, q + 1))}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-300 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Clinical Reason (Shown to Patient)
                    </label>
                    <input
                      type="text"
                      value={addonReason}
                      onChange={(e) => setAddonReason(e.target.value)}
                      placeholder="e.g., Additional sterile dressing required for secondary wound site"
                      className="w-full px-3 min-h-[40px] rounded-xl bg-white border border-slate-200 text-xs focus:outline-hidden focus:ring-2 focus:ring-[#084d3e]"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs font-extrabold text-[#084d3e]">
                    <span>Add-On Amount for Patient Approval</span>
                    <span className="font-mono-num text-sm">
                      ₹{(selectedAddonService.price * addonQty).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-white grid grid-cols-2 gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsAddonModalOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedAddonService || addonSubmitting}
                onClick={handleSubmitAddonRequest}
                className="min-h-[44px] rounded-xl bg-[#084d3e] hover:bg-[#063f33] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                {addonSubmitting ? 'Sending Request...' : 'Send for Approval'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Escalate to Duty Doctor Modal */}
      {isEscalateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsEscalateModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-amber-600 text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm">Escalate to Duty Doctor</h4>
                <p className="text-[11px] text-amber-100">
                  Attaches latest recorded vitals snapshot automatically
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEscalateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {activeVisit.vitalsRecorded ? (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    Attached Vitals Snapshot
                  </span>
                  <p className="font-mono-num font-bold text-slate-800">
                    BP: {activeVisit.vitalsRecorded.bloodPressure || '—'} · Pulse:{' '}
                    {activeVisit.vitalsRecorded.pulseRate || '—'} · SpO₂:{' '}
                    {activeVisit.vitalsRecorded.spO2 || '—'}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  No vitals recorded yet for this visit. Duty Doctor will review your clinical note.
                </p>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Clinical Severity
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['ROUTINE', 'URGENT', 'CRITICAL'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setEscalateSeverity(sev)}
                      className={`min-h-[40px] rounded-xl text-xs font-extrabold border cursor-pointer ${
                        escalateSeverity === sev
                          ? sev === 'CRITICAL'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : sev === 'URGENT'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-[#084d3e] text-white border-[#084d3e]'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Clinical Assessment Note
                </label>
                <textarea
                  rows={3}
                  value={escalateNote}
                  onChange={(e) => setEscalateNote(e.target.value)}
                  placeholder="Describe symptoms, borderline vitals, or physician advice needed..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-xs focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEscalateModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={escalateSubmitting}
                  onClick={handleSubmitDoctorEscalation}
                  className="min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                >
                  {escalateSubmitting ? 'Alerting...' : 'Alert Duty Doctor'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lone-Worker SOS Safety Confirmation Modal (fallback if < 1s press) */}
      {isSosConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsSosConfirmOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-sm w-full border border-rose-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-rose-600 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertOctagon className="w-5 h-5" />
                <h4 className="font-bold text-sm">Trigger Lone-Worker SOS?</h4>
              </div>
              <button
                type="button"
                onClick={() => setIsSosConfirmOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                This immediately alerts Map2Medic Dispatch Safety Ops with your active visit #
                <strong className="text-slate-900">{activeVisit.id}</strong> and current GPS location.
              </p>
              <input
                type="text"
                value={sosNote}
                onChange={(e) => setSosNote(e.target.value)}
                placeholder="Optional situation note..."
                className="w-full px-3 min-h-[40px] rounded-xl border border-slate-200 text-xs focus:outline-hidden focus:ring-2 focus:ring-rose-500"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsSosConfirmOpen(false)}
                  className="min-h-[44px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sosSubmitting}
                  onClick={() => executeLoneWorkerSos(sosNote)}
                  className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                >
                  {sosSubmitting ? 'Sending SOS...' : 'Confirm SOS'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
