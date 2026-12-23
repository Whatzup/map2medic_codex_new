import {VisitPrescriptions} from '../VisitPrescriptions';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Loader2,
  Lock,
  MapPin,
  PhoneCall,
  ShieldAlert,
  Star,
  Stethoscope,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { ProviderVisitAudit } from '../../types/carex';

interface ProviderVisitAuditDrawerProps {
  bookingId: string;
  onClose: () => void;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCurrency(val: number): string {
  return `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const ProviderVisitAuditDrawer: React.FC<ProviderVisitAuditDrawerProps> = ({
  bookingId,
  onClose,
}) => {
  const [rxOpen,setRxOpen]=useState(false);
  const [audit, setAudit] = useState<ProviderVisitAudit | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setErrorMsg(null);
    api
      .getProviderVisitAudit(bookingId)
      .then((res) => {
        if (!active) return;
        setAudit(res.audit);
      })
      .catch((err: any) => {
        if (!active) return;
        setErrorMsg(err?.message || 'Unable to load clinical visit audit record.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId]);

  const statusLower = String(audit?.status || '').toLowerCase();
  const isCancelled = statusLower === 'cancelled';

  const milestoneSteps = audit
    ? [
        { label: 'Booking Accepted', ts: audit.timeline.acceptedAt },
        { label: 'En Route', ts: audit.timeline.enRouteAt },
        { label: 'Arrived at Doorstep', ts: audit.timeline.arrivedAt },
        { label: 'Check-In OTP Verified', ts: audit.timeline.checkinOtpVerifiedAt },
        { label: 'Check-Out OTP Verified', ts: audit.timeline.checkoutOtpVerifiedAt },
        { label: isCancelled ? 'Cancelled' : 'Visit Completed', ts: isCancelled ? audit.timeline.cancelledAt : audit.timeline.completedAt },
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Visit Audit #${bookingId}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[#f6f8f7] h-full flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Top Header */}
        <header className="bg-[#084d3e] text-white px-4 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Back to visits"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-200 font-semibold">
                <Lock className="w-3 h-3 shrink-0" />
                <span>Read-Only Post-Visit Audit</span>
              </div>
              <h2 className="text-sm sm:text-base font-extrabold font-heading truncate">
                Visit #{bookingId}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <VisitPrescriptions key={bookingId} bookingId={bookingId} open={rxOpen} onOpenChange={setRxOpen}/>
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 text-[#084d3e] animate-spin" />
              <p className="text-xs font-semibold">Loading encrypted visit ledger &amp; clinical logs...</p>
            </div>
          ) : errorMsg ? (
            <div className="bg-white rounded-2xl border border-rose-200 p-5 text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-rose-600 mx-auto" />
              <p className="text-xs font-bold text-slate-900">Unable to Open Visit Audit</p>
              <p className="text-xs text-slate-500">{errorMsg}</p>
            </div>
          ) : audit ? (
            <>
              {/* Visit Metadata Header Card */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 break-words">
                      {audit.serviceName}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {audit.patientDisplayName}
                      {audit.familyRelation ? ` (${audit.familyRelation})` : ''}
                      {' · '}
                      <span className="font-mono-num">{audit.assignmentMode}</span>
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-extrabold uppercase shrink-0 ${
                      isCancelled ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {audit.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="font-mono-num truncate">
                      {audit.date || '—'} · {audit.timeSlot}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 justify-end">
                    <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="truncate">{audit.localityAreaName}</span>
                  </div>
                </div>

                {isCancelled && audit.cancelReason && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
                    <strong>Cancellation Reason:</strong> {audit.cancelReason}
                  </div>
                )}
              </section>


              {/* Financial Settlement Breakdown */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <IndianRupee className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Settlement Breakdown</span>
                  </h4>
                  <span className="text-[11px] font-bold text-emerald-800 uppercase">
                    {audit.financial.settlementStatus}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Base Visit Fee</span>
                    <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                      {formatCurrency(audit.financial.baseAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Approved Mid-Visit Add-ons</span>
                    <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                      +{formatCurrency(audit.financial.approvedAddonAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      Platform Commission ({audit.financial.commissionRatePct.toFixed(1)}%)
                    </span>
                    <span className="font-mono-num tabular-nums font-semibold text-rose-700">
                      -{formatCurrency(audit.financial.commissionAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm font-extrabold text-[#084d3e]">
                    <span>Net Payout Earned</span>
                    <span className="font-mono-num tabular-nums">
                      {formatCurrency(audit.financial.netPayout)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Visit Timeline & Duration */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Visit Timeline</span>
                  </h4>
                  {typeof audit.timeline.durationMinutes === 'number' && (
                    <span className="text-xs font-bold font-mono-num text-emerald-800">
                      Duration: {audit.timeline.durationMinutes} mins
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  {milestoneSteps.map((step) => {
                    const completed = Boolean(step.ts);
                    return (
                      <div key={step.label} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              completed ? 'bg-emerald-600' : 'bg-slate-200'
                            }`}
                          />
                          <span className={completed ? 'font-semibold text-slate-800' : 'text-slate-400'}>
                            {step.label}
                          </span>
                        </div>
                        <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                          {formatTimeOnly(step.ts)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Ordered Services & Mid-Visit Add-ons */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                  <Stethoscope className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Services &amp; Add-Ons Rendered</span>
                </h4>

                <div className="space-y-2">
                  {audit.orderedServices.map((svc, idx) => (
                    <div key={`${svc.name}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        {svc.name} × {svc.quantity}
                        {svc.procedureStatus && <small className="block capitalize">{svc.procedureStatus.replace(/_/g," ")}</small>}
                      </span>
                      <span className="font-mono-num font-bold text-slate-900 shrink-0">
                        {formatCurrency(svc.price)}
                      </span>
                    </div>
                  ))}
                </div>

                {audit.addons.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Mid-Visit Add-On Requests
                    </p>
                    {audit.addons.map((addon) => (
                      <div key={addon.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900">
                            {addon.serviceName} × {addon.quantity}
                          </span>
                          <span className="font-mono-num font-bold text-slate-900">
                            {formatCurrency(addon.totalPrice)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-500 truncate">
                            {addon.clinicalReason || 'Clinical recommendation'}
                          </span>
                          <span
                            className={`font-bold uppercase shrink-0 ${
                              addon.status === 'APPROVED'
                                ? 'text-emerald-700'
                                : addon.status === 'REJECTED' || addon.status === 'EXPIRED'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {addon.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Clinical Vitals & Observation Notes */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                  <Activity className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Recorded Vitals &amp; Clinical Notes</span>
                </h4>

                {audit.vitalsLog.length > 0 ? (
                  <div className="space-y-2">
                    {audit.vitalsLog.map((v) => (
                      <div key={v.id} className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200/70 space-y-1 text-xs">
                        <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono-num text-slate-800">
                          {v.bloodPressureSys != null && v.bloodPressureDia != null && (
                            <span>BP: <strong>{v.bloodPressureSys}/{v.bloodPressureDia}</strong></span>
                          )}
                          {v.heartRate != null && <span>HR: <strong>{v.heartRate} bpm</strong></span>}
                          {v.spO2 != null && <span>SpO2: <strong>{v.spO2}%</strong></span>}
                          {v.temperatureC != null && <span>Temp: <strong>{v.temperatureC}°C</strong></span>}
                          {v.glucoseMgDl != null && <span>Glucose: <strong>{v.glucoseMgDl} mg/dL</strong></span>}
                        </div>
                        {v.notes && <p className="text-[11px] text-slate-600">{v.notes}</p>}
                        <p className="text-[10px] font-mono-num text-slate-400">
                          Logged {formatDateTime(v.recordedAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No vitals entries logged during this visit.</p>
                )}

                {audit.observationNotes && (
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-700">
                    <p className="text-[10px] font-bold uppercase text-slate-400 mb-1 flex items-center gap-1">
                      <FileText className="w-3 h-3" /> Observation Summary
                    </p>
                    <p className="whitespace-pre-wrap">{audit.observationNotes}</p>
                  </div>
                )}
              </section>

              {/* Safety Escalations Summary */}
              {(audit.escalations.doctorConsultCount > 0 || audit.escalations.sosCount > 0) && (
                <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2.5 shadow-2xs">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    <span>Clinical &amp; Safety Escalations</span>
                  </h4>
                  <p className="text-xs text-slate-600 font-mono-num">
                    Doctor Consults: <strong>{audit.escalations.doctorConsultCount}</strong> · SOS Alerts:{' '}
                    <strong>{audit.escalations.sosCount}</strong>
                  </p>
                  {audit.escalations.items.map((esc) => (
                    <div key={esc.id} className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                          <PhoneCall className="w-3 h-3 text-amber-700" />
                          {esc.escalationType.replace(/_/g, ' ')} ({esc.severity})
                        </span>
                        <span className="text-[11px] font-bold uppercase text-amber-800">{esc.status}</span>
                      </div>
                      {esc.providerNote && <p className="text-slate-600">{esc.providerNote}</p>}
                    </div>
                  ))}
                </section>
              )}

              {/* Patient Review */}
              <section className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2 shadow-2xs">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                  <Star className="w-3.5 h-3.5 text-amber-500" />
                  <span>Patient Feedback &amp; Rating</span>
                </h4>
                {audit.review ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 font-mono-num">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                      <span>{audit.review.rating.toFixed(1)} / 5.0</span>
                    </div>
                    {audit.review.reviewText && (
                      <p className="text-xs text-slate-700 leading-relaxed">
                        &ldquo;{audit.review.reviewText}&rdquo;
                      </p>
                    )}
                    <p className="text-[10px] font-mono-num text-slate-400">
                      Submitted {formatDateTime(audit.review.createdAt)}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No patient review submitted for this visit.</p>
                )}
              </section>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pb-4">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                <span>Immutable clinical &amp; financial audit record</span>
              </div>
            </>
          ) : null}
        </div>
        <footer className="shrink-0 border-t bg-white p-3" style={{paddingBottom:'max(12px,env(safe-area-inset-bottom))'}}><button className="min-h-12 w-full rounded-xl bg-teal-900 text-white font-bold" onClick={()=>setRxOpen(true)}>View Prescription</button></footer>
      </div>
    </div>
  );
};
