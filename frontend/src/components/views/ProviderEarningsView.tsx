import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import {
  ProviderEarningsLedgerItem,
  ProviderEarningsSummary,
} from '../../types/carex';
import { ProviderVisitAuditDrawer } from '../modals/ProviderVisitAuditDrawer';

type RangeKey = '7d' | '30d' | '90d';
type LedgerFilterKey = 'all' | 'visits' | 'payouts';

function formatInr(amount: number, showDecimals = true): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const ProviderEarningsView: React.FC = () => {
  const {
    providers,
    activeProviderId,
    isLoggedIn,
    isAuthResolved,
    authenticatedRole,
    isLoadingDb,
    dbError,
    refreshData,
    openProviderSubRoute,
    openAuthModal,
    showToast,
  } = useCareX();

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;

  const [range, setRange] = useState<RangeKey>('7d');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilterKey>('all');
  const [summary, setSummary] = useState<ProviderEarningsSummary | null>(null);
  const [ledgerItems, setLedgerItems] = useState<ProviderEarningsLedgerItem[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState<number>(0);
  const [ledgerHasMore, setLedgerHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [selectedBarDate, setSelectedBarDate] = useState<string | null>(null);
  const [auditBookingId, setAuditBookingId] = useState<string | null>(null);

  // Withdraw Bottom Sheet state
  const [isWithdrawOpen, setIsWithdrawOpen] = useState<boolean>(false);
  const [withdrawAmount, setWithdrawAmount] = useState<string>('');
  const [withdrawMethod, setWithdrawMethod] = useState<'BANK_TRANSFER' | 'UPI'>('BANK_TRANSFER');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [isSubmittingPayout, setIsSubmittingPayout] = useState<boolean>(false);

  const loadEarningsData = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    setIsLoading(true);
    try {
      const [sumRes, ledRes] = await Promise.all([
        api.getProviderEarningsSummary(range, currentProvider.id),
        api.getProviderEarningsLedger({
          limit: 20,
          offset: 0,
          filter: ledgerFilter,
          providerId: currentProvider.id,
        }),
      ]);
      setSummary(sumRes);
      setLedgerItems(Array.isArray(ledRes.items) ? ledRes.items : []);
      setLedgerTotal(Number(ledRes.pagination?.total || 0));
      setLedgerHasMore(Boolean(ledRes.pagination?.hasMore));
      if (sumRes?.payoutDestination) {
        if (sumRes.payoutDestination.hasBank) {
          setWithdrawMethod('BANK_TRANSFER');
        } else if (sumRes.payoutDestination.hasUpi) {
          setWithdrawMethod('UPI');
        }
      }
    } catch (err: any) {
      showToast('Earnings Load Failed', err?.message || 'Unable to load wallet & ledger.', 'warning');
    } finally {
      setIsLoading(false);
    }
  }, [isAuthResolved, currentProvider?.id, range, ledgerFilter, showToast]);

  useEffect(() => {
    loadEarningsData();
  }, [loadEarningsData]);

  const handleLoadMoreLedger = async () => {
    if (!currentProvider?.id || isLoadingMore || !ledgerHasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await api.getProviderEarningsLedger({
        limit: 20,
        offset: ledgerItems.length,
        filter: ledgerFilter,
        providerId: currentProvider.id,
      });
      setLedgerItems((prev) => [...prev, ...(res.items || [])]);
      setLedgerTotal(Number(res.pagination?.total || 0));
      setLedgerHasMore(Boolean(res.pagination?.hasMore));
    } catch (err: any) {
      showToast('Load More Failed', err?.message || 'Could not fetch older ledger rows.', 'warning');
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Bucket 30d/90d series cleanly into readable bars on mobile while keeping 7d daily
  const chartBars = useMemo(() => {
    const raw = summary?.dailySeries || [];
    if (range === '7d' || raw.length <= 10) {
      return raw.map((d) => ({
        key: d.date,
        label: d.label,
        dateLabel: d.date,
        netEarned: Number(d.netEarned || 0),
        visitCount: Number(d.visitCount || 0),
      }));
    }
    const bucketSize = range === '30d' ? 3 : 9;
    const buckets: Array<{
      key: string;
      label: string;
      dateLabel: string;
      netEarned: number;
      visitCount: number;
    }> = [];
    for (let i = 0; i < raw.length; i += bucketSize) {
      const chunk = raw.slice(i, i + bucketSize);
      if (!chunk.length) continue;
      buckets.push({
        key: chunk[0].date,
        label: chunk[0].label,
        dateLabel:
          chunk.length > 1
            ? `${chunk[0].label} - ${chunk[chunk.length - 1].label}`
            : chunk[0].label,
        netEarned: chunk.reduce((sum, item) => sum + Number(item.netEarned || 0), 0),
        visitCount: chunk.reduce((sum, item) => sum + Number(item.visitCount || 0), 0),
      });
    }
    return buckets;
  }, [summary?.dailySeries, range]);

  const maxBarNet = useMemo(
    () => Math.max(1, ...chartBars.map((b) => b.netEarned)),
    [chartBars]
  );

  const selectedBar = useMemo(
    () => chartBars.find((b) => b.key === selectedBarDate) || null,
    [chartBars, selectedBarDate]
  );

  if (dbError) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] py-14 px-4 flex items-center justify-center text-center">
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
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="h-44 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
            <div className="h-52 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#f6f8f7] py-16 px-4 flex items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 max-w-md shadow-2xs space-y-4">
          <Stethoscope className="w-8 h-8 text-emerald-700 mx-auto" />
          <h2 className="text-base font-extrabold text-slate-900">Provider Sign In Required</h2>
          <p className="text-xs text-slate-500">
            Sign in as a Care Provider to view your wallet balance, commission ledger, and bank payouts.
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

  const availableBalance = Number(summary?.availableBalance || 0);
  const pendingSettlement = Number(summary?.pendingSettlement || 0);
  const totalWithdrawn = Number(summary?.totalWithdrawn || 0);
  const minPayoutAmount = Number(summary?.minPayoutAmount || 100);
  const commissionRatePct = Number(summary?.commissionRatePct ?? 15);
  const dest = summary?.payoutDestination;

  const openWithdrawSheet = () => {
    setWithdrawError(null);
    setWithdrawAmount(availableBalance > 0 ? String(availableBalance.toFixed(2)) : '');
    if (dest?.hasBank) {
      setWithdrawMethod('BANK_TRANSFER');
    } else if (dest?.hasUpi) {
      setWithdrawMethod('UPI');
    }
    setIsWithdrawOpen(true);
  };

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);
    const parsed = Number.parseFloat(withdrawAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setWithdrawError('Enter a valid positive withdrawal amount.');
      return;
    }
    if (parsed < minPayoutAmount) {
      setWithdrawError(`Minimum withdrawal amount is ₹${minPayoutAmount.toFixed(0)}.`);
      return;
    }
    if (parsed > availableBalance) {
      setWithdrawError(`Amount exceeds available wallet balance (${formatInr(availableBalance)}).`);
      return;
    }
    if (!dest?.configured) {
      setWithdrawError('Configure your Bank Account or UPI ID first.');
      return;
    }

    setIsSubmittingPayout(true);
    try {
      const res = await api.requestProviderPayout(
        { amount: parsed, payoutMethod: withdrawMethod },
        currentProvider.id
      );
      showToast(
        'Payout Requested',
        `${formatInr(parsed)} withdrawal queued (${res.payout.destinationMasked}).`,
        'success'
      );
      setIsWithdrawOpen(false);
      await loadEarningsData();
    } catch (err: any) {
      setWithdrawError(err?.message || 'Unable to submit withdrawal request.');
    } finally {
      setIsSubmittingPayout(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-5 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900">
                Earnings &amp; Payout Wallet
              </h1>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                {currentProvider.name} · Commission {commissionRatePct}% · Live Ledger
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadEarningsData}
            disabled={isLoading}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Wallet Hero Card */}
        <div className="bg-gradient-to-br from-[#073b34] to-[#0b5244] text-white rounded-2xl p-4 sm:p-6 shadow-md space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200 block">
                Available Balance
              </span>
              <p className="text-3xl sm:text-4xl font-black font-mono-num tabular-nums flex items-center tracking-tight">
                <IndianRupee className="w-7 h-7 shrink-0 mr-0.5" />
                <span>
                  {availableBalance.toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </p>
              <p className="text-[11px] text-emerald-100/90">
                Min withdrawal {formatInr(minPayoutAmount, false)}
                {Number(summary?.pendingWithdrawal || 0) > 0
                  ? ` · ${formatInr(Number(summary?.pendingWithdrawal || 0))} payout in queue`
                  : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={openWithdrawSheet}
              className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-white hover:bg-emerald-50 text-[#073b34] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer shrink-0 transition-all active:scale-[0.98]"
            >
              <Banknote className="w-4 h-4" />
              <span>Withdraw to Bank / UPI</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/15">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-200 block">
                Pending Settlement
              </span>
              <p className="text-base sm:text-lg font-extrabold font-mono-num tabular-nums mt-0.5">
                {formatInr(pendingSettlement)}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-200 block">
                Total Withdrawn
              </span>
              <p className="text-base sm:text-lg font-extrabold font-mono-num tabular-nums mt-0.5">
                {formatInr(totalWithdrawn)}
              </p>
            </div>
          </div>
        </div>

        {/* Earnings Bar Chart (7D / 30D / 90D) */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#084d3e]" />
              <div>
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900">
                  Net Earnings Trend
                </h2>
                <p className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                  Period Net: <strong className="text-[#084d3e]">{formatInr(summary?.periodNet || 0)}</strong>
                  {' · '}Gross {formatInr(summary?.periodGross || 0)}
                  {' · '}Fee {formatInr(summary?.periodCommission || 0)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
              {(['7d', '30d', '90d'] as RangeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSelectedBarDate(null);
                    setRange(key);
                  }}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer transition-all ${
                    range === key ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>

          {selectedBar && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between gap-2">
              <span className="font-semibold text-emerald-950">{selectedBar.dateLabel}</span>
              <span className="font-mono-num tabular-nums font-extrabold text-[#084d3e]">
                {formatInr(selectedBar.netEarned)} · {selectedBar.visitCount} visit
                {selectedBar.visitCount === 1 ? '' : 's'}
              </span>
            </div>
          )}

          {chartBars.length > 0 && Number(summary?.periodNet || 0) > 0 ? (
            <div className="overflow-x-auto pb-1">
              <div className="flex items-end gap-2 h-40 pt-4 min-w-[280px]">
                {chartBars.map((bar) => {
                  const pct = bar.netEarned > 0 ? Math.max(8, Math.round((bar.netEarned / maxBarNet) * 100)) : 3;
                  const isSelected = selectedBarDate === bar.key;
                  return (
                    <button
                      key={bar.key}
                      type="button"
                      onClick={() => setSelectedBarDate(isSelected ? null : bar.key)}
                      className="flex-1 min-w-[24px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                      title={`${bar.dateLabel}: ${formatInr(bar.netEarned)}`}
                    >
                      <span className="text-[9.5px] font-mono-num tabular-nums text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity truncate max-w-full">
                        {bar.netEarned > 0 ? `₹${Math.round(bar.netEarned)}` : ''}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full max-w-[28px] rounded-t-lg transition-all ${
                            bar.netEarned <= 0
                              ? 'bg-slate-200'
                              : isSelected
                              ? 'bg-emerald-500 ring-2 ring-[#084d3e]'
                              : 'bg-[#084d3e] group-hover:bg-emerald-700'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] font-mono-num text-slate-500 truncate max-w-full">
                        {bar.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-1">
              <BarChart3 className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-700">No Settled Earnings in Last {range.toUpperCase()}</p>
              <p className="text-[11px]">
                Complete doorstep visits via Check-Out OTP to populate your earnings chart.
              </p>
            </div>
          )}
        </section>

        {/* Linked Payout Destination Card */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-extrabold text-slate-900">Bank &amp; UPI Settlement Profile</h2>
                <span
                  className={`text-[11px] font-extrabold uppercase ${
                    dest?.verificationStatus === 'VERIFIED'
                      ? 'text-emerald-700'
                      : dest?.verificationStatus === 'REJECTED'
                      ? 'text-rose-700'
                      : dest?.configured
                      ? 'text-sky-700'
                      : 'text-amber-700'
                  }`}
                >
                  {dest?.verificationStatus === 'VERIFIED'
                    ? '· Verified'
                    : dest?.verificationStatus === 'REJECTED'
                    ? '· Needs Update'
                    : dest?.configured
                    ? '· Pending Verification'
                    : '· Not Added'}
                </span>
              </div>
              {dest?.configured ? (
                <p className="text-xs text-slate-600 font-medium break-words">
                  {dest.accountHolderName}
                  {dest.hasBank
                    ? ` · ${dest.bankName ? `${dest.bankName} ` : ''}A/C ${dest.accountNumberMasked} · ${dest.ifscCode}`
                    : ''}
                  {dest.hasUpi ? ` · UPI ${dest.upiId}` : ''}
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  Link your bank account or UPI ID to withdraw available earnings directly.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => openProviderSubRoute('bank-details')}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>{dest?.configured ? 'Manage Bank & UPI' : 'Add Bank / UPI'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* Itemized Transaction Ledger */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900">
                Itemized Transaction Ledger
              </h2>
              <p className="text-[11px] text-slate-500 font-mono-num">
                Showing {ledgerItems.length} of {ledgerTotal} entries
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
              {([
                { id: 'all', label: 'All' },
                { id: 'visits', label: 'Visits' },
                { id: 'payouts', label: 'Payouts' },
              ] as Array<{ id: LedgerFilterKey; label: string }>).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLedgerFilter(tab.id)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    ledgerFilter === tab.id
                      ? 'bg-[#084d3e] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {ledgerItems.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {ledgerItems.map((item) => {
                const isPayout = item.itemType === 'PAYOUT';
                return (
                  <div
                    key={item.rowKey}
                    onClick={() => {
                      if (!isPayout && item.bookingId) {
                        setAuditBookingId(item.bookingId);
                      }
                    }}
                    className={`py-3.5 flex items-start justify-between gap-3 ${
                      !isPayout && item.bookingId ? 'cursor-pointer hover:bg-slate-50/70 -mx-2 px-2 rounded-xl transition-colors' : ''
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          isPayout
                            ? 'bg-slate-50 border-slate-200 text-slate-700'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        {isPayout ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownLeft className="w-4 h-4" />
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 break-words">
                          {item.title}
                        </p>
                        {isPayout ? (
                          <p className="text-[11px] text-slate-500 break-words">
                            {item.destinationMasked || item.payoutMethod}
                            {' · '}
                            <span className="font-mono-num">{formatShortDate(item.eventAt)}</span>
                            {item.utrReference ? (
                              <>
                                {' · '}
                                <span className="font-mono-num text-emerald-800 font-semibold">
                                  UTR: {item.utrReference}
                                </span>
                              </>
                            ) : null}
                          </p>
                        ) : (
                          <>
                            <p className="text-[11px] text-slate-500 font-mono-num break-words">
                              #{item.bookingId}
                              {item.localityAreaName ? ` · ${item.localityAreaName}` : ''}
                              {` · ${formatShortDate(item.eventAt)}`}
                            </p>
                            <p className="text-[11px] text-slate-600 font-mono-num tabular-nums">
                              Base {formatInr(item.baseAmount, false)}
                              {item.addonAmount > 0 ? ` + Add-on ${formatInr(item.addonAmount, false)}` : ''}
                              {` − Fee ${formatInr(item.commissionAmount, true)} (${item.commissionRatePct.toFixed(0)}%)`}
                            </p>
                          </>
                        )}
                        {isPayout && item.failureReason && (
                          <p className="text-[11px] text-rose-700 font-medium">{item.failureReason}</p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5">
                      <p
                        className={`text-xs sm:text-sm font-extrabold font-mono-num tabular-nums ${
                          isPayout ? 'text-slate-900' : 'text-emerald-800'
                        }`}
                      >
                        {isPayout ? `-${formatInr(Math.abs(item.netAmount))}` : `+${formatInr(item.netAmount)}`}
                      </p>
                      <span
                        className={`text-[10.5px] font-bold uppercase inline-flex items-center gap-1 ${
                          item.status === 'FAILED' || item.status === 'REJECTED'
                            ? 'text-rose-700'
                            : item.status === 'PAID' || item.status === 'AVAILABLE'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {item.status === 'AVAILABLE' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> Settled
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3 h-3" /> {item.status}
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}

              {ledgerHasMore && (
                <div className="pt-3 flex justify-center">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={handleLoadMoreLedger}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-100 hover:bg-emerald-50 text-xs font-bold text-[#084d3e] border border-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingMore ? 'Loading older entries...' : 'Load Older Entries'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 space-y-1">
              <Wallet className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-700">No Ledger Transactions Yet</p>
              <p className="text-[11px]">
                Settled doorstep visits and bank/UPI payout requests will appear here automatically.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Withdraw Bottom Sheet / Modal */}
      {isWithdrawOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsWithdrawOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Withdraw Funds"
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#084d3e] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold font-heading">Withdraw to Bank / UPI</h3>
                <p className="text-[11px] text-emerald-100 font-mono-num tabular-nums">
                  Available: {formatInr(availableBalance)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWithdrawOpen(false)}
                className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitWithdraw} className="p-5 space-y-4">
              {!dest?.configured ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
                  <p className="text-xs font-bold text-amber-950">
                    No Bank Account or UPI ID Linked
                  </p>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Add your verified payout destination under My Profile → Bank &amp; Tax Details before requesting a withdrawal.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsWithdrawOpen(false);
                      openProviderSubRoute('bank-details');
                    }}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Configure Bank &amp; UPI Details
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Payout Destination
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!dest.hasBank}
                        onClick={() => setWithdrawMethod('BANK_TRANSFER')}
                        className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 ${
                          withdrawMethod === 'BANK_TRANSFER'
                            ? 'bg-emerald-50 border-[#084d3e] text-[#084d3e]'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <p className="text-xs font-extrabold">Bank Transfer</p>
                        <p className="text-[10.5px] font-mono-num truncate">
                          {dest.hasBank ? dest.accountNumberMasked : 'Not added'}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={!dest.hasUpi}
                        onClick={() => setWithdrawMethod('UPI')}
                        className={`min-h-[48px] p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 ${
                          withdrawMethod === 'UPI'
                            ? 'bg-emerald-50 border-[#084d3e] text-[#084d3e]'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <p className="text-xs font-extrabold">UPI Instant</p>
                        <p className="text-[10.5px] font-mono-num truncate">
                          {dest.hasUpi ? dest.upiId : 'Not added'}
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label className="font-bold uppercase tracking-wider text-slate-500">
                        Amount (INR)
                      </label>
                      <button
                        type="button"
                        onClick={() => setWithdrawAmount(String(availableBalance.toFixed(2)))}
                        className="font-bold text-[#084d3e] hover:underline cursor-pointer"
                      >
                        Max: {formatInr(availableBalance)}
                      </button>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min={minPayoutAmount}
                      value={withdrawAmount}
                      onChange={(e) => {
                        setWithdrawAmount(e.target.value);
                        setWithdrawError(null);
                      }}
                      placeholder={`Min ₹${minPayoutAmount.toFixed(0)}`}
                      className="w-full min-h-[48px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-extrabold font-mono-num tabular-nums text-slate-900 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-[#084d3e]"
                    />
                    <p className="text-[11px] text-slate-500">
                      Minimum withdrawal {formatInr(minPayoutAmount, false)}. Debited immediately and processed by Finance Ops.
                    </p>
                  </div>

                  {withdrawError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                      {withdrawError}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsWithdrawOpen(false)}
                      className="min-h-[46px] py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingPayout || availableBalance < minPayoutAmount}
                      className="min-h-[46px] py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSubmittingPayout ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Submitting...</span>
                        </>
                      ) : (
                        <>
                          <Banknote className="w-4 h-4" />
                          <span>Confirm Payout</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Read-Only Audit Drawer when clicking any Visit Settlement ledger row */}
      {auditBookingId && (
        <ProviderVisitAuditDrawer
          bookingId={auditBookingId}
          onClose={() => setAuditBookingId(null)}
        />
      )}
    </div>
  );
};
