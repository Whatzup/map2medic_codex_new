import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  FileText,
  Activity,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import { adminApi } from '../../api/client';
import type {
  AdminBookingItem,
  AdminBookingTimelineResponse,
  AdminPrincipal,
} from '../../types/admin';

interface AdminBookingsTabProps {
  token: string;
  admin: AdminPrincipal;
  refreshSignal: number;
  initialBookingId?: string | null;
  initialBucket?: string;
  onDataMutated: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'error' | 'info') => void;
}

const BUCKET_OPTIONS = [
  { key: 'needs_attention', label: 'Needs Attention' },
  { key: 'active', label: 'Active In-Field' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All Bookings' },
] as const;

const STATUS_CLASS: Record<string, string> = {
  completed: 'text-emerald-700',
  in_progress: 'text-teal-700',
  arrived: 'text-indigo-700',
  enroute: 'text-indigo-700',
  accepted: 'text-teal-700',
  requested: 'text-amber-700',
  searching: 'text-amber-700',
  assigning: 'text-amber-700',
  awaiting_provider_approval: 'text-amber-700',
  reassigning: 'text-rose-700',
  provider_cancelled: 'text-rose-700',
  no_provider_available: 'text-rose-700',
  cancelled: 'text-rose-700',
};

export const AdminBookingsTab: React.FC<AdminBookingsTabProps> = ({
  token,
  admin,
  refreshSignal,
  initialBookingId,
  initialBucket,
  onDataMutated,
  onNotify,
}) => {
  const canWrite =
    admin.adminRole === 'super_admin' || admin.permissions.includes('bookings:write');
  const canOverride =
    admin.adminRole === 'super_admin' || admin.permissions.includes('bookings:override');

  const [bucket, setBucket] = useState<string>(initialBucket || 'all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [bookings, setBookings] = useState<AdminBookingItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Visit Inspector Slide-Over Drawer
  const [inspectingId, setInspectingId] = useState<string | null>(initialBookingId || null);
  const [timeline, setTimeline] = useState<AdminBookingTimelineResponse | null>(null);
  const [isLoadingTimeline, setIsLoadingTimeline] = useState(false);
  const [isMutating, setIsMutating] = useState(false);

  // Reassign & Override form state
  const [reassignMode, setReassignMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [targetProviderId, setTargetProviderId] = useState('');
  const [reassignReason, setReassignReason] = useState('Admin dispatch intervention');

  const [overrideStatus, setOverrideStatus] = useState('in_progress');
  const [overrideReason, setOverrideReason] = useState('');

  useEffect(() => {
    if (initialBucket) setBucket(initialBucket);
  }, [initialBucket]);

  useEffect(() => {
    if (initialBookingId) setInspectingId(initialBookingId);
  }, [initialBookingId]);

  const loadBookings = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getBookings(token, {
        bucket,
        search: appliedSearch,
        page,
        limit: 20,
      });
      setBookings(Array.isArray(res.items) ? res.items : []);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
    } catch (err: any) {
      onNotify('Bookings Error', err?.message || 'Unable to load bookings.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, bucket, appliedSearch, page, onNotify]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings, refreshSignal]);

  const loadTimeline = useCallback(
    async (bookingId: string) => {
      setIsLoadingTimeline(true);
      try {
        const res = await adminApi.getBookingTimeline(token, bookingId);
        setTimeline(res);
        setTargetProviderId(res.eligibleProviders?.[0]?.id || '');
        setOverrideStatus(res.booking?.status || 'in_progress');
      } catch (err: any) {
        onNotify('Inspector Error', err?.message || 'Unable to load booking timeline.', 'error');
        setInspectingId(null);
      } finally {
        setIsLoadingTimeline(false);
      }
    },
    [token, onNotify]
  );

  useEffect(() => {
    if (inspectingId) {
      loadTimeline(inspectingId);
    } else {
      setTimeline(null);
    }
  }, [inspectingId, loadTimeline]);

  const handleReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingId) return;
    if (reassignMode === 'MANUAL' && !targetProviderId) {
      onNotify('Select Clinician', 'Choose an approved clinician for manual assignment.', 'error');
      return;
    }
    setIsMutating(true);
    try {
      await adminApi.reassignBooking(token, inspectingId, {
        mode: reassignMode,
        providerId: reassignMode === 'MANUAL' ? targetProviderId : undefined,
        reason: reassignReason.trim() || 'Admin operational reassignment',
      });
      onNotify('Dispatch Updated', `Booking ${inspectingId} reassigned.`, 'success');
      await Promise.all([loadTimeline(inspectingId), loadBookings()]);
      onDataMutated();
    } catch (err: any) {
      onNotify('Reassign Failed', err?.message || 'Unable to reassign booking.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleOverrideStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingId || !overrideReason.trim()) return;
    setIsMutating(true);
    try {
      await adminApi.overrideBookingStatus(token, inspectingId, {
        status: overrideStatus,
        reason: overrideReason.trim(),
      });
      onNotify('Status Overridden', `Booking ${inspectingId} moved to ${overrideStatus}.`, 'success');
      setOverrideReason('');
      await Promise.all([loadTimeline(inspectingId), loadBookings()]);
      onDataMutated();
    } catch (err: any) {
      onNotify('Override Failed', err?.message || 'Unable to override booking status.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {BUCKET_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setBucket(opt.key);
                setPage(1);
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                bucket === opt.key
                  ? 'bg-[#084d3e] text-white border-[#084d3e]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedSearch(searchInput.trim());
          }}
          className="flex items-center gap-2 w-full xl:w-80"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Booking ID, patient, specialist…"
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] px-3.5 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap"
          >
            Search
          </button>
        </form>
      </div>

      {/* Bookings Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Booking ID</th>
                <th className="py-3 px-4">Patient &amp; Service</th>
                <th className="py-3 px-4">Specialist</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">OTP / Dual</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading bookings…
                  </td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No bookings match this filter.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => {
                  const st = (b.status || '').toLowerCase();
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        <div>{b.id}</div>
                        <div className="text-[11px] font-normal text-slate-400">
                          {b.assignmentMode} · {b.scheduledDate?.slice(0, 10) || ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-bold text-slate-900 truncate">{b.serviceName}</div>
                        <div className="text-slate-500 truncate">
                          {b.patientName}
                          {b.rxCount > 0 ? ` · ${b.rxCount} Rx` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">
                          {b.providerName || 'Unassigned'}
                        </div>
                        {b.providerTitle && (
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                            {b.providerTitle}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`font-bold uppercase ${STATUS_CLASS[st] || 'text-slate-700'}`}>
                          {b.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono-num whitespace-nowrap text-slate-600">
                        <div>OTP: {b.startServiceOtp || '—'}</div>
                        <div className="text-[11px] text-slate-400">
                          P:{b.isCompletedByPatient ? 'Yes' : 'No'} · N:
                          {b.isCompletedByProvider ? 'Yes' : 'No'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                        <div className="font-bold text-slate-900">₹{Math.round(b.totalAmount)}</div>
                        <div className="text-[11px] uppercase text-slate-500">{b.paymentStatus}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setInspectingId(b.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#084d3e] cursor-pointer"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span className="font-mono-num">
            {totalCount} total · Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-w-[34px] min-h-[34px] border border-slate-200 rounded-lg flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-w-[34px] min-h-[34px] border border-slate-200 rounded-lg flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Visit Inspector Slide-Over Drawer */}
      {inspectingId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-2xl bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Visit Inspector (PHI Audited)
                </p>
                <h3 className="text-base font-extrabold font-heading font-mono-num text-slate-900">
                  {inspectingId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectingId(null)}
                className="min-w-[38px] min-h-[38px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {isLoadingTimeline || !timeline ? (
                <div className="py-16 text-center text-sm text-slate-500">
                  Loading clinical timeline and dispatch attempts…
                </div>
              ) : (
                <>
                  {/* Visit Core Facts */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-slate-200 pb-5">
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px]">Status</span>
                      <p className="font-bold text-slate-900 uppercase mt-0.5">
                        {(timeline.booking.status || '').replace(/_/g, ' ')}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px]">Start OTP</span>
                      <p className="font-mono-num font-bold text-slate-900 mt-0.5">
                        {timeline.booking.startServiceOtp || '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px]">Settlement</span>
                      <p className="font-mono-num font-bold text-slate-900 mt-0.5">
                        ₹{Math.round(timeline.booking.totalAmount)} · {timeline.booking.paymentStatus}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400 font-bold uppercase text-[10px]">Dual Complete</span>
                      <p className="font-mono-num font-semibold text-slate-800 mt-0.5">
                        Pat:{timeline.booking.isCompletedByPatient ? 'Yes' : 'No'} / Clin:
                        {timeline.booking.isCompletedByProvider ? 'Yes' : 'No'}
                      </p>
                    </div>
                    <div className="col-span-2 sm:col-span-4 pt-1">
                      <p className="font-bold text-slate-900">{timeline.booking.serviceName}</p>
                      <p className="text-slate-600 mt-0.5">
                        Patient: <strong>{timeline.booking.patientName}</strong> (
                        {timeline.booking.patientPhone || 'no phone'}) · Clinician:{' '}
                        <strong>{timeline.booking.providerName || 'Unassigned'}</strong>
                      </p>
                      <p className="text-slate-500 mt-0.5">{timeline.booking.deliveryAddress}</p>
                      {timeline.booking.medicalNotes && (
                        <p className="text-slate-700 mt-1.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                          Notes: {timeline.booking.medicalNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Dispatch Reassignment */}
                  {canWrite && !['completed', 'cancelled'].includes((timeline.booking.status || '').toLowerCase()) && (
                    <form onSubmit={handleReassign} className="space-y-3 border-b border-slate-200 pb-5">
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-[#084d3e]" />
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          Reassign Clinician or Re-Dispatch
                        </h4>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          value={reassignMode}
                          onChange={(e) => setReassignMode(e.target.value as 'MANUAL' | 'AUTO')}
                          className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                        >
                          <option value="MANUAL">Direct Manual Assignment</option>
                          <option value="AUTO">Re-Run Auto Dispatch Wave</option>
                        </select>

                        {reassignMode === 'MANUAL' && (
                          <select
                            value={targetProviderId}
                            onChange={(e) => setTargetProviderId(e.target.value)}
                            className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                          >
                            <option value="">Select approved clinician…</option>
                            {timeline.eligibleProviders.map((ep) => (
                              <option key={ep.id} value={ep.id}>
                                {ep.name} ({ep.isAvailable ? 'Online' : 'Offline'})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={reassignReason}
                          onChange={(e) => setReassignReason(e.target.value)}
                          placeholder="Reason for reassignment"
                          className="flex-1 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                        />
                        <button
                          type="submit"
                          disabled={isMutating}
                          className="min-h-[40px] px-4 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          Apply Dispatch
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Override Status */}
                  {canOverride && (
                    <form onSubmit={handleOverrideStatus} className="space-y-3 border-b border-slate-200 pb-5">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                          Audited Status Override / Cancel
                        </h4>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <select
                          value={overrideStatus}
                          onChange={(e) => setOverrideStatus(e.target.value)}
                          className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                        >
                          <option value="requested">requested</option>
                          <option value="accepted">accepted</option>
                          <option value="enroute">enroute</option>
                          <option value="arrived">arrived</option>
                          <option value="in_progress">in_progress</option>
                          <option value="completed">completed</option>
                          <option value="cancelled">cancelled</option>
                        </select>
                        <input
                          type="text"
                          required
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="Mandatory audit reason…"
                          className="sm:col-span-2 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isMutating || !overrideReason.trim()}
                          className="min-h-[38px] px-4 border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Execute Audited Override
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Prescriptions & Vitals */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 border-b border-slate-200 pb-5 text-xs">
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-500">
                        <FileText className="w-3.5 h-3.5" />
                        <span>Prescriptions ({timeline.prescriptions.length})</span>
                      </div>
                      {timeline.prescriptions.length === 0 ? (
                        <p className="text-slate-500">No prescriptions attached.</p>
                      ) : (
                        <div className="space-y-2">
                          {timeline.prescriptions.map((rx) => (
                            <div key={rx.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                              <p className="font-bold text-slate-900">{rx.medicationName || 'Rx Record'}</p>
                              <p className="text-slate-600">{rx.doctor || 'Prescribing Doctor'}</p>
                              {rx.fileUrl && (
                                <a
                                  href={rx.fileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-block mt-1 font-bold text-[#084d3e] hover:underline"
                                >
                                  Open {rx.fileName || 'Prescription File'}
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-500">
                        <Activity className="w-3.5 h-3.5" />
                        <span>Recorded Vitals ({timeline.vitalsHistory.length})</span>
                      </div>
                      {timeline.vitalsHistory.length === 0 ? (
                        <p className="text-slate-500">No vitals recorded for this visit.</p>
                      ) : (
                        <div className="space-y-2">
                          {timeline.vitalsHistory.map((v) => (
                            <div
                              key={v.id}
                              className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono-num"
                            >
                              <p className="font-bold text-slate-900">
                                BP {v.bpSystolic ?? '—'}/{v.bpDiastolic ?? '—'} · HR{' '}
                                {v.heartRateBpm ?? '—'} · SpO2 {v.spo2Pct ?? '—'}%
                              </p>
                              <p className="text-slate-500">
                                Temp {v.temperatureCelsius ?? '—'}°C · Glucose{' '}
                                {v.bloodGlucoseMgdl ?? '—'}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Status History & Dispatch Attempts */}
                  <div className="space-y-3 text-xs">
                    <h4 className="font-bold uppercase tracking-wider text-slate-500">
                      Status Transitions ({timeline.statusHistory.length}) · Dispatch Pings (
                      {timeline.dispatchAttempts.length})
                    </h4>
                    <div className="divide-y divide-slate-200">
                      {timeline.statusHistory.map((h) => (
                        <div key={h.id} className="py-2 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-bold text-slate-800">
                              {h.fromStatus || 'init'} → {h.toStatus}{' '}
                              <span className="font-normal text-slate-500">({h.changedByRole})</span>
                            </p>
                            {h.reasonNotes && <p className="text-slate-500">{h.reasonNotes}</p>}
                          </div>
                          <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                            {h.createdAt ? new Date(h.createdAt).toLocaleString() : ''}
                          </span>
                        </div>
                      ))}
                      {timeline.dispatchAttempts.map((a) => (
                        <div key={a.id} className="py-2 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-700">
                              Dispatch Wave {a.passNumber}.{a.attemptNumber}: {a.providerName} ·{' '}
                              <span className="font-bold uppercase">{a.outcome}</span>
                            </p>
                          </div>
                          <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                            {a.requestedAt ? new Date(a.requestedAt).toLocaleString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
