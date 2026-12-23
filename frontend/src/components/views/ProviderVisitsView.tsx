import {ProviderVisitCard} from '../ProviderVisitCard';
import {ProviderActiveVisitView} from './ProviderActiveVisitView';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api, ApiError, isServiceUnavailableError } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import { Booking, ProviderVisitSummaryItem } from '../../types/carex';
import { ProviderVisitAuditDrawer } from '../modals/ProviderVisitAuditDrawer';
import { VisitDetailsModal } from '../modals/VisitDetailsModal';
import { ServiceIcon } from '../ServiceIcon';
import {
  Activity,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileCheck,
  FileText,
  KeyRound,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Stethoscope,
  Timer,
  Truck,
  X,
  XCircle,
} from 'lucide-react';

export const ProviderVisitsView: React.FC = () => {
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
    getCachedProviderVisits,
    invalidateProviderVisitsCache,
    fetchVisitDetail,
    updateBookingStatus,
    completeBookingByProvider,
    fetchIncomingRequestsForProvider,
    respondToBookingRequest,
    subscribeRealtimeEvent,
    isRealtimeConnected,
    showToast,
  } = useCareX();

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;

  const visitRequest=useRef(0);
  const [visitFilterTab, setVisitFilterTab] = useState<'active' | 'completed' | 'cancelled'>('active');
  const [visitSearchQuery, setVisitSearchQuery] = useState('');

  const initialCached = currentProvider?.id
    ? getCachedProviderVisits(currentProvider.id, 'active', '')
    : null;

  const [visits, setVisits] = useState<Booking[]>(() => initialCached?.visits || []);
  const [counts, setCounts] = useState<{ active: number; completed: number; cancelled: number; all: number }>(
    () => initialCached?.counts || { active: 0, completed: 0, cancelled: 0, all: 0 }
  );
  const [totalEarningsMonth, setTotalEarningsMonth] = useState<number>(
    () => initialCached?.totalEarningsMonth || 0
  );
  const [isLoadingVisits, setIsLoadingVisits] = useState<boolean>(() => !initialCached);
  const [isRefreshingBg, setIsRefreshingBg] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [authErrorNotice, setAuthErrorNotice] = useState<boolean>(false);

  const [expandedVisitId,setExpandedVisitId]=useState<string|null>(null);
  const [selectedBookingForDetail, setSelectedBookingForDetail] = useState<Booking | null>(null);
  const [auditBookingId, setAuditBookingId] = useState<string | null>(null);
  const [visitSummaryById, setVisitSummaryById] = useState<Record<string, ProviderVisitSummaryItem>>({});
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);


  const [incomingRequests, setIncomingRequests] = useState<any[]>([]);
  const [isRespondingRequest, setIsRespondingRequest] = useState(false);

  const loadVisits = useCallback(
    async (silent: boolean = false) => {
      if (!isAuthResolved || !currentProvider?.id) {
        setIsLoadingVisits(false);
        return;
      }
      const request=++visitRequest.current;
      if (!silent) {
        setIsLoadingVisits(true);
      } else {
        setIsRefreshingBg(true);
      }
      try {
        const res = await fetchProviderVisits(currentProvider.id, visitFilterTab, visitSearchQuery);
        if(request!==visitRequest.current)return;
        setVisits(res.visits);
        setCounts(res.counts);
        setTotalEarningsMonth(res.totalEarningsMonth);
        setFetchError(null);
        setAuthErrorNotice(false);
        if (visitFilterTab === 'completed' || visitFilterTab === 'cancelled') {
          api
            .getProviderVisitsPaginated({
              status: visitFilterTab,
              limit: 50,
              offset: 0,
              search: visitSearchQuery,
              providerId: currentProvider.id,
            })
            .then((paged) => {
              const map: Record<string, ProviderVisitSummaryItem> = {};
              for (const item of paged.visits || []) {
                map[item.bookingId] = item;
              }
              setVisitSummaryById((prev) => ({ ...prev, ...map }));
            })
            .catch(() => {});
        }
      } catch (err: any) {
        if(request!==visitRequest.current)return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setFetchError(null);
          setAuthErrorNotice(true);
        } else if (isServiceUnavailableError(err)) {
          setFetchError(err?.message || 'Database Connection Error / Service Unavailable');
        } else {
          setFetchError(err?.message || 'Unable to load visits.');
        }
      } finally {
        if(request===visitRequest.current){setIsLoadingVisits(false);setIsRefreshingBg(false);}
      }
    },
    [isAuthResolved, currentProvider?.id, visitFilterTab, visitSearchQuery, fetchProviderVisits, showToast]
  );

  useEffect(() => {
    if (!isAuthResolved) return;
    if (!currentProvider?.id) {
      setIsLoadingVisits(false);
      return;
    }
    setAuthErrorNotice(false);
    const cached = getCachedProviderVisits(currentProvider.id, visitFilterTab, visitSearchQuery);
    if (cached) {
      setVisits(cached.visits);
      setCounts(cached.counts);
      setTotalEarningsMonth(cached.totalEarningsMonth);
      setIsLoadingVisits(false);
      loadVisits(true);
    } else {
      loadVisits(false);
    }
  }, [isAuthResolved, currentProvider?.id, visitFilterTab, visitSearchQuery, getCachedProviderVisits, loadVisits]);

  const providerBookingsSig = useMemo(() => {
    if (!currentProvider?.id) return '';
    return bookings
      .filter((b) => b.providerId === currentProvider.id || b.status === 'requested')
      .map((b) => `${b.id}:${b.status}:${b.requestExpiresAt || ''}:${b.isCompletedByProvider ? '1' : '0'}`)
      .join('|');
  }, [bookings, currentProvider?.id]);

  const prevBookingsSigRef = useRef<string>(providerBookingsSig);

  useEffect(() => {
    if (prevBookingsSigRef.current !== providerBookingsSig) {
      prevBookingsSigRef.current = providerBookingsSig;
      if (isAuthResolved && currentProvider?.id) {
        invalidateProviderVisitsCache(currentProvider.id);
        loadVisits(true);
      }
    }
  }, [providerBookingsSig, isAuthResolved, currentProvider?.id, invalidateProviderVisitsCache, loadVisits]);

  const wasWsConnectedRef = useRef<boolean>(isRealtimeConnected);

  const checkIncoming = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    try {
      const reqs = await fetchIncomingRequestsForProvider(currentProvider.id);
      setIncomingRequests(Array.isArray(reqs) ? reqs : []);
    } catch {
      // Keep current offers untouched if snapshot fetch fails transiently
    }
  }, [isAuthResolved, currentProvider?.id, fetchIncomingRequestsForProvider]);

  useEffect(() => {
    if (!isAuthResolved || !currentProvider?.id) return;
    checkIncoming();

    const countdownInterval = setInterval(() => {
      setIncomingRequests((prev) =>
        prev
          .map((r) => ({ ...r, remainingSeconds: Math.max(0, Number(r.remainingSeconds || 0) - 1) }))
          .filter((r) => r.remainingSeconds > 0)
      );
    }, 1000);

    return () => {
      clearInterval(countdownInterval);
    };
  }, [isAuthResolved, currentProvider?.id, checkIncoming]);

  useEffect(() => {
    const reconnected = !wasWsConnectedRef.current && isRealtimeConnected;
    wasWsConnectedRef.current = isRealtimeConnected;
    if (reconnected && currentProvider?.id) {
      checkIncoming();
      invalidateProviderVisitsCache(currentProvider.id);
      loadVisits(true);
    }
  }, [isRealtimeConnected, currentProvider?.id, checkIncoming, invalidateProviderVisitsCache, loadVisits]);

  useEffect(() => {
    if (!currentProvider?.id) return;
    const providerId = currentProvider.id;
    return subscribeRealtimeEvent((event) => {
      if ((event.type === 'dispatch_offer' || event.type === 'dispatch_rerouted') && event.providerId === providerId && event.requestId) {
        const remaining = Number(event.remainingSeconds ?? event.expiresInSeconds ?? 20);
        if (remaining <= 0) return;
        const incomingOffer = {
          requestId: event.requestId,
          bookingId: event.bookingId || event.booking?.id,
          attemptNumber: event.attemptNumber || 1,
          passNumber: event.passNumber || 1,
          remainingSeconds: remaining,
          expiresAt: event.expiresAt,
          serviceName: event.serviceName || event.booking?.serviceName || 'Home Healthcare Visit',
          patientName: event.patientName || event.booking?.patientName || 'Patient',
          deliveryAddress: event.deliveryAddress || event.booking?.patientAddress || '',
          totalAmount: event.totalAmount ?? event.booking?.totalAmount ?? 0,
          timeSlot: event.timeSlot || event.booking?.timeSlot || 'Immediate',
        };
        setIncomingRequests((prev) => {
          const filtered = prev.filter(
            (r) => r.requestId !== incomingOffer.requestId && r.bookingId !== incomingOffer.bookingId
          );
          return [incomingOffer, ...filtered];
        });
      } else if (
        event.type === 'dispatch_expired' ||
        event.type === 'booking_declined' ||
        event.type === 'booking_accepted' ||
        event.type === 'booking_cancelled' ||
        event.type === 'no_provider_available'
      ) {
        const targetBookingId = event.bookingId || event.booking?.id;
        setIncomingRequests((prev) =>
          prev.filter(
            (r) =>
              (!event.requestId || r.requestId !== event.requestId) &&
              (!targetBookingId || r.bookingId !== targetBookingId)
          )
        );
        if (event.providerId === providerId || event.previousProviderId === providerId) {
          invalidateProviderVisitsCache(providerId);
          loadVisits(true);
        }
      } else if (
        [
          'provider_enroute',
          'provider_arrived',
          'otp_verified',
          'service_started',
          'booking_item_updated',
          'vitals_updated',
          'completion_confirmed',
          'booking_completed',
          'booking_status_updated',
        ].includes(event.type)
      ) {
        if (!event.providerId || event.providerId === providerId) {
          invalidateProviderVisitsCache(providerId);
          loadVisits(true);
        }
      }
    });
  }, [currentProvider?.id, subscribeRealtimeEvent, invalidateProviderVisitsCache, loadVisits]);

  const handleProviderRespond = async (requestId: string, action: 'ACCEPT' | 'DECLINE') => {
    if (!currentProvider?.id) return;
    setIsRespondingRequest(true);
    try {
      await respondToBookingRequest(requestId, action, currentProvider.id);
      setIncomingRequests((prev) => prev.filter((r) => r.requestId !== requestId));
      await refreshData();
      await loadVisits(true);
    } finally {
      setIsRespondingRequest(false);
    }
  };

  const handleOpenVisitDetail = async (job: Booking) => {
    const statusLower = String(job.status || '').toLowerCase();
    if (statusLower === 'completed' || statusLower === 'cancelled') {
      setAuditBookingId(job.id);
      return;
    }
    setSelectedBookingForDetail(null);
    if (!currentProvider?.id) return;
    setIsLoadingDetail(true);
    try {
      const fresh = await fetchVisitDetail(job.id, currentProvider.id);
      if(!fresh)throw Error("Visit is unavailable");
      setSelectedBookingForDetail(fresh);
    } catch {
      setSelectedBookingForDetail(null);showToast('Visit unavailable','Unable to load the current visit. Please retry.','error');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleSaveVitalsFromModal = async (bookingId: string, vitals: NonNullable<Booking['vitalsRecorded']>) => {
    try {
      if(!selectedBookingForDetail?.checkinOtpVerifiedAt)throw Error('Verify the Check-in OTP before editing clinical records');
      const result=await api.saveVisitVitals(bookingId,vitals);
      if(!result.booking?.id)throw Error('The server did not return the saved visit');
      setSelectedBookingForDetail(result.booking);
      showToast('Vitals Recorded', 'Clinical vitals saved to MySQL electronic medical record.', 'success');
      await loadVisits(true);
      if (currentProvider?.id) {
        const fresh = await fetchVisitDetail(bookingId, currentProvider.id);
        if (fresh) setSelectedBookingForDetail(fresh);
      }
    } catch (err: any) {
      showToast('Error Recording Vitals', err.message || 'Could not record vitals.', 'error');
      throw err;
    }
  };

  const handleUpdateStatus = async (bookingId: string, status: any) => {
    try {
      if (status === 'completed') {
        const updated = await completeBookingByProvider(bookingId);
        if (updated) {
          setSelectedBookingForDetail((prev) => (prev && prev.id === bookingId ? updated : prev));
        }
      } else {
        await updateBookingStatus(bookingId, status);
        setSelectedBookingForDetail((prev) => (prev && prev.id === bookingId ? { ...prev, status } : prev));
      }
      await loadVisits(true);
    } catch (err: any) {
      showToast('Status Update Error', err.message || 'Could not update status.', 'error');
      throw err;
    }
  };

  const visitFilters=(<div role="tablist" aria-label="Visit status" className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
            {[
              { id: 'active', label: `Active / In Progress (${counts.active})` },
              { id: 'completed', label: `Completed (${counts.completed})` },
              { id: 'cancelled', label: `Cancelled (${counts.cancelled})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab" aria-selected={visitFilterTab===tab.id}
                onClick={() => {setExpandedVisitId(null);visitRequest.current++;setVisits([]);setIsLoadingVisits(true);setVisitFilterTab(tab.id as any)}}
                className={`min-h-[42px] py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  visitFilterTab === tab.id ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>);

  const activeError = fetchError || dbError;

  if (activeError) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-14 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-rose-200 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">
            Unable to load visits
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            {activeError}
          </p>
          <button
            type="button"
            onClick={async () => {
              await refreshData();
              await loadVisits(false);
            }}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Database Connection</span>
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthResolved || (isProviderSession && isLoadingDb && !currentProvider)) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-14 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <ClipboardList className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">Loading Clinician Visits...</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Synchronizing your practitioner profile and visit queue with MySQL.
          </p>
        </div>
      </div>
    );
  }

  if (!currentProvider || authErrorNotice) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-16 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <Stethoscope className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">
            Provider Sign In Required
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            {isLoggedIn && authenticatedRole === 'patient'
              ? 'You are currently signed in as a Patient. Please sign in with a Care Provider account to view assigned visits and dispatch offers.'
              : 'Your clinician session is signed out or expired. Please sign in to load your live visits and dispatch queue.'}
          </p>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => openAuthModal('provider', 'login')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer active:scale-[0.98]"
            >
              Sign In as Care Provider
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('provider', 'signup')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer active:scale-[0.98]"
            >
              Register as Care Provider
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-5 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Page Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900 truncate">
                My Visits &amp; Dispatch Queue
              </h1>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                {currentProvider.name} · Live MySQL lifecycle &amp; OTP verification
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (currentProvider?.id) invalidateProviderVisitsCache(currentProvider.id);
              loadVisits(false);
            }}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-bold text-slate-700 hover:text-emerald-800 flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingVisits || isRefreshingBg ? 'animate-spin text-emerald-700' : ''}`}
            />
            <span className="hidden sm:inline">Sync</span>
          </button>
        </div>

        {/* INCOMING 20-SECOND VISIT REQUESTS BANNER */}
        {incomingRequests.length > 0 && (
          <div className="space-y-3">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="bg-gradient-to-r from-[#073b34] to-[#0a4a40] text-white p-4 sm:p-5 rounded-2xl shadow-md border border-emerald-700/80 relative overflow-hidden"
              >
                <div className="absolute top-0 inset-x-0 bg-black/25 h-2">
                  <div
                    className="bg-emerald-400 h-full transition-all duration-1000 ease-linear"
                    style={{ width: `${Math.min(100, Math.max(0, (req.remainingSeconds / 20) * 100))}%` }}
                  />
                </div>

                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mt-2">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase bg-emerald-500/20 border border-emerald-300/40 text-emerald-100">
                        Urgent Offer #{req.attemptNumber || 1}
                      </span>
                      <span className="flex items-center gap-1.5 font-mono-num text-xs font-extrabold text-amber-200 bg-black/30 px-2.5 py-0.5 rounded-lg border border-amber-300/40">
                        <Timer className="w-3.5 h-3.5 text-amber-300" />
                        00:{String(req.remainingSeconds).padStart(2, '0')}
                      </span>
                    </div>

                    <h3 className="text-base font-extrabold font-heading tracking-tight text-white">
                      {req.serviceName}
                    </h3>

                    <div className="grid grid-cols-2 gap-2 text-xs text-emerald-100 font-medium">
                      <div className="truncate">
                        <p className="truncate">
                          <strong className="text-white">{req.patientName}</strong>
                        </p>
                        <p className="truncate text-[11px]">{req.deliveryAddress}</p>
                      </div>
                      <div>
                        <p className="font-mono-num">
                          Total: <strong className="text-white text-sm font-extrabold">₹{req.totalAmount}</strong>
                        </p>
                        <p className="truncate text-[11px]">{req.timeSlot}</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:flex items-center gap-2 shrink-0 w-full md:w-auto">
                    <button
                      type="button"
                      disabled={isRespondingRequest}
                      onClick={() => handleProviderRespond(req.requestId, 'DECLINE')}
                      className="min-h-[44px] px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/25 text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      disabled={isRespondingRequest}
                      onClick={() => handleProviderRespond(req.requestId, 'ACCEPT')}
                      className="min-h-[44px] px-4 py-2 bg-white hover:bg-emerald-50 text-[#073b34] font-extrabold rounded-xl text-xs shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.97] disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-700" />
                      <span>Accept (00:{String(req.remainingSeconds).padStart(2, '0')})</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* VISIT METRICS BAR: Strict 2-Col Mobile / 3-Col Desktop */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Active Visits</span>
            <p className="text-xl font-extrabold text-slate-900 font-mono-num">{counts.active}</p>
            <span className="text-[10.5px] text-emerald-700 font-medium block">Ongoing dispatches</span>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Completed</span>
            <p className="text-xl font-extrabold text-emerald-800 font-mono-num">{counts.completed}</p>
            <span className="text-[10.5px] text-slate-500 font-medium block">Confirmed by patient &amp; provider</span>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">Earnings</span>
            <p className="text-xl font-extrabold text-slate-900 font-mono-num">
              ₹{totalEarningsMonth.toLocaleString()}
            </p>
            <span className="text-[10.5px] text-slate-500 font-medium block">Verified payout total</span>
          </div>
        </div>

        {/* SEGMENTED FILTER TABS + SEARCH + VISITS LIST */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 space-y-3.5">
          {/* Top Segmented Filter Tabs */}
          {visitFilters}

          {/* Search Input */}
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={visitSearchQuery}
              onChange={(e) => setVisitSearchQuery(e.target.value)}
              placeholder="Search visits by patient name, ID, procedure, or address..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          {/* Visits List */}
          <div className="space-y-3">
            {isLoadingVisits && visits.length === 0 ? (
              <div className="space-y-3" aria-busy="true" aria-label="Loading visits">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg skeleton-shimmer" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-36 skeleton-shimmer rounded" />
                          <div className="h-2.5 w-20 skeleton-shimmer rounded" />
                        </div>
                      </div>
                      <div className="h-5 w-24 skeleton-shimmer rounded-lg" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="h-3 w-full skeleton-shimmer rounded" />
                      <div className="h-3 w-full skeleton-shimmer rounded" />
                    </div>
                    <div className="h-10 w-full skeleton-shimmer rounded-xl" />
                  </div>
                ))}
              </div>
            ) : visits.length > 0 ? (
              visits.map(job=><ProviderVisitCard key={job.id} booking={job} expanded={expandedVisitId===job.id}
                onToggle={()=>setExpandedVisitId(previous=>previous===job.id?null:job.id)} onViewSummary={()=>setAuditBookingId(job.id)}>
                {expandedVisitId===job.id&&(['accepted','assigned','confirmed','enroute','en_route','on_the_way','arrived','arriving','in_progress','service_started','awaiting_completion_confirmation'].includes(job.status)&&job.providerId===currentProvider.id?
                  <ProviderActiveVisitView visitId={job.id} onSelectVisit={id=>{setVisitSearchQuery('');setExpandedVisitId(id)}}/>:<button className="min-h-11 rounded-xl border px-4" onClick={()=>void handleOpenVisitDetail(job)}>View Visit Details</button>)}
              </ProviderVisitCard>)
            ) : (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-1.5">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <p className="font-bold text-slate-800">
                  No {visitFilterTab === 'active' ? 'Active' : visitFilterTab === 'completed' ? 'Completed' : 'Cancelled'}{' '}
                  Visits Found
                </p>
                <p className="text-[11px]">
                  {visitSearchQuery.trim()
                    ? 'No MySQL visit records matched your search query.'
                    : 'Your MySQL visit queue for this tab is currently empty.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* DETAIL MODAL FOR ACTIVE VISITS */}
      {selectedBookingForDetail && (
        <VisitDetailsModal
          booking={selectedBookingForDetail}
          onClose={() => setSelectedBookingForDetail(null)}
          onSaveVitals={(bId, vitals) => handleSaveVitalsFromModal(bId, vitals)}
          onUpdateStatus={(bId, status) => handleUpdateStatus(bId, status)}
          isProviderView={true}
          onBookingUpdated={updated=>{setSelectedBookingForDetail(updated);void loadVisits(true)}}
        />
      )}

      {/* READ-ONLY POST-VISIT AUDIT DRAWER FOR COMPLETED / CANCELLED VISITS */}
      {auditBookingId && (
        <ProviderVisitAuditDrawer
          bookingId={auditBookingId}
          onClose={() => setAuditBookingId(null)}
        />
      )}

      {isLoadingDetail && (
        <div className="fixed top-20 inset-x-4 z-[90] mx-auto max-w-md rounded-xl border bg-white p-3 text-sm shadow" role="status">
          Loading latest visit record...
        </div>
      )}
    </div>
  );
};
