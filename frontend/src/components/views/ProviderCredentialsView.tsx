import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  FileCheck,
  FileText,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import {
  CredentialVerificationStatus,
  GovernmentIdType,
  HealthcareProvider,
  ProviderCredentials,
} from '../../types/carex';

interface ProviderCredentialsViewProps {
  provider: HealthcareProvider;
  onBack: () => void;
  onUpdated?: () => void;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTS = ['.pdf', '.jpg', '.jpeg', '.png'];

const STATUS_STYLES: Record<
  CredentialVerificationStatus,
  { label: string; chipClass: string; bannerClass: string; headline: string; fallbackText: string }
> = {
  UNVERIFIED: {
    label: 'Unverified',
    chipClass: 'bg-amber-100 text-amber-900 border-amber-300',
    bannerClass: 'bg-amber-50 border-amber-300 text-amber-950',
    headline: 'Registration & Verification Incomplete',
    fallbackText:
      'Enter your council registration details and upload your license & government ID to become dispatch-eligible.',
  },
  PENDING_REVIEW: {
    label: 'Pending Review',
    chipClass: 'bg-sky-100 text-sky-900 border-sky-300',
    bannerClass: 'bg-sky-50 border-sky-300 text-sky-950',
    headline: 'Submitted for Medical Board Audit',
    fallbackText:
      'Your credentials are awaiting Admin verification. Updating details or re-uploading files keeps status in Pending Review.',
  },
  VERIFIED: {
    label: 'Verified',
    chipClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    bannerClass: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    headline: 'Credentials Verified & Dispatch Eligible',
    fallbackText: 'Your professional license and identity are verified. Keep expiry dates updated before renewal.',
  },
  EXPIRING_SOON: {
    label: 'Expiring Soon',
    chipClass: 'bg-amber-100 text-amber-900 border-amber-300',
    bannerClass: 'bg-amber-50 border-amber-300 text-amber-950',
    headline: 'License Expiring Within 30 Days',
    fallbackText: 'Upload your renewed council registration certificate and updated expiry date before it lapses.',
  },
  EXPIRED: {
    label: 'Expired',
    chipClass: 'bg-rose-100 text-rose-900 border-rose-300',
    bannerClass: 'bg-rose-50 border-rose-300 text-rose-950',
    headline: 'License Expired — Dispatch Disabled',
    fallbackText:
      'Your registration expiry date has passed. Update your expiry date and upload your renewed license to restore dispatch eligibility.',
  },
  REJECTED: {
    label: 'Rejected',
    chipClass: 'bg-rose-100 text-rose-900 border-rose-300',
    bannerClass: 'bg-rose-50 border-rose-300 text-rose-950',
    headline: 'Verification Rejected — Resubmission Needed',
    fallbackText: 'Please check Admin remarks below, correct your license fields, and upload clear readable scans.',
  },
};

export const ProviderCredentialsView: React.FC<ProviderCredentialsViewProps> = ({
  provider,
  onBack,
  onUpdated,
}) => {
  const { refreshData, showToast } = useCareX();

  const [credentials, setCredentials] = useState<ProviderCredentials | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [uploadingSlot, setUploadingSlot] = useState<'license' | 'gov_id' | 'police_verification' | null>(null);

  const [qualificationTitle, setQualificationTitle] = useState('');
  const [councilName, setCouncilName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [governmentIdType, setGovernmentIdType] = useState<GovernmentIdType>('AADHAAR');
  const [governmentIdMasked, setGovernmentIdMasked] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  const syncForm = useCallback((c: ProviderCredentials) => {
    setCredentials(c);
    setQualificationTitle(c.qualificationTitle || '');
    setCouncilName(c.councilName || '');
    setRegistrationNumber(c.registrationNumber || '');
    setGovernmentIdType((c.governmentIdType || 'AADHAAR') as GovernmentIdType);
    setGovernmentIdMasked(c.governmentIdMasked || '');
    setIssueDate(c.issueDate ? String(c.issueDate).slice(0, 10) : '');
    setExpiryDate(c.expiryDate ? String(c.expiryDate).slice(0, 10) : '');
  }, []);

  const loadCredentials = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.getProviderCredentials(provider.id);
      if (res?.credentials) {
        syncForm(res.credentials);
      }
    } catch (err: any) {
      showToast('Credentials Load Notice', err?.message || 'Unable to load credentials from MySQL.', 'warning');
    } finally {
      setIsLoading(false);
    }
  }, [provider.id, syncForm, showToast]);

  useEffect(() => {
    loadCredentials();
  }, [loadCredentials]);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!registrationNumber.trim()) {
      showToast('Registration Required', 'Please enter your council registration number.', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const res = await api.updateProviderCredentials(
        {
          qualification_title: qualificationTitle.trim(),
          council_name: councilName.trim(),
          registration_number: registrationNumber.trim(),
          government_id_type: governmentIdType,
          government_id_masked: governmentIdMasked.trim(),
          issue_date: issueDate || null,
          expiry_date: expiryDate || null,
        },
        provider.id
      );
      if (res?.credentials) {
        syncForm(res.credentials);
      }
      await refreshData(true);
      onUpdated?.();
      showToast(
        'Credentials Submitted',
        'Details saved to MySQL and queued for Admin review before Online dispatch unlocks.',
        'success'
      );
    } catch (err: any) {
      showToast('Save Failed', err?.message || 'Could not update credentials.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadFile = async (
    docType: 'license' | 'gov_id' | 'police_verification',
    file: File | undefined
  ) => {
    if (!file || uploadingSlot) return;
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      showToast('Invalid File Type', 'Only PDF, JPG, and PNG files are accepted.', 'warning');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      showToast('File Too Large', 'Document must be 5 MB or smaller.', 'warning');
      return;
    }

    setUploadingSlot(docType);
    try {
      const fd = new FormData();
      fd.append('doc_type', docType);
      fd.append('file', file);
      const res = await api.uploadProviderCredentialFile(fd, provider.id);
      if (res?.credentials) {
        syncForm(res.credentials);
      }
      await refreshData(true);
      onUpdated?.();
      showToast('Document Uploaded', `${res.fileName || file.name} uploaded and queued for review.`, 'success');
    } catch (err: any) {
      showToast('Upload Failed', err?.message || 'Could not upload document.', 'error');
    } finally {
      setUploadingSlot(null);
    }
  };

  const status: CredentialVerificationStatus =
    credentials?.verificationStatus ||
    provider.credentialVerificationStatus ||
    ((provider.verificationStatus || 'UNVERIFIED').toUpperCase() as CredentialVerificationStatus);
  const style = STATUS_STYLES[status] || STATUS_STYLES.UNVERIFIED;

  const docSlots: {
    key: 'license' | 'gov_id' | 'police_verification';
    title: string;
    subtitle: string;
    url: string | null | undefined;
    required: boolean;
  }[] = [
    {
      key: 'license',
      title: 'Council Registration Certificate',
      subtitle: 'Valid nursing/medical council certificate or practicing license',
      url: credentials?.licenseDocUrl,
      required: true,
    },
    {
      key: 'gov_id',
      title: 'Government Photo ID',
      subtitle: 'Aadhaar, PAN, Passport, or Driving License scan',
      url: credentials?.govIdDocUrl,
      required: true,
    },
    {
      key: 'police_verification',
      title: 'Police Verification Certificate',
      subtitle: 'Background clearance certificate (recommended for rapid approval)',
      url: credentials?.policeDocUrl,
      required: false,
    },
  ];

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-28">
      {/* Sticky Top Header */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3.5 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50 hover:bg-emerald-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-emerald-700" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold font-heading text-slate-900 truncate">
                Professional Credentials
              </h1>
              <p className="text-[11px] text-slate-500 truncate">Medical registration, ID &amp; verification documents</p>
            </div>
          </div>

          <span className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold border shrink-0 ${style.chipClass}`}>
            {style.label}
          </span>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {/* Compliance Status Banner */}
        <div className={`rounded-2xl border p-4 shadow-2xs space-y-2 ${style.bannerClass}`}>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/80 border border-current/15 flex items-center justify-center shrink-0">
              {status === 'VERIFIED' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : status === 'PENDING_REVIEW' ? (
                <Clock className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xs sm:text-sm font-extrabold whitespace-normal break-words">{style.headline}</h2>
                {typeof credentials?.daysToExpiry === 'number' && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/80 text-[10px] font-extrabold font-mono-num border border-current/20">
                    {credentials.daysToExpiry < 0
                      ? `Expired ${Math.abs(credentials.daysToExpiry)}d ago`
                      : `${credentials.daysToExpiry}d until expiry`}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed opacity-90 whitespace-normal break-words">
                {credentials?.warning || credentials?.blockReason || style.fallbackText}
              </p>
              {credentials?.adminRemarks && (
                <div className="mt-2 p-2.5 rounded-xl bg-white/80 border border-current/20 text-xs whitespace-normal break-words">
                  <strong className="uppercase text-[10px] tracking-wider block opacity-75">Admin Remarks</strong>
                  <span>{credentials.adminRemarks}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Review Notice */}
        <div className="rounded-xl bg-white border border-slate-200/80 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-slate-600 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed whitespace-normal break-words">
            Modifying registration numbers, expiry dates, or uploading new documents automatically sets verification status
            to <strong>Pending Review</strong> until approved by Map2Medic Admin.
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            <div className="h-64 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
            <div className="h-44 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
          </div>
        ) : (
          <>
            {/* Registration Details Form */}
            <form
              onSubmit={handleSaveCredentials}
              className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4"
            >
              <div className="border-b border-slate-100 pb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-700" />
                  <span>Council Registration &amp; Identity</span>
                </h2>
                {credentials?.policeVerificationStatus && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 whitespace-normal break-words">
                    Police: {credentials.policeVerificationStatus.replace(/_/g, ' ')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Qualification / Degree
                  </label>
                  <input
                    type="text"
                    value={qualificationTitle}
                    onChange={(e) => setQualificationTitle(e.target.value)}
                    placeholder="e.g. B.Sc. Nursing / MBBS / BPT"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Medical / Nursing Council Name
                  </label>
                  <input
                    type="text"
                    value={councilName}
                    onChange={(e) => setCouncilName(e.target.value)}
                    placeholder="e.g. Delhi Nursing Council / NMC"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Registration Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="e.g. DNC-48291"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Government ID Type
                  </label>
                  <select
                    value={governmentIdType}
                    onChange={(e) => setGovernmentIdType(e.target.value as GovernmentIdType)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="AADHAAR">Aadhaar Card</option>
                    <option value="PAN">PAN Card</option>
                    <option value="PASSPORT">Passport</option>
                    <option value="DRIVING_LICENSE">Driving License</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    ID Number (Masked / Last 4)
                  </label>
                  <input
                    type="text"
                    value={governmentIdMasked}
                    onChange={(e) => setGovernmentIdMasked(e.target.value)}
                    placeholder="e.g. XXXX-XXXX-4912"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    <Calendar className="w-3 h-3 inline mr-1 text-emerald-700" />
                    Issue Date
                  </label>
                  <input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    <Calendar className="w-3 h-3 inline mr-1 text-emerald-700" />
                    License Expiry Date
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Save &amp; Submit for Verification</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* 3 Document Upload Cards */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5">
              <div className="border-b border-slate-100 pb-2.5">
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900">
                  Verification Document Uploads
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Accepted formats: PDF, JPG, PNG · Maximum file size 5 MB per document.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {docSlots.map((slot) => {
                  const isSlotBusy = uploadingSlot === slot.key;
                  const hasFile = Boolean(slot.url);
                  return (
                    <div
                      key={slot.key}
                      className={`p-3.5 rounded-2xl border flex flex-col justify-between space-y-3 ${
                        hasFile ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md border ${
                              hasFile
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : slot.required
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {hasFile ? 'Uploaded' : slot.required ? 'Required' : 'Optional'}
                          </span>
                          {hasFile && <FileCheck className="w-4 h-4 text-emerald-700 shrink-0" />}
                        </div>
                        <h3 className="text-xs font-extrabold text-slate-900 whitespace-normal break-words">
                          {slot.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 leading-snug whitespace-normal break-words">
                          {slot.subtitle}
                        </p>
                      </div>

                      <div className="space-y-2 pt-1">
                        {slot.url && (
                          <a
                            href={slot.url}
                            target="_blank"
                            rel="noreferrer"
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>View Document</span>
                          </a>
                        )}

                        <label
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                            isSlotBusy
                              ? 'bg-slate-200 text-slate-600 pointer-events-none'
                              : hasFile
                              ? 'bg-white hover:bg-slate-100 border border-slate-300 text-slate-800'
                              : 'bg-[#084d3e] hover:bg-[#063f33] text-white'
                          }`}
                        >
                          {isSlotBusy ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Uploading...</span>
                            </>
                          ) : (
                            <>
                              <Upload className="w-3.5 h-3.5" />
                              <span>{hasFile ? 'Replace Document' : 'Upload File'}</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            disabled={Boolean(uploadingSlot)}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              handleUploadFile(slot.key, f);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
