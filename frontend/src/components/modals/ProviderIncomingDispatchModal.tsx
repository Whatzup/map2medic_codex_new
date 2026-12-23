import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  IndianRupee,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Stethoscope,
  Timer,
  X,
} from 'lucide-react';
import { useCareX } from '../../context/CareXContext';
import { DispatchDeclineReasonCode, RedactedDispatchOffer } from '../../types/carex';

const DECLINE_REASON_OPTIONS: Array<{
  code: Exclude<DispatchDeclineReasonCode, 'TIMER_EXPIRED'>;
  label: string;
}> = [
  { code: 'TOO_FAR', label: 'Too Far' },
  { code: 'MISSING_EQUIPMENT', label: 'Missing Kit' },
  { code: 'UNAVAILABLE', label: 'On Break' },
  { code: 'OTHER', label: 'Other' },
];

export const ProviderIncomingDispatchModal: React.FC = () => {
  const {
    isLoggedIn,
    activeRole,
    authenticatedRole,
    incomingDispatches,
    acceptIncomingDispatch,
    declineIncomingDispatch,
  } = useCareX();

  const isProviderSession =
    isLoggedIn &&
    activeRole === 'provider' &&
    (authenticatedRole === 'provider' || authenticatedRole === 'admin');

  const offer: RedactedDispatchOffer | null =
    isProviderSession && incomingDispatches.length > 0 ? incomingDispatches[0] : null;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isDeclinePickerOpen, setIsDeclinePickerOpen] = useState<boolean>(false);
  const [selectedReason, setSelectedReason] = useState<Exclude<DispatchDeclineReasonCode, 'TIMER_EXPIRED'>>('TOO_FAR');
  const [reasonNote, setReasonNote] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<'accept' | 'decline' | 'timeout' | null>(null);

  const timeoutSentKeysRef = useRef<Set<string>>(new Set());

  const offerKey = offer ? `${offer.requestId || offer.bookingId}:${offer.expiresAt || ''}` : '';

  useEffect(() => {
    setIsDeclinePickerOpen(false);
    setSelectedReason('TOO_FAR');
    setReasonNote('');
    setSubmittingAction(null);
    setNowMs(Date.now());
  }, [offerKey]);

  useEffect(() => {
    if (!offer) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [offer?.requestId, offer?.bookingId]);

  const remainingSeconds = useMemo(() => {
    if (!offer) return 0;
    if (offer.expiresAt) {
      const expMs = Date.parse(offer.expiresAt);
      if (!Number.isNaN(expMs)) {
        return Math.max(0, Math.ceil((expMs - nowMs) / 1000));
      }
    }
    return Math.max(0, Number(offer.remainingSeconds || 0));
  }, [offer, nowMs]);

  useEffect(() => {
    if (!offer) return;
    if (remainingSeconds > 0) return;
    if (submittingAction !== null) return;
    const key = `${offer.requestId || offer.bookingId}`;
    if (timeoutSentKeysRef.current.has(key)) return;
    timeoutSentKeysRef.current.add(key);

    setSubmittingAction('timeout');
    declineIncomingDispatch(offer.bookingId, {
      requestId: offer.requestId,
      reasonCode: 'TIMER_EXPIRED',
      isTimeout: true,
    }).finally(() => {
      setSubmittingAction(null);
    });
  }, [offer, remainingSeconds, submittingAction, declineIncomingDispatch]);

  if (!offer) return null;

  const isQueuedNext = String(offer.dispatchMode || '').toUpperCase() === 'QUEUED_NEXT';
  const totalWindowSec = 20;
  const progressPct = Math.min(100, Math.max(0, (remainingSeconds / totalWindowSec) * 100));
  const summary = offer.servicesSummary;
  const serviceLabels = Array.isArray(summary)
    ? summary.flatMap(item => {
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        if (!name) return [];
        const quantity = Number(item.quantity);
        return [quantity > 1 ? `${name} × ${quantity}` : name];
      })
    : typeof summary === 'string'
    ? summary.split(',').map(label => label.trim()).filter(Boolean)
    : [];
  const subcatList = Array.isArray(offer.subcategories) && offer.subcategories.length
    ? offer.subcategories
    : serviceLabels;
  const serviceText = serviceLabels.join(', ') || offer.serviceName || 'Home Healthcare Visit';

  const handleAccept = async () => {
    if (submittingAction) return;
    setSubmittingAction('accept');
    try {
      await acceptIncomingDispatch(offer.bookingId, offer.requestId);
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleConfirmDecline = async () => {
    if (submittingAction) return;
    setSubmittingAction('decline');
    try {
      await declineIncomingDispatch(offer.bookingId, {
        requestId: offer.requestId,
        reasonCode: selectedReason,
        reasonNotes: reasonNote.trim() || undefined,
        isTimeout: false,
      });
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-dispatch-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Drag affordance on mobile */}
        <div className="sm:hidden pt-2.5 pb-1 bg-[#084d3e] flex justify-center">
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        {/* Countdown Header */}
        <div className="bg-[#084d3e] text-white px-5 pt-3.5 pb-4 space-y-3 relative">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border ${
                  isQueuedNext
                    ? 'bg-amber-400/20 text-amber-100 border-amber-300/40'
                    : 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                }`}
              >
                {isQueuedNext ? 'Next in Queue' : 'New Dispatch'}
              </span>
              {incomingDispatches.length > 1 && (
                <span className="text-[11px] font-semibold text-emerald-100/90 font-mono-num">
                  1 of {incomingDispatches.length}
                </span>
              )}
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-mono-num text-xs font-black border ${
                remainingSeconds <= 5
                  ? 'bg-rose-500/25 text-rose-100 border-rose-300/50'
                  : 'bg-black/25 text-amber-200 border-amber-300/35'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>00:{String(remainingSeconds).padStart(2, '0')}</span>
            </span>
          </div>

          <div className="space-y-0.5">
            <h2 id="provider-dispatch-modal-title" className="text-base sm:text-lg font-extrabold font-heading leading-snug">
              {offer.category || 'Clinical Home Visit'}
            </h2>
            {isQueuedNext && (
              <p className="text-xs text-amber-100 font-medium">
                Queued follow-up · Starts right after your active treatment finishes
              </p>
            )}
          </div>

          {/* Live Shrinking Timer Progress Bar */}
          <div className="h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ease-linear ${
                remainingSeconds <= 5 ? 'bg-rose-400' : 'bg-emerald-300'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Payout / Distance / ETA Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
              <span className="text-[10px] font-bold uppercase text-emerald-800/80 block">Net Payout</span>
              <p className="text-base sm:text-lg font-black text-emerald-950 font-mono-num flex items-center mt-0.5">
                <IndianRupee className="w-3.5 h-3.5 shrink-0" />
                <span>{Number(offer.estimatedNetPayout ?? offer.totalAmount ?? 0).toLocaleString()}</span>
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#f6f8f7] border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Distance</span>
              <p className="text-sm sm:text-base font-extrabold text-slate-900 font-mono-num flex items-center gap-1 mt-0.5">
                <Navigation className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{offer.distanceKm != null ? `${offer.distanceKm} km` : 'Local'}</span>
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#f6f8f7] border border-slate-200">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Travel ETA</span>
              <p className="text-sm sm:text-base font-extrabold text-slate-900 font-mono-num flex items-center gap-1 mt-0.5">
                <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{offer.etaMinutes != null ? `${offer.etaMinutes}m` : '15m'}</span>
              </p>
            </div>
          </div>

          {/* Requested Services */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              <Stethoscope className="w-3.5 h-3.5 text-emerald-700" />
              <span>Requested Procedures</span>
            </div>
            <p className="text-sm font-extrabold text-slate-900 leading-snug whitespace-normal break-words">
              {serviceText}
            </p>
            {subcatList.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {subcatList.slice(0, 4).map((sub, i) => (
                  <span
                    key={`${sub}-${i}`}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"
                  >
                    {sub}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Redacted Locality Card (Strictly Zero Pre-Acceptance PII) */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Locality Area
                </span>
                <p className="text-sm font-extrabold text-slate-900 whitespace-normal break-words">
                  {offer.localityAreaName || 'Local Service Area'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2 pt-2 border-t border-slate-200/80 text-[11px] text-slate-600">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>
                Patient name, phone &amp; exact street address unlock after you accept.
              </span>
            </div>
          </div>

          {/* Structured Smart Decline Reasons */}
          {isDeclinePickerOpen && (
            <div className="p-3.5 rounded-2xl bg-rose-50/60 border border-rose-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-rose-950">Select Reason to Decline</span>
                <button
                  type="button"
                  onClick={() => setIsDeclinePickerOpen(false)}
                  className="text-xs font-bold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {DECLINE_REASON_OPTIONS.map((opt) => {
                  const active = selectedReason === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setSelectedReason(opt.code)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-rose-700 text-white border-rose-700 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                maxLength={160}
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="Optional note (e.g., distance, equipment needed)..."
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
              />

              <button
                type="button"
                disabled={submittingAction !== null}
                onClick={handleConfirmDecline}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submittingAction === 'decline' && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Confirm Decline &amp; Reroute</span>
              </button>
            </div>
          )}
        </div>

        {/* Sticky Natural Thumb-Zone Action Bar */}
        {!isDeclinePickerOpen && (
          <div className="p-4 bg-white border-t border-slate-200 grid grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={() => setIsDeclinePickerOpen(true)}
              className="col-span-1 min-h-[48px] px-3 py-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-rose-50 hover:border-rose-300 text-slate-800 hover:text-rose-800 text-xs font-extrabold cursor-pointer disabled:opacity-60"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={handleAccept}
              className="col-span-2 min-h-[48px] px-4 py-3 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs sm:text-sm font-extrabold shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-60"
            >
              {submittingAction === 'accept' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4 stroke-[3]" />
              )}
              <span>{isQueuedNext ? 'Accept Next-in-Queue' : 'Accept Request'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
