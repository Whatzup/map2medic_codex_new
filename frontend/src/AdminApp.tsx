import {AdminOperationsTab} from './components/admin/AdminOperationsTab';
import {ScreenErrorBoundary} from './components/ScreenErrorBoundary';
import {AdminFinanceTab} from './components/admin/AdminFinanceTab';
import {SafetyQueue} from './components/admin/SafetyQueue';
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RefreshCw, X, XCircle } from 'lucide-react';
import { adminApi, api, setAuthToken } from './api/client';
import type { AdminPrincipal, AdminTabKey } from './types/admin';
import { AdminAuthGate } from './components/admin/AdminAuthGate';
import { AdminLayout } from './components/admin/AdminLayout';
import { AdminSecurityModal } from './components/admin/AdminSecurityModal';
import { AdminOverviewTab } from './components/admin/AdminOverviewTab';
import { AdminVerificationTab } from './components/admin/AdminVerificationTab';
import { AdminBookingsTab } from './components/admin/AdminBookingsTab';
import { AdminUsersTab } from './components/admin/AdminUsersTab';
import { AdminCatalogTab } from './components/admin/AdminCatalogTab';
import { AdminFeedbackTab } from './components/admin/AdminFeedbackTab';
import { AdminAuditLogsTab } from './components/admin/AdminAuditLogsTab';

interface AdminToast {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

export default function AdminApp() {
  // In-memory admin JWT & principal (strictly isolated from localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminPrincipal, setAdminPrincipal] = useState<AdminPrincipal | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTabKey>('overview');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);

  // Database health status
  const [isDbAvailable, setIsDbAvailable] = useState(true);
  const [isLoadingDb, setIsLoadingDb] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  // Cross-tab deep-link state
  const [focusedProviderId, setFocusedProviderId] = useState<string | null>(null);
  const [focusedBookingId, setFocusedBookingId] = useState<string | null>(null);
  const [bookingsInitialBucket, setBookingsInitialBucket] = useState<string>('all');

  // Live sidebar counters
  const [pendingKycCount, setPendingKycCount] = useState(0);
  const [needsAttentionCount, setNeedsAttentionCount] = useState(0);

  // Standalone toast queue
  const [toasts, setToasts] = useState<AdminToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (title: string, message: string, type: 'success' | 'error' | 'info' = 'info') => {
      const id = `adm-toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const checkDbStatus = useCallback(async () => {
    setIsLoadingDb(true);
    try {
      const res = await api.getDbStatus();
      setIsDbAvailable(Boolean(res?.isDbAvailable));
      setDbError(res?.isDbAvailable ? null : res?.error || 'Database Connection Error / Service Unavailable');
    } catch (err: any) {
      setIsDbAvailable(false);
      setDbError(err?.message || 'Database Connection Error / Service Unavailable');
    } finally {
      setIsLoadingDb(false);
    }
  }, []);

  useEffect(() => {
    checkDbStatus();
  }, [checkDbStatus]);

  const loadSidebarCounts = useCallback(async () => {
    if (!adminToken) return;
    try {
      const res = await adminApi.getOverviewMetrics(adminToken);
      setPendingKycCount(res.kpis?.pendingProviderKyc || 0);
      setNeedsAttentionCount(res.kpis?.needsAttentionVisits || 0);
    } catch {
      // Handled inside individual tabs or DB status banner
    }
  }, [adminToken]);

  useEffect(() => {
    loadSidebarCounts();
  }, [loadSidebarCounts, refreshSignal]);

  const handleAuthenticated = (token: string, principal: AdminPrincipal) => {
    setAuthToken(token);
    setAdminToken(token);
    setAdminPrincipal(principal);

    const hasPerm = (perm: string) =>
      principal.adminRole === 'super_admin' || principal.permissions.includes(perm);

    const fallbackOrder: { tab: AdminTabKey; perm: string }[] = [
      { tab: 'overview', perm: 'overview:read' },
      { tab: 'verification', perm: 'providers:read' },
      { tab: 'bookings', perm: 'bookings:read' },
      { tab: 'users', perm: 'users:read' },
      { tab: 'catalog', perm: 'catalog:read' },
      { tab: 'feedback', perm: 'feedback:read' },
      {tab:'operations',perm:'bookings:write'},
      {tab:'finance',perm:'payouts:approve'},
      { tab: 'audit', perm: 'audit_logs:read' },
    ];
    const firstAllowed = fallbackOrder.find((item) => hasPerm(item.perm))?.tab || 'overview';
    setActiveTab(firstAllowed);
  };

  const handleGlobalRefresh = () => {
    setRefreshSignal((s) => s + 1);
    checkDbStatus();
  };

  const handleDataMutated = useCallback(() => {
    setRefreshSignal((s) => s + 1);
  }, []);

  const handleSignOut = () => {
    adminApi.logout().catch(() => {
      showToast('Sign-out incomplete', 'Could not confirm server logout. Close this browser on shared devices.', 'error');
    });
    setAuthToken(null);
    setAdminToken(null);
    setAdminPrincipal(null);
    setPendingKycCount(0);
    setNeedsAttentionCount(0);
  };

  const showDbDownBanner = Boolean(dbError) || (!isLoadingDb && !isDbAvailable);
  const dbDownBanner = showDbDownBanner ? (
    <div
      role="alert"
      data-testid="admin-db-down-banner"
      className="bg-rose-600 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-md z-40 border-b border-rose-700"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
        <span className="truncate">
          {dbError || 'Database Connection Error / Service Unavailable (HTTP 503)'}
        </span>
      </div>
      <button
        type="button"
        onClick={checkDbStatus}
        disabled={isLoadingDb}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-rose-700 hover:bg-rose-50 font-extrabold text-[11px] shrink-0 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDb ? 'animate-spin' : ''}`} />
        <span>Retry</span>
      </button>
    </div>
  ) : null;

  return (
    <div className="min-h-screen w-full bg-[#f8fafc] text-slate-900 selection:bg-[#084d3e] selection:text-white">
      {dbDownBanner}

      {!adminToken || !adminPrincipal ? (
        <AdminAuthGate onAuthenticated={handleAuthenticated} />
      ) : (
        <>
          <AdminLayout
            admin={adminPrincipal}
            activeTab={activeTab}
            onSelectTab={(tab) => {
              if (tab !== 'bookings') setBookingsInitialBucket('all');
              setActiveTab(tab);
            }}
            pendingKycCount={pendingKycCount}
            needsAttentionCount={needsAttentionCount}
            isDbAvailable={isDbAvailable}
            isLoadingDb={isLoadingDb}
            dbError={dbError}
            onRefresh={handleGlobalRefresh}
            onOpenSecurity={() => setIsSecurityModalOpen(true)}
            onSignOut={handleSignOut}
          >
            {(adminPrincipal.adminRole==='super_admin'||adminPrincipal.permissions.includes('bookings:write')) &&
              <SafetyQueue token={adminToken}/>}
            <ScreenErrorBoundary key={`${adminPrincipal.uid}:${activeTab}`} onHome={()=>setActiveTab('overview')}>
            {activeTab === 'overview' && (
              <AdminOverviewTab
                token={adminToken}
                refreshSignal={refreshSignal}
                onInspectBooking={(bookingId) => {
                  setFocusedBookingId(bookingId);
                  setBookingsInitialBucket('all');
                  setActiveTab('bookings');
                }}
                onInspectProvider={(providerId) => {
                  setFocusedProviderId(providerId);
                  setActiveTab('verification');
                }}
                onJumpToBookingsQueue={() => {
                  setFocusedBookingId(null);
                  setBookingsInitialBucket('needs_attention');
                  setActiveTab('bookings');
                }}
                onJumpToKycQueue={() => {
                  setFocusedProviderId(null);
                  setActiveTab('verification');
                }}
              />
            )}

            {activeTab === 'verification' && (
              <AdminVerificationTab
                token={adminToken}
                admin={adminPrincipal}
                refreshSignal={refreshSignal}
                initialProviderId={focusedProviderId}
                onDataMutated={handleDataMutated}
                onNotify={showToast}
              />
            )}

            {activeTab === 'bookings' && (
              <AdminBookingsTab
                token={adminToken}
                admin={adminPrincipal}
                refreshSignal={refreshSignal}
                initialBookingId={focusedBookingId}
                initialBucket={bookingsInitialBucket}
                onDataMutated={handleDataMutated}
                onNotify={showToast}
              />
            )}

            {activeTab === 'users' && (
              <AdminUsersTab
                token={adminToken}
                admin={adminPrincipal}
                refreshSignal={refreshSignal}
                onDataMutated={handleDataMutated}
                onNotify={showToast}
              />
            )}

            {activeTab === 'catalog' && (
              <AdminCatalogTab
                token={adminToken}
                admin={adminPrincipal}
                refreshSignal={refreshSignal}
                onDataMutated={handleDataMutated}
                onNotify={showToast}
              />
            )}

            {activeTab === 'feedback' && <AdminFeedbackTab token={adminToken} refreshSignal={refreshSignal} />}

            {activeTab==='operations'&&<AdminOperationsTab key={adminPrincipal.uid} token={adminToken} supervisor={adminPrincipal.adminRole==='super_admin'}/>}
            {activeTab==='finance' && <AdminFinanceTab key={adminPrincipal.uid} token={adminToken} refreshSignal={refreshSignal}/>}
            {activeTab === 'audit' && (
              <AdminAuditLogsTab
                token={adminToken}
                refreshSignal={refreshSignal}
                onNotify={showToast}
              />
            )}
            </ScreenErrorBoundary>
          </AdminLayout>

          <AdminSecurityModal
            isOpen={isSecurityModalOpen}
            token={adminToken}
            admin={adminPrincipal}
            onClose={() => setIsSecurityModalOpen(false)}
            on2faChanged={(enabled) => {
              setAdminPrincipal((prev) => (prev ? { ...prev, is2faEnabled: enabled } : prev));
              showToast(
                'Security Updated',
                enabled ? 'TOTP 2FA enabled on your admin account.' : 'TOTP 2FA disabled.',
                'success'
              );
            }}
          />
        </>
      )}

      {/* Standalone Admin Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto bg-white border border-slate-200 rounded-xl p-3.5 shadow-lg flex items-start gap-2.5 text-xs"
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : toast.type === 'error' ? (
                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-[#084d3e] shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <p className="font-bold text-slate-900">{toast.title}</p>
                <p className="text-slate-600 mt-0.5 leading-snug">{toast.message}</p>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
