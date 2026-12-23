import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  CheckCircle2,
  XCircle,
  FileText,
  Landmark,
  ShieldCheck,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminPrincipal, AdminProviderDocument, AdminProviderItem } from '../../types/admin';

interface AdminVerificationTabProps {
  token: string;
  admin: AdminPrincipal;
  refreshSignal: number;
  initialProviderId?: string | null;
  onDataMutated: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'error' | 'info') => void;
}

const STATUS_OPTIONS = [
  { key: 'queue', label: 'Needs Review' },
  { key: 'pending_review', label: 'Pending' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'all', label: 'All Clinicians' },
] as const;

const STATUS_TEXT_CLASS: Record<string, string> = {
  approved: 'text-emerald-700',
  verified: 'text-emerald-700',
  pending_review: 'text-amber-700',
  under_review: 'text-indigo-700',
  unverified: 'text-slate-600',
  rejected: 'text-rose-700',
  suspended: 'text-rose-700',
  failed: 'text-rose-700',
  pending: 'text-amber-700',
};

export const AdminVerificationTab: React.FC<AdminVerificationTabProps> = ({
  token,
  admin,
  refreshSignal,
  initialProviderId,
  onDataMutated,
  onNotify,
}) => {
  const canVerify =
    admin.adminRole === 'super_admin' || admin.permissions.includes('providers:verify');

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [providers, setProviders] = useState<AdminProviderItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialProviderId || null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);

  // Provider verify controls
  const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
  const [commissionRatePct, setCommissionRatePct] = useState('15');
  const [rejectModal, setRejectModal] = useState<{
    kind: 'provider' | 'document';
    providerId: string;
    docId?: string;
    targetStatus: 'rejected' | 'suspended';
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Bank/PAN KYC form
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankUpi, setBankUpi] = useState('');
  const [bankPan, setBankPan] = useState('');
  const [pennyStatus, setPennyStatus] = useState<'verified' | 'pending' | 'failed'>('verified');

  const loadQueue = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getVerificationQueue(token, {
        status: statusFilter,
        search: appliedSearch,
        page,
        limit: 20,
      });
      const list = Array.isArray(res.items) ? res.items : [];
      setProviders(list);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
      setSelectedId((prev) => {
        if (initialProviderId && list.some((p) => p.id === initialProviderId)) {
          return initialProviderId;
        }
        if (prev && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id || null;
      });
    } catch (err: any) {
      onNotify('Load Error', err?.message || 'Unable to load provider verification queue.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, statusFilter, appliedSearch, page, initialProviderId, onNotify]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue, refreshSignal]);

  const selectedProvider = providers.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!selectedProvider) return;
    setLicenseExpiresAt(
      selectedProvider.licenseExpiresAt ? selectedProvider.licenseExpiresAt.slice(0, 10) : ''
    );
    setCommissionRatePct(String(selectedProvider.commissionRatePct ?? 15));
    setBankHolder(selectedProvider.bankAccount?.accountHolderName || selectedProvider.name || '');
    setBankAccountNumber('');
    setBankIfsc(selectedProvider.bankAccount?.ifscCode || '');
    setBankUpi(selectedProvider.bankAccount?.upiId || '');
    setBankPan(selectedProvider.bankAccount?.panNumber || '');
    setPennyStatus(
      (selectedProvider.bankAccount?.pennyDropStatus as 'verified' | 'pending' | 'failed') ||
        'verified'
    );
  }, [selectedProvider?.id]);

  const handleVerifyProviderStatus = async (
    nextStatus: 'approved' | 'under_review' | 'rejected' | 'suspended',
    reasonText?: string
  ) => {
    if (!selectedProvider) return;
    setIsMutating(true);
    try {
      await adminApi.verifyProvider(token, selectedProvider.id, {
        verificationStatus: nextStatus,
        rejectionReason: reasonText,
        licenseExpiresAt: licenseExpiresAt || undefined,
        commissionRatePct: Number(commissionRatePct) || 15,
      });
      onNotify(
        'Clinician Updated',
        `${selectedProvider.name} marked as ${nextStatus.replace(/_/g, ' ')}.`,
        'success'
      );
      await loadQueue();
      onDataMutated();
    } catch (err: any) {
      onNotify('Verification Failed', err?.message || 'Unable to update provider status.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleDocumentDecision = async (
    doc: AdminProviderDocument,
    status: 'verified' | 'rejected',
    reasonText?: string
  ) => {
    if (!selectedProvider) return;
    setIsMutating(true);
    try {
      await adminApi.verifyProviderDocument(token, selectedProvider.id, doc.id, {
        status,
        rejectionReason: reasonText,
        documentExpiryDate: doc.documentExpiryDate ? doc.documentExpiryDate.slice(0, 10) : undefined,
        reviewNotes: reasonText || `Reviewed by ${admin.name}`,
      });
      onNotify('Credential Updated', `${doc.docType} marked as ${status}.`, 'success');
      await loadQueue();
      onDataMutated();
    } catch (err: any) {
      onNotify('Update Failed', err?.message || 'Unable to update document status.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleSaveBankKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProvider) return;
    setIsMutating(true);
    try {
      await adminApi.verifyProviderBank(token, selectedProvider.id, {
        accountHolderName: bankHolder.trim(),
        accountNumber: bankAccountNumber.trim() || undefined,
        ifscCode: bankIfsc.trim().toUpperCase(),
        upiId: bankUpi.trim() || undefined,
        panNumber: bankPan.trim().toUpperCase(),
        pennyDropStatus: pennyStatus,
      });
      onNotify('Bank & PAN Saved', 'Encrypted payout account and KYC status recorded.', 'success');
      setBankAccountNumber('');
      await loadQueue();
      onDataMutated();
    } catch (err: any) {
      onNotify('Bank KYC Error', err?.message || 'Check IFSC/PAN formatting and retry.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmRejectModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal || !rejectReason.trim()) return;
    if (rejectModal.kind === 'provider') {
      await handleVerifyProviderStatus(rejectModal.targetStatus, rejectReason.trim());
    } else if (rejectModal.docId && selectedProvider) {
      const targetDoc = selectedProvider.documents.find((d) => d.id === rejectModal.docId);
      if (targetDoc) {
        await handleDocumentDecision(targetDoc, 'rejected', rejectReason.trim());
      }
    }
    setRejectModal(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setStatusFilter(opt.key);
                setPage(1);
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === opt.key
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
              placeholder="Search name, email, phone…"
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

      {/* Split-Pane Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Clinician Queue
            </span>
            <span className="font-mono-num text-xs font-bold text-slate-600">{totalCount} total</span>
          </div>

          {isLoading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading queue…</div>
          ) : providers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No clinicians match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-[680px] overflow-y-auto">
              {providers.map((prov) => {
                const isSelected = prov.id === selectedId;
                const pendingDocs = prov.documents.filter((d) => d.status === 'pending_review').length;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => setSelectedId(prov.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer block ${
                      isSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-slate-900 truncate">
                        {prov.name}
                      </span>
                      <span
                        className={`text-[11px] font-bold uppercase whitespace-nowrap shrink-0 ${
                          STATUS_TEXT_CLASS[prov.verificationStatus] || 'text-slate-600'
                        }`}
                      >
                        {prov.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{prov.title}</p>
                    <p className="text-[11px] font-mono-num text-slate-500 mt-1">
                      {prov.documents.length} docs
                      {pendingDocs > 0 ? ` · ${pendingDocs} pending` : ''} · Bank{' '}
                      {prov.bankAccount?.pennyDropStatus || 'missing'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-slate-200 flex items-center justify-between text-xs">
              <span className="font-mono-num text-slate-500">
                Page {page} of {totalPages}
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
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!selectedProvider ? (
            <div className="p-12 text-center text-sm text-slate-500">
              Select a clinician from the queue to inspect credentials, documents, and payout KYC.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {/* Header + Overall Decision */}
              <div className="p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-slate-500">
                        {selectedProvider.id}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`font-bold uppercase ${
                          STATUS_TEXT_CLASS[selectedProvider.verificationStatus] || 'text-slate-700'
                        }`}
                      >
                        {selectedProvider.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold font-heading text-slate-900">
                      {selectedProvider.name}
                    </h2>
                    <p className="text-xs text-slate-600">
                      {selectedProvider.title} · {selectedProvider.email} · {selectedProvider.phone || 'No phone'}
                    </p>
                  </div>

                  <div className="text-left sm:text-right text-xs font-mono-num text-slate-600 space-y-0.5 shrink-0">
                    <p>Reg: {selectedProvider.licenceNumber || 'Not filed'}</p>
                    <p>{selectedProvider.issuingBody || 'No council recorded'}</p>
                    <p>{selectedProvider.experienceYears} yrs exp</p>
                  </div>
                </div>

                {selectedProvider.rejectionReason && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                    Current Governance Note: {selectedProvider.rejectionReason}
                  </div>
                )}

                {canVerify && (
                  <div className="pt-2 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          License Expiry Date
                        </label>
                        <input
                          type="date"
                          value={licenseExpiresAt}
                          onChange={(e) => setLicenseExpiresAt(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Platform Commission (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          value={commissionRatePct}
                          onChange={(e) => setCommissionRatePct(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleVerifyProviderStatus('approved')}
                        className="min-h-[40px] px-4 py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>Approve for Dispatch</span>
                      </button>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleVerifyProviderStatus('under_review')}
                        className="min-h-[40px] px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        Mark Under Review
                      </button>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => {
                          setRejectReason('');
                          setRejectModal({
                            kind: 'provider',
                            providerId: selectedProvider.id,
                            targetStatus: 'rejected',
                            title: `Reject ${selectedProvider.name}`,
                          });
                        }}
                        className="min-h-[40px] px-3.5 py-2 border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        Reject Application
                      </button>

                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => {
                          setRejectReason('');
                          setRejectModal({
                            kind: 'provider',
                            providerId: selectedProvider.id,
                            targetStatus: 'suspended',
                            title: `Suspend ${selectedProvider.name}`,
                          });
                        }}
                        className="min-h-[40px] px-3.5 py-2 border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        Suspend
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-bold">Clinical skills</h3>
                <p className="mt-1 text-xs text-slate-600">Review evidence for each skill before approving it for dispatch.</p>
                {!selectedProvider.skills.length && <p className="mt-3 text-sm">No skills submitted.</p>}
                {selectedProvider.skills.map(skill => (
                  <form key={[selectedProvider.id,skill.skillId,skill.isVerified].join('/')}
                    className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-sm"
                    onSubmit={async event=>{
                      event.preventDefault();
                      const form=new FormData(event.currentTarget);
                      const reason=String(form.get('reason')||'').trim();
                      if(!reason || !canVerify || isMutating) return;
                      setIsMutating(true);
                      try {
                        await adminApi.reviewSkill(token,selectedProvider.id,skill.skillId,!skill.isVerified,
                          String(form.get('level')),reason);
                        await loadQueue();
                        onDataMutated();
                        onNotify('Skill updated',skill.skillName,'success');
                      } catch {onNotify('Review failed','Check the decision and retry.','error');}
                      finally {setIsMutating(false);}
                    }}>
                    <strong className="w-full">{skill.skillName} · {skill.isVerified?'Verified':'Unverified'}</strong>
                    {canVerify && <>
                      <select aria-label="Proficiency" name="level" defaultValue={skill.proficiencyLevel}
                        className="rounded border p-2">
                        <option value="junior">Junior</option><option value="experienced">Experienced</option>
                        <option value="specialist">Specialist</option>
                      </select>
                      <input name="reason" placeholder="Evidence or reason" aria-label="Evidence or reason" required
                        maxLength={240} className="min-w-0 flex-1 rounded border p-2"/>
                      <button disabled={isMutating} type="submit" className="rounded bg-slate-900 px-3 py-2 text-white">
                        {skill.isVerified?'Revoke':'Verify skill'}
                      </button>
                    </>}
                  </form>
                ))}
              </section>
              {/* License & Credential Documents */}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Uploaded Credentials ({selectedProvider.documents.length})
                  </h3>
                </div>

                {selectedProvider.documents.length === 0 ? (
                  <p className="text-xs text-slate-500">No documents uploaded by this clinician yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {selectedProvider.documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="text-xs font-bold text-slate-900">{doc.docType}</span>
                            <span className="text-slate-300">·</span>
                            <span
                              className={`text-[11px] font-bold uppercase ${
                                STATUS_TEXT_CLASS[doc.status] || 'text-slate-600'
                              }`}
                            >
                              {doc.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <p className="text-xs font-mono-num text-slate-500 truncate">{doc.fileName}</p>
                          {doc.rejectionReason && (
                            <p className="text-xs text-rose-700 font-semibold">
                              Reason: {doc.rejectionReason}
                            </p>
                          )}
                        </div>

                        {canVerify && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => handleDocumentDecision(doc, 'verified')}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{doc.status === 'verified' ? 'Verified' : 'Verify'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => {
                                setRejectReason('');
                                setRejectModal({
                                  kind: 'document',
                                  providerId: selectedProvider.id,
                                  docId: doc.id,
                                  targetStatus: 'rejected',
                                  title: `Reject ${doc.docType}`,
                                });
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bank / UPI & PAN KYC */}
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-slate-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Bank Payout &amp; PAN Verification
                    </h3>
                  </div>
                  {selectedProvider.bankAccount && (
                    <span
                      className={`text-xs font-bold font-mono-num uppercase ${
                        STATUS_TEXT_CLASS[selectedProvider.bankAccount.pennyDropStatus] ||
                        'text-slate-600'
                      }`}
                    >
                      {selectedProvider.bankAccount.accountNumberMasked} ·{' '}
                      {selectedProvider.bankAccount.pennyDropStatus}
                    </span>
                  )}
                </div>

                <form onSubmit={handleSaveBankKyc} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Account Holder Name
                    </label>
                    <input
                      type="text"
                      required
                      value={bankHolder}
                      onChange={(e) => setBankHolder(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Account Number {selectedProvider.bankAccount ? '(leave blank to keep masked)' : ''}
                    </label>
                    <input
                      type="text"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                      placeholder={selectedProvider.bankAccount?.accountNumberMasked || 'Enter account number'}
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">IFSC Code</label>
                    <input
                      type="text"
                      required
                      value={bankIfsc}
                      onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC0001234"
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">PAN Number</label>
                    <input
                      type="text"
                      required
                      value={bankPan}
                      onChange={(e) => setBankPan(e.target.value.toUpperCase())}
                      placeholder="ABCDE1234F"
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">UPI ID (Optional)</label>
                    <input
                      type="text"
                      value={bankUpi}
                      onChange={(e) => setBankUpi(e.target.value)}
                      placeholder="nurse@okhdfcbank"
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Penny-Drop Verification
                    </label>
                    <select
                      value={pennyStatus}
                      onChange={(e) =>
                        setPennyStatus(e.target.value as 'verified' | 'pending' | 'failed')
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                    >
                      <option value="verified">Verified</option>
                      <option value="pending">Pending</option>
                      <option value="failed">Failed</option>
                    </select>
                  </div>

                  {canVerify && (
                    <div className="sm:col-span-2 flex justify-end pt-1">
                      <button
                        type="submit"
                        disabled={isMutating}
                        className="min-h-[40px] px-4 py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Save Encrypted Bank &amp; PAN KYC
                      </button>
                    </div>
                  )}
                </form>
              </div>

              {/* Verification History */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Verification Trail
                  </h3>
                </div>
                {selectedProvider.verificationLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">No verification transitions recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 text-xs">
                    {selectedProvider.verificationLogs.map((log) => (
                      <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800">
                            {log.previousStatus || 'initial'} →{' '}
                            <span className="font-bold">{log.newStatus}</span>
                            {log.actorName ? ` · by ${log.actorName}` : ''}
                          </p>
                          {log.notes && <p className="text-slate-500 truncate">{log.notes}</p>}
                        </div>
                        <span className="font-mono-num text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mandatory Rejection / Suspension Reason Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <form
            onSubmit={handleConfirmRejectModal}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold font-heading text-slate-900">
                {rejectModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              A written governance reason is mandatory and will be recorded in the immutable audit log.
            </p>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Expired nursing council stamp or unreadable photo ID"
              className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="min-h-[40px] px-4 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMutating || !rejectReason.trim()}
                className="min-h-[40px] px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Confirm {rejectModal.targetStatus === 'suspended' ? 'Suspension' : 'Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
