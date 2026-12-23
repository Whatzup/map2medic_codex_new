import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useCareX } from '../../context/CareXContext';
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  ChevronRight,
  RefreshCw,
  Stethoscope,
  Timer,
  Trash2,
  Truck,
} from 'lucide-react';

export const ProviderNotificationsView: React.FC = () => {
  const {
    notifications,
    unreadNotifCount,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    clearAllNotifications,
    providers,
    activeProviderId,
    isLoggedIn,
    isAuthResolved,
    authenticatedRole,
    isLoadingDb,
    dbError,
    refreshData,
    openAuthModal,
    setActiveTab,
    fetchIncomingRequestsForProvider,
    respondToBookingRequest,
    subscribeRealtimeEvent,
    isRealtimeConnected,
  } = useCareX();

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(() => notifications.length === 0);
  const [incomingRequests, setIncomingRequests] = useState<any[]>([]);
  const [isResponding, setIsResponding] = useState(false);

  useEffect(() => {
    if (!isAuthResolved) return;
    if (!isProviderSession) {
      setIsInitialLoading(false);
      return;
    }
    let active = true;
    fetchNotifications().finally(() => {
      if (active) setIsInitialLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isAuthResolved, isProviderSession, fetchNotifications]);

  const wasWsConnectedRef = useRef(isRealtimeConnected);

  const loadIncomingOffers = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    try {
      const reqs = await fetchIncomingRequestsForProvider(currentProvider.id);
      setIncomingRequests(Array.isArray(reqs) ? reqs : []);
    } catch {}
  }, [isAuthResolved, currentProvider?.id, fetchIncomingRequestsForProvider]);

  useEffect(() => {
    if (!isAuthResolved || !currentProvider?.id) return;
    loadIncomingOffers();
    const tickTimer = setInterval(() => {
      setIncomingRequests((prev) =>
        prev
          .map((r) => ({ ...r, remainingSeconds: Math.max(0, Number(r.remainingSeconds || 0) - 1) }))
          .filter((r) => r.remainingSeconds > 0)
      );
    }, 1000);
    return () => {
      clearInterval(tickTimer);
    };
  }, [isAuthResolved, currentProvider?.id, loadIncomingOffers]);

  useEffect(() => {
    const reconnected = !wasWsConnectedRef.current && isRealtimeConnected;
    wasWsConnectedRef.current = isRealtimeConnected;
    if (reconnected && isAuthResolved && currentProvider?.id) {
      loadIncomingOffers();
      fetchNotifications(true);
    }
  }, [isRealtimeConnected, isAuthResolved, currentProvider?.id, loadIncomingOffers, fetchNotifications]);

  useEffect(() => {
    if (!currentProvider?.id) return;
    const providerId = currentProvider.id;
    return subscribeRealtimeEvent((event) => {
      if ((event.type === 'dispatch_offer' || event.type === 'dispatch_rerouted') && event.providerId === providerId && event.requestId) {
        const remaining = Number(event.remainingSeconds ?? event.expiresInSeconds ?? 20);
        if (remaining <= 0) return;
        const offer = {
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
        };
        setIncomingRequests((prev) => {
          const filtered = prev.filter(
            (r) => r.requestId !== offer.requestId && r.bookingId !== offer.bookingId
          );
          return [offer, ...filtered];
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
      }
    });
  }, [currentProvider?.id, subscribeRealtimeEvent]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([refreshData(), fetchNotifications(true)]);
    setIsRefreshing(false);
  };

  const handleRespond = async (requestId: string, action: 'ACCEPT' | 'DECLINE') => {
    if (!currentProvider?.id) return;
    setIsResponding(true);
    try {
      await respondToBookingRequest(requestId, action, currentProvider.id);
      setIncomingRequests((prev) => prev.filter((r) => r.requestId !== requestId));
      await fetchNotifications();
      if (action === 'ACCEPT') {
        setActiveTab('provider-visits');
      }
    } finally {
      setIsResponding(false);
    }
  };

  const getNotificationIcon = (type?: string) => {
    switch (type) {
      case 'dispatch':
        return (
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <Truck className="w-4 h-4" />
          </div>
        );
      case 'vitals':
        return (
          <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
        );
      case 'emergency':
        return (
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
        );
      case 'booking':
        return (
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
        );
      default:
        return (
          <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
        );
    }
  };

  const formatTime = (isoString?: string) => {
    if (!isoString) return 'Recent';
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return 'Recent';
      const diffMs = Date.now() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMs / 3600000);
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Recent';
    }
  };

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
          <p className="text-xs text-slate-500 leading-relaxed">
            Could not load real-time dispatch alerts from Hostinger MySQL.
          </p>
          <button
            type="button"
            onClick={handleRefresh}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Connection</span>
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
            <Bell className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">
            Loading Dispatch Notifications...
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Synchronizing your clinician session and dispatch alerts.
          </p>
        </div>
      </div>
    );
  }

  if (!isProviderSession || !currentProvider) {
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
              ? 'You are currently signed in as a Patient. Please sign in with a Care Provider account to view clinician dispatch alerts.'
              : 'Your clinician session is signed out or expired. Please log in to view live dispatch alerts.'}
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
        {/* Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900">
                  Dispatch Notifications
                </h1>
                {unreadNotifCount > 0 && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold font-mono-num bg-amber-500 text-white">
                    {unreadNotifCount} unread
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Live patient dispatch offers, visit confirmations &amp; MySQL alerts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {unreadNotifCount > 0 && (
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Mark all read</span>
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearAllNotifications}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-xs font-bold text-slate-600 hover:text-rose-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRefresh}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Live 20s Dispatch Offers */}
        {incomingRequests.length > 0 && (
          <div className="space-y-3">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="bg-gradient-to-r from-[#073b34] to-[#0a4a40] text-white p-4 sm:p-5 rounded-2xl shadow-md border border-emerald-700/80 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-300/40 text-emerald-100">
                    Active 20s Dispatch Offer
                  </span>
                  <span className="font-mono-num text-xs font-extrabold text-amber-200 flex items-center gap-1">
                    <Timer className="w-3.5 h-3.5 text-amber-300" />
                    00:{String(req.remainingSeconds).padStart(2, '0')}
                  </span>
                </div>
                <div>
                  <p className="text-sm sm:text-base font-extrabold font-heading">{req.serviceName}</p>
                  <p className="text-xs text-emerald-100 mt-0.5">
                    {req.patientName} · {req.deliveryAddress} ·{' '}
                    <span className="font-mono-num font-bold">₹{req.totalAmount}</span>
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isResponding}
                    onClick={() => handleRespond(req.requestId, 'DECLINE')}
                    className="min-h-[44px] py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-xs font-bold cursor-pointer"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={isResponding}
                    onClick={() => handleRespond(req.requestId, 'ACCEPT')}
                    className="min-h-[44px] py-2 rounded-xl bg-white hover:bg-emerald-50 text-[#073b34] text-xs font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept Visit</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Notifications List */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden divide-y divide-slate-100">
          {isInitialLoading && notifications.length === 0 ? (
            <div className="divide-y divide-slate-100" aria-busy="true" aria-label="Loading notifications">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="p-4 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl skeleton-shimmer shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="flex justify-between gap-2">
                      <div className="h-3.5 w-44 skeleton-shimmer rounded" />
                      <div className="h-3 w-12 skeleton-shimmer rounded" />
                    </div>
                    <div className="h-3 w-full skeleton-shimmer rounded" />
                    <div className="h-3 w-28 skeleton-shimmer rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center mx-auto">
                <Bell className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-extrabold text-slate-900">All Caught Up</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                No notifications found in Hostinger MySQL right now. New visit offers, status transitions, and medical board updates appear here automatically.
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                onClick={() => {
                  markNotificationRead(notif.id);
                  setActiveTab('provider-visits');
                }}
                className={`p-4 flex items-start gap-3 transition-colors cursor-pointer hover:bg-slate-50/80 ${
                  notif.isRead ? 'bg-white' : 'bg-amber-50/35'
                }`}
              >
                {getNotificationIcon(notif.type)}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">{notif.title}</span>
                      {!notif.isRead && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                    </div>
                    <span className="text-[10.5px] font-mono-num text-slate-400 shrink-0">
                      {formatTime(notif.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{notif.body}</p>
                  <div className="flex items-center justify-between mt-2.5">
                    <span className="text-[11px] font-bold text-[#084d3e] inline-flex items-center gap-0.5">
                      <span>View in My Visits</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                    {!notif.isRead && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markNotificationRead(notif.id);
                        }}
                        className="min-h-[36px] text-xs font-bold text-slate-600 hover:text-emerald-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
