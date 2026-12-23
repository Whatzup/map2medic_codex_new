import React, { useEffect, useState, useCallback } from 'react';
import {
  Activity,
  AlertCircle,
  ShieldAlert,
  IndianRupee,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminOverviewMetrics } from '../../types/admin';

interface AdminOverviewTabProps {
  token: string;
  refreshSignal: number;
  onInspectBooking: (bookingId: string) => void;
  onInspectProvider: (providerId: string) => void;
  onJumpToBookingsQueue: () => void;
  onJumpToKycQueue: () => void;
}

const STATUS_TEXT_COLOR: Record<string, string> = {
  requested: 'text-amber-700',
  searching: 'text-amber-700',
  assigning: 'text-amber-700',
  awaiting_provider_approval: 'text-amber-700',
  reassigning: 'text-rose-700',
  provider_cancelled: 'text-rose-700',
  no_provider_available: 'text-rose-700',
  pending: 'text-amber-700',
  pending_review: 'text-amber-700',
  under_review: 'text-indigo-700',
  unverified: 'text-slate-600',
  approved: 'text-emerald-700',
};

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  token,
  refreshSignal,
  onInspectBooking,
  onInspectProvider,
  onJumpToBookingsQueue,
  onJumpToKycQueue,
}) => {
  const [metrics, setMetrics] = useState<AdminOverviewMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await adminApi.getOverviewMetrics(token);
      setMetrics(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load overview metrics.');
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics, refreshSignal]);

  if (isLoading && !metrics) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm font-semibold text-slate-500">
        Loading live operational telemetry…
      </div>
    );
  }

  if (error && !metrics) {
    return (
      <div className="bg-white border border-rose-200 rounded-xl p-6 space-y-3">
        <p className="text-sm font-bold text-rose-800">{error}</p>
        <button
          type="button"
          onClick={loadMetrics}
          className="min-h-[40px] px-4 bg-[#084d3e] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const kpis = metrics?.kpis || {
    activeVisits: 0,
    needsAttentionVisits: 0,
    pendingProviderKyc: 0,
    pendingDocuments: 0,
    todayGmvInr: 0,
    totalGmvInr: 0,
    totalBookings: 0,
    totalPatients: 0,
    totalProviders: 0,
    lowRatingAlerts: 0,
  };

  const stuckBookings = metrics?.actionQueue?.stuckBookings || [];
  const pendingProviders = metrics?.actionQueue?.pendingProviders || [];

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Active Visits</span>
            <Activity className="w-4 h-4 text-[#084d3e]" />
          </div>
          <p className="text-3xl font-extrabold font-heading font-mono-num text-slate-900">
            {kpis.activeVisits}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono-num">
            {kpis.totalBookings} total visits recorded
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Needs Dispatch Attention</span>
            <AlertCircle className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-3xl font-extrabold font-heading font-mono-num text-slate-900">
            {kpis.needsAttentionVisits}
          </p>
          <p className="text-xs text-rose-700 font-semibold mt-1.5">
            Unassigned or timed-out requests
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Pending Provider KYC</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-extrabold font-heading font-mono-num text-slate-900">
            {kpis.pendingProviderKyc}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono-num">
            {kpis.pendingDocuments} pending credentials · {kpis.totalProviders} clinicians
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Platform GMV</span>
            <IndianRupee className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-3xl font-extrabold font-heading font-mono-num text-slate-900">
            ₹{Math.round(kpis.totalGmvInr).toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 font-mono-num">
            Today ₹{Math.round(kpis.todayGmvInr).toLocaleString('en-IN')} · {kpis.lowRatingAlerts} low-rating alerts
          </p>
        </div>
      </div>

      {/* Operational Action Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Stuck Bookings Queue */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold font-heading text-slate-900">
                Bookings Requiring Intervention
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign an approved clinician or re-run auto-dispatch wave
              </p>
            </div>
            <button
              type="button"
              onClick={onJumpToBookingsQueue}
              className="min-h-[36px] px-3 text-xs font-bold text-[#084d3e] hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>All Bookings</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {stuckBookings.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              All active patient requests have an assigned specialist.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {stuckBookings.map((b) => {
                const st = (b.status || '').toLowerCase();
                return (
                  <div
                    key={b.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono-num font-bold text-slate-900">{b.id}</span>
                        <span className="text-slate-300">·</span>
                        <span className={`font-bold uppercase ${STATUS_TEXT_COLOR[st] || 'text-slate-700'}`}>
                          {b.status.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono-num text-slate-600 font-semibold">
                          ₹{Math.round(b.totalAmount)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 truncate">{b.serviceName}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {b.patientName} · {b.deliveryAddress || 'Address on file'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectBooking(b.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#084d3e] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Inspect
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pending Provider KYC Queue */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold font-heading text-slate-900">
                Clinician Onboarding &amp; KYC Queue
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dispatch engine gates out clinicians until status is approved
              </p>
            </div>
            <button
              type="button"
              onClick={onJumpToKycQueue}
              className="min-h-[36px] px-3 text-xs font-bold text-[#084d3e] hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Open Workbench</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {pendingProviders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No clinician applications or documents are awaiting review.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {pendingProviders.map((prov) => {
                const st = (prov.verificationStatus || '').toLowerCase();
                return (
                  <div
                    key={prov.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`font-bold uppercase ${STATUS_TEXT_COLOR[st] || 'text-slate-700'}`}>
                          {prov.verificationStatus.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono-num text-slate-600 font-semibold">
                          {prov.pendingDocs} pending docs
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 truncate">{prov.name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {prov.title} · {prov.email}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectProvider(prov.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#084d3e] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Review KYC
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
