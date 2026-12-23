import React, { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, PlusCircle, Receipt, ShieldCheck, X } from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import type { Booking, BookingAddonRequest } from '../../types/carex';

interface PatientAddonsPanelProps {
  booking: Booking;
}

export const PatientAddonsPanel: React.FC<PatientAddonsPanelProps> = ({ booking }) => {
  const { subscribeRealtimeEvent, refreshSingleBooking, showToast } = useCareX();
  const [addons, setAddons] = useState<BookingAddonRequest[]>([]);
  const [baseTotal, setBaseTotal] = useState<number>(
    Number(booking.baseTotalAmount ?? booking.totalAmount ?? 0)
  );
  const [addonTotal, setAddonTotal] = useState<number>(Number(booking.addonTotalAmount ?? 0));
  const [finalTotal, setFinalTotal] = useState<number>(
    Number(booking.finalTotalAmount ?? booking.totalAmount ?? 0)
  );
  const [busyAddonId, setBusyAddonId] = useState<number | null>(null);

  const loadAddons = useCallback(async () => {
    if (!booking?.id) return;
    try {
      const res = await api.getPatientBookingAddons(booking.id);
      if (res) {
        setAddons(Array.isArray(res.addons) ? res.addons : []);
        setBaseTotal(Number(res.baseTotalAmount ?? booking.totalAmount ?? 0));
        setAddonTotal(Number(res.addonTotalAmount ?? 0));
        setFinalTotal(Number(res.finalTotalAmount ?? booking.totalAmount ?? 0));
      }
    } catch {
      // Non-fatal fallback to booking totals
    }
  }, [booking?.id, booking.totalAmount]);

  useEffect(() => {
    loadAddons();
  }, [loadAddons]);

  useEffect(() => {
    if (!booking?.id) return;
    return subscribeRealtimeEvent((event) => {
      if (
        event.bookingId === booking.id &&
        ['addon_requested', 'addon_responded', 'booking_status_updated'].includes(event.type)
      ) {
        loadAddons();
      }
    });
  }, [booking?.id, subscribeRealtimeEvent, loadAddons]);

  const handleDecision = async (addon: BookingAddonRequest, decision: 'APPROVED' | 'REJECTED') => {
    if (!booking?.id || busyAddonId !== null) return;
    setBusyAddonId(addon.id);
    try {
      const res = await api.respondToPatientBookingAddon(booking.id, addon.id, decision);
      setBaseTotal(Number(res.baseTotalAmount ?? baseTotal));
      setAddonTotal(Number(res.addonTotalAmount ?? addonTotal));
      setFinalTotal(Number(res.finalTotalAmount ?? finalTotal));
      await loadAddons();
      await refreshSingleBooking(booking.id);
      showToast(
        decision === 'APPROVED' ? 'Add-On Approved' : 'Add-On Declined',
        decision === 'APPROVED'
          ? `${addon.serviceName} (+₹${addon.totalPrice}) added to your visit bill.`
          : `${addon.serviceName} request declined.`,
        decision === 'APPROVED' ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast('Action Failed', err?.message || 'Could not record your response.', 'error');
    } finally {
      setBusyAddonId(null);
    }
  };

  if (addons.length === 0 && addonTotal <= 0) {
    return null;
  }

  const pendingAddons = addons.filter(
    (a) => String(a.status || '').toUpperCase() === 'PENDING_PATIENT'
  );
  const resolvedAddons = addons.filter(
    (a) => String(a.status || '').toUpperCase() !== 'PENDING_PATIENT'
  );

  return (
    <div data-testid="patient-addons-panel" className="space-y-3">
      {/* Urgent Pending Approval Cards */}
      {pendingAddons.map((addon) => {
        const isBusy = busyAddonId === addon.id;
        return (
          <div
            key={addon.id}
            data-testid={`pending-addon-card-${addon.id}`}
            className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-4 shadow-sm space-y-3 text-left"
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 block">
                    Clinician Recommended Add-On
                  </span>
                  <h4 className="text-sm font-extrabold text-slate-900 whitespace-normal break-words">
                    {addon.serviceName}
                    {addon.quantity > 1 ? ` × ${addon.quantity}` : ''}
                  </h4>
                  {addon.clinicalReason && (
                    <p className="text-xs text-slate-700 whitespace-normal break-words leading-snug">
                      {addon.clinicalReason}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="font-mono-num text-sm font-black text-[#084d3e]">
                  +₹{addon.totalPrice}
                </span>
                {addon.quantity > 1 && (
                  <span className="block text-[10px] font-mono-num text-slate-500">
                    ₹{addon.unitPrice} each
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleDecision(addon, 'REJECTED')}
                className="min-h-[44px] px-3 rounded-xl bg-white hover:bg-rose-50 border border-slate-300 text-rose-700 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
                <span>Decline</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleDecision(addon, 'APPROVED')}
                className="min-h-[44px] px-3 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
              >
                <Check className="w-4 h-4" />
                <span>{isBusy ? 'Updating...' : 'Approve & Add to Bill'}</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Live Visit Bill Summary with Approved/Declined Add-Ons */}
      {(resolvedAddons.length > 0 || addonTotal > 0) && (
        <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-2.5 text-left">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-teal-700" />
              <span>Updated Visit Bill</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
              <ShieldCheck className="w-3 h-3" />
              <span>Patient Authorized</span>
            </span>
          </div>

          {resolvedAddons.length > 0 && (
            <div className="space-y-1.5">
              {resolvedAddons.map((addon) => {
                const isApproved = String(addon.status || '').toUpperCase() === 'APPROVED';
                return (
                  <div
                    key={addon.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-slate-900 whitespace-normal break-words block">
                        {addon.serviceName}
                        {addon.quantity > 1 ? ` × ${addon.quantity}` : ''}
                      </span>
                      <span
                        className={`text-[10px] font-bold inline-flex items-center gap-1 ${
                          isApproved ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {isApproved ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approved &amp; Added</span>
                          </>
                        ) : (
                          <span>Declined</span>
                        )}
                      </span>
                    </div>
                    <span
                      className={`font-mono-num font-bold shrink-0 ${
                        isApproved ? 'text-emerald-800' : 'text-slate-400 line-through'
                      }`}
                    >
                      +₹{addon.totalPrice}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
            <div className="flex justify-between text-slate-500">
              <span>Initial Visit Total</span>
              <span className="font-mono-num font-semibold text-slate-800">₹{baseTotal}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Approved Add-On Services</span>
              <span className="font-mono-num font-bold text-emerald-700">+₹{addonTotal}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-100 text-sm font-extrabold text-[#084d3e]">
              <span>Final Visit Total</span>
              <span className="font-mono-num">₹{finalTotal}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
