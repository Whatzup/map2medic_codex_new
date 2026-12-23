import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Camera,
  Check,
  Edit3,
  Landmark,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Stethoscope,
  Trash2,
  User,
} from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import {
  CredentialVerificationStatus,
  ProviderProfileOverview,
  ProviderSubRoute,
} from '../../types/carex';
import { MediaThumb } from '../flow/MedicalIllustrations';
import { ProviderCredentialsView } from './ProviderCredentialsView';
import {
  ProviderAvailabilitySubView,
  ProviderBankDetailsSubView,
  ProviderFeedbackSubView,
  ProviderServicesSkillsSubView,
} from './ProviderProfileSubViews';

const STATUS_CHIP: Record<CredentialVerificationStatus, { label: string; cls: string }> = {
  UNVERIFIED: { label: 'Unverified', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  PENDING_REVIEW: { label: 'Pending Review', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  VERIFIED: { label: 'Verified', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  EXPIRING_SOON: { label: 'Expiring Soon', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  EXPIRED: { label: 'Expired', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  REJECTED: { label: 'Rejected', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
};

export const ProviderPortalView: React.FC = () => {
  const {
    providers,
    activeProviderId,
    isLoggedIn,
    isAuthResolved,
    authenticatedRole,
    dbError,
    isLoadingDb,
    providerProfileSubView,
    setProviderProfileSubView,
    toggleProviderAvailability,
    updateProviderProfile,
    availabilitySettings,
    showToast,
    refreshData,
    openAuthModal,
    logout,
  } = useCareX();

  const [isEditingPersonalInfo, setIsEditingPersonalInfo] = useState(false);
  const [overviewError,setOverviewError]=useState('');
  const [overview, setOverview] = useState<ProviderProfileOverview | null>(null);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isTogglingDuty, setIsTogglingDuty] = useState(false);

  const isProviderSession = Boolean(
    isLoggedIn && (authenticatedRole === 'provider' || authenticatedRole === 'admin')
  );
  const currentProvider = isProviderSession
    ? providers.find((p) => p.id === activeProviderId) || null
    : null;

  // Edit Personal Info state
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editYearsExp, setEditYearsExp] = useState('0');
  const [editRate, setEditRate] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [isSavingPersonalInfo, setIsSavingPersonalInfo] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!isAuthResolved || !currentProvider?.id) return;
    try {
      const res = await api.getProviderOverview(currentProvider.id);
      if(!res?.overview)throw Error('The server did not return the provider profile');
      setOverview(res.overview);setOverviewError('');
    } catch(error) {
      setOverviewError(error instanceof Error?error.message:'Unable to load the provider profile');
    }
  }, [isAuthResolved, currentProvider?.id]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (currentProvider && !isEditingPersonalInfo) {
      setEditName(currentProvider.name || '');
      setEditTitle(currentProvider.title || '');
      setEditBio(currentProvider.bio || '');
      setEditPhone(currentProvider.phone || '');
      setEditEmail(currentProvider.email || '');
      setEditYearsExp(
        String(overview?.yearsExperience ?? currentProvider.yearsExperience ?? currentProvider.experienceYears ?? 0)
      );
      setEditRate(currentProvider.hourlyRate==null?'':String(currentProvider.hourlyRate));
      setEditLocation(currentProvider.currentLocationName || '');
      setEditAvatar(currentProvider.profilePhotoUrl || currentProvider.avatar || '');
    }
  }, [currentProvider, overview?.yearsExperience, isEditingPersonalInfo]);

  if(overviewError)return <section className="p-5 pb-28 space-y-3" aria-label="My Profile"><h1 className="font-bold text-lg">My Profile</h1><p role="alert">{overviewError}</p><button className="min-h-11 rounded-xl border px-3" onClick={()=>void loadOverview()}>Retry profile</button></section>;

  if (dbError) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-16 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-rose-200 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">
            Database Connection Error / Service Unavailable
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Unable to load practitioner profile and credential records from Hostinger MySQL.
          </p>
          <button
            type="button"
            onClick={() => refreshData(true)}
            className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Database Connection</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentProvider) {
    if (!isAuthResolved || (isProviderSession && isLoadingDb)) {
      return (
        <div
          className="min-h-screen bg-[#f6f8f7] text-slate-800 py-5 px-3.5 sm:px-6 lg:px-8"
          aria-busy="true"
          aria-label="Loading clinician profile"
        >
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 h-44 skeleton-shimmer" />
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-16 px-4 flex flex-col items-center justify-center text-center">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-slate-900 max-w-md shadow-2xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <Stethoscope className="w-6 h-6" />
          </div>
          <h2 className="text-base font-extrabold font-heading text-slate-900">Provider Sign In Required</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            {isLoggedIn && authenticatedRole === 'patient'
              ? 'You are currently signed in as a Patient. Please sign in with a Care Provider account to manage your profile and credentials.'
              : 'Your clinician session is signed out or expired. Please log in to update On-Duty status, skills, and credentials.'}
          </p>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => openAuthModal('provider', 'login')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-[#084d3e] hover:bg-[#063f33] text-white font-bold rounded-xl text-xs shadow-2xs cursor-pointer"
            >
              Sign In as Care Provider
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('provider', 'signup')}
              className="w-full min-h-[44px] py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-bold rounded-xl text-xs shadow-2xs cursor-pointer"
            >
              Register as Care Provider
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated Full-Screen Sub-Views
  if (providerProfileSubView === 'credentials') {
    return (
      <ProviderCredentialsView
        provider={currentProvider}
        onBack={() => setProviderProfileSubView(null)}
        onUpdated={loadOverview}
      />
    );
  }
  if (providerProfileSubView === 'services') {
    return (
      <ProviderServicesSkillsSubView
        provider={currentProvider}
        onBack={() => setProviderProfileSubView(null)}
      />
    );
  }
  if (providerProfileSubView === 'availability') {
    return (
      <ProviderAvailabilitySubView
        provider={currentProvider}
        onBack={() => setProviderProfileSubView(null)}
        onUpdated={loadOverview}
      />
    );
  }
  if (providerProfileSubView === 'bank-details') {
    return (
      <ProviderBankDetailsSubView
        provider={currentProvider}
        onBack={() => setProviderProfileSubView(null)}
        onUpdated={loadOverview}
      />
    );
  }
  if (providerProfileSubView === 'feedback') {
    return (
      <ProviderFeedbackSubView
        provider={currentProvider}
        onBack={() => setProviderProfileSubView(null)}
      />
    );
  }

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File Too Large', 'Please select an image smaller than 10 MB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 360;
          const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
          const w = Math.max(1, Math.round((img.width || maxDim) * scale));
          const h = Math.max(1, Math.round((img.height || maxDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            setEditAvatar(canvas.toDataURL('image/jpeg', 0.82));
          } else {
            setEditAvatar(rawDataUrl);
          }
        } catch {
          setEditAvatar(rawDataUrl);
        }
      };
      img.onerror = () => setEditAvatar(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPersonalInfo) return;
    setIsSavingPersonalInfo(true);
    try {
      const parsedYears = Math.max(0, parseInt(editYearsExp, 10) || 0);
      await updateProviderProfile(currentProvider.id, {
        name: editName.trim(),
        title: editTitle as any,
        bio: editBio.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        yearsExperience: parsedYears,
        experienceYears: parsedYears,
        hourlyRate: parseFloat(editRate) || 55,
        currentLocationName: editLocation.trim(),
        avatar: editAvatar,
        profilePhotoUrl: editAvatar || null,
      });
      await loadOverview();
      setIsEditingPersonalInfo(false);
      showToast('Profile Saved', 'Your personal details and photo have been saved to MySQL.', 'success');
    } catch (err: any) {
      if (!(err instanceof ApiError && err.status === 401)) {
        showToast('Save Failed', err?.message || 'Error saving personal details.', 'error');
      }
    } finally {
      setIsSavingPersonalInfo(false);
    }
  };

  const handleToggleOnDuty = async () => {
    if (isTogglingDuty) return;
    setIsTogglingDuty(true);
    try {
      await toggleProviderAvailability(currentProvider.id);
      await loadOverview();
    } finally {
      setIsTogglingDuty(false);
    }
  };

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setIsLogoutConfirmOpen(false);
      showToast('Logged Out', 'You have been safely signed out.', 'info');
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Dedicated Full-Screen Personal Information Editor
  if (isEditingPersonalInfo) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-28">
        <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3.5 sm:px-6 py-3">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setIsEditingPersonalInfo(false)}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:border-emerald-300 bg-slate-50 hover:bg-emerald-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-emerald-700" />
                <span>Back</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-extrabold font-heading text-slate-900 truncate">
                  Edit Personal Information
                </h1>
                <p className="text-[11px] text-slate-500 truncate">Update clinician identity, contact &amp; bio</p>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-4">
          <form
            onSubmit={handleSavePersonalInfo}
            className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4"
          >
            {/* Photo Picker */}
            <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
              <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white border border-slate-200 shrink-0 flex items-center justify-center shadow-2xs">
                {editAvatar ? (
                  <img src={editAvatar} alt="Practitioner Preview" className="w-full h-full object-cover" />
                ) : (
                  <User className="w-7 h-7 text-slate-400" />
                )}
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-bold text-slate-900">Profile Photo</p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-slate-300 hover:border-emerald-400 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-4 h-4 text-emerald-700" />
                    <span>Change Photo</span>
                    <input type="file" accept="image/*" onChange={handleAvatarFileChange} className="hidden" />
                  </label>
                  {editAvatar && (
                    <button
                      type="button"
                      onClick={() => setEditAvatar('')}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Full Practitioner Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Clinical Title / Specialty
                </label>
                <select
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  <option value="Registered Nurse (RN)">Registered Nurse (RN)</option>
                  <option value="General Physician (MD)">General Physician (MD)</option>
                  <option value="Licensed Physiotherapist">Licensed Physiotherapist</option>
                  <option value="Phlebotomist / Lab Tech">Phlebotomist / Lab Tech</option>
                  <option value="Pediatric Nurse">Pediatric Nurse</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Phone Number
                </label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Email Address
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Years of Experience
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={editYearsExp}
                  onChange={(e) => setEditYearsExp(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Coverage Zone / Location
                </label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Hourly Base Rate (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editRate}
                  onChange={(e) => setEditRate(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                Clinical Background &amp; Bio
              </label>
              <textarea
                rows={3}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isSavingPersonalInfo}
                onClick={() => setIsEditingPersonalInfo(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingPersonalInfo}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSavingPersonalInfo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const verificationStatus: CredentialVerificationStatus =
    overview?.verificationStatus ||
    currentProvider.credentialVerificationStatus ||
    ((currentProvider.verificationStatus || 'UNVERIFIED').toUpperCase() as CredentialVerificationStatus);
  const chip = STATUS_CHIP[verificationStatus] || STATUS_CHIP.UNVERIFIED;
  const yearsExp =
    overview?.yearsExperience ?? currentProvider.yearsExperience ?? currentProvider.experienceYears ?? 0;
  const activeServicesCount = overview?.activeServicesCount ?? (currentProvider.badges || []).length;
  const radiusKm = Number(
    availabilitySettings?.serviceRadiusKm ??
      overview?.serviceRadiusKm ??
      currentProvider.serviceRadiusKm ??
      8
  );
  const activeShifts = Array.isArray(availabilitySettings?.shifts)
    ? availabilitySettings.shifts.filter((s) => s.isActive).length
    : Number(
        overview?.activeShiftDaysCount ??
          currentProvider.activeShiftDaysCount ??
          overview?.schedulesCount ??
          0
      );
  const isPausedRequests = Boolean(
    availabilitySettings?.pauseNewRequests ??
      overview?.pauseNewRequests ??
      currentProvider.pauseNewRequests
  );
  const bankLinked = Boolean(overview?.bankLinked);
  const daysToExpiry = overview?.daysToExpiry ?? currentProvider.daysToExpiry ?? null;
  const photoSrc = currentProvider.profilePhotoUrl || currentProvider.avatar;

  const tiles: {
    key: ProviderSubRoute | 'logout';
    title: string;
    subtext: string;
    icon: React.ReactNode;
    iconBoxClass: string;
    cardClass?: string;
    statusChip?: { label: string; cls: string };
    onClick: () => void;
  }[] = [
    {
      key: 'credentials',
      title: 'Professional Credentials',
      subtext:
        verificationStatus === 'EXPIRING_SOON' && typeof daysToExpiry === 'number'
          ? `Renews in ${daysToExpiry} days`
          : verificationStatus === 'EXPIRED'
          ? 'Renewal required'
          : verificationStatus === 'VERIFIED'
          ? 'License & ID verified'
          : 'Registration & docs',
      icon: verificationStatus === 'VERIFIED' ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />,
      iconBoxClass:
        verificationStatus === 'VERIFIED'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
          : verificationStatus === 'EXPIRED' || verificationStatus === 'REJECTED'
          ? 'bg-rose-50 border-rose-200 text-rose-700'
          : 'bg-amber-50 border-amber-200 text-amber-700',
      statusChip: chip,
      onClick: () => setProviderProfileSubView('credentials'),
    },
    {
      key: 'services',
      title: 'My Services & Skills',
      subtext: `${activeServicesCount} active service${activeServicesCount === 1 ? '' : 's'}`,
      icon: <Award className="w-5 h-5" />,
      iconBoxClass: 'bg-emerald-50 border-emerald-200 text-emerald-700',
      onClick: () => setProviderProfileSubView('services'),
    },
    {
      key: 'availability',
      title: 'Service Area & Shifts',
      subtext: `${radiusKm.toFixed(1)} km · ${activeShifts}/7d shifts`,
      icon: <MapPin className="w-5 h-5" />,
      iconBoxClass: 'bg-teal-50 border-teal-200 text-teal-700',
      statusChip: isPausedRequests
        ? { label: 'Paused', cls: 'bg-amber-100 text-amber-900 border-amber-300' }
        : undefined,
      onClick: () => setProviderProfileSubView('availability'),
    },
    {
      key: 'bank-details',
      title: 'Bank & Tax Details',
      subtext: bankLinked ? 'Settlement KYC linked' : 'Add bank & PAN KYC',
      icon: <Landmark className="w-5 h-5" />,
      iconBoxClass: 'bg-sky-50 border-sky-200 text-sky-700',
      statusChip: bankLinked
        ? { label: 'Linked', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
        : { label: 'Not Added', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
      onClick: () => setProviderProfileSubView('bank-details'),
    },
    {
      key: 'feedback',
      title: 'App Feedback & Support',
      subtext: 'Feedback & 24/7 triage',
      icon: <MessageSquarePlus className="w-5 h-5" />,
      iconBoxClass: 'bg-teal-50 border-teal-200 text-teal-700',
      onClick: () => setProviderProfileSubView('feedback'),
    },
    {
      key: 'logout',
      title: 'Logout',
      subtext: 'Sign out of this device',
      icon: <LogOut className="w-5 h-5" />,
      iconBoxClass: 'bg-rose-100 border-rose-200 text-rose-700',
      cardClass: 'bg-rose-50/70 border-rose-200 hover:border-rose-300',
      onClick: () => setIsLogoutConfirmOpen(true),
    },
  ];

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 py-5 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* COMPACT TOP IDENTITY SUMMARY CARD */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div className="relative shrink-0">
                {photoSrc ? (
                  <MediaThumb
                    src={photoSrc}
                    alt={currentProvider.name}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-emerald-600 shadow-2xs"
                  />
                ) : (
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-[#084d3e] to-[#047857] text-white font-extrabold text-xl flex items-center justify-center border-2 border-emerald-500 shadow-2xs">
                    {currentProvider.name
                      ? currentProvider.name
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .substring(0, 2)
                          .toUpperCase()
                      : <User className="w-7 h-7" />}
                  </div>
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-white ${
                    currentProvider.isAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-base sm:text-lg font-extrabold font-heading text-slate-900 whitespace-normal break-words">
                    {currentProvider.name}
                  </h1>
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border whitespace-normal break-words ${chip.cls}`}>
                    {chip.label}
                  </span>
                </div>

                <p className="text-xs font-semibold text-emerald-800 whitespace-normal break-words">
                  {currentProvider.title}
                </p>

                <div className="flex items-center gap-2.5 text-xs text-slate-600 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold font-mono-num">
                    <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                    {currentProvider.rating ? Number(currentProvider.rating).toFixed(1) : 'New'} ({currentProvider.reviewCount || 0})
                  </span>
                  <span className="font-mono-num font-semibold text-slate-700">{yearsExp} yrs exp</span>
                  <span className="font-mono-num font-bold text-slate-900">₹{currentProvider.hourlyRate}/hr</span>
                </div>

                <div className="space-y-1 pt-0.5 text-[11px] text-slate-600">
                  {currentProvider.email && (
                    <div className="flex items-start gap-1.5 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <span className="font-medium whitespace-normal [overflow-wrap:anywhere]">{currentProvider.email}</span>
                    </div>
                  )}
                  {currentProvider.phone && (
                    <div className="flex items-center gap-1.5 font-mono-num">
                      <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="font-medium">{currentProvider.phone}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Duty Toggle & Personal Info Edit */}
            <div className="grid grid-cols-2 sm:grid-cols-1 gap-2 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(currentProvider.isAvailable)}
                disabled={isTogglingDuty}
                onClick={handleToggleOnDuty}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer disabled:opacity-70 ${
                  currentProvider.isAvailable
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <span className="text-xs font-extrabold">{currentProvider.isAvailable ? 'On-Duty' : 'Off-Duty'}</span>
                <span
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ${
                    currentProvider.isAvailable ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-2xs ${
                      currentProvider.isAvailable ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsEditingPersonalInfo(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            </div>
          </div>
        </div>

        {/* STRICT 2-COLUMN PROFILE TILE GRID (6 EQUAL-WIDTH ROUNDED TILES, ZERO INLINE ACCORDIONS) */}
        <div className="grid grid-cols-2 gap-3">
          {tiles.map((tile) => (
            <button
              key={tile.key}
              type="button"
              onClick={tile.onClick}
              className={`min-h-[124px] p-3.5 sm:p-4 rounded-2xl border shadow-2xs text-left flex flex-col justify-between gap-3 transition-all cursor-pointer active:scale-[0.98] ${
                tile.cardClass || 'bg-white border-slate-200/90 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${tile.iconBoxClass}`}
                >
                  {tile.icon}
                </div>
                {tile.statusChip && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[9.5px] font-extrabold border whitespace-normal break-words text-right ${tile.statusChip.cls}`}
                  >
                    {tile.statusChip.label}
                  </span>
                )}
              </div>

              <div className="space-y-0.5 min-w-0 w-full">
                <h2
                  className={`text-xs sm:text-sm font-extrabold whitespace-normal break-words ${
                    tile.key === 'logout' ? 'text-rose-800' : 'text-slate-900'
                  }`}
                >
                  {tile.title}
                </h2>
                <p
                  className={`text-[11px] font-medium whitespace-normal break-words leading-snug ${
                    tile.key === 'logout' ? 'text-rose-700/80' : 'text-slate-500'
                  }`}
                >
                  {tile.subtext}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* LOGOUT CONFIRMATION MODAL */}
      {isLogoutConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full border border-slate-200 p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6 text-rose-600" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Log Out Confirmation</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to sign out of your Map2Medic Care Specialist account? You will return to the login
                screen.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => setIsLogoutConfirmOpen(false)}
                className="min-h-[44px] py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={handleConfirmLogout}
                className="min-h-[44px] py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer disabled:opacity-60"
              >
                {isLoggingOut ? 'Signing Out...' : 'Log Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
