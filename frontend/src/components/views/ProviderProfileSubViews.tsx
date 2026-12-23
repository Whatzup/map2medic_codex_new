import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Clock,
  CreditCard,
  Edit3,
  Landmark,
  Loader2,
  LocateFixed,
  MapPin,
  MessageSquarePlus,
  PauseCircle,
  PhoneCall,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  Sliders,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';
import {
  AppFeedback,
  HealthcareProvider,
  ProviderBankAccount,
  ProviderShiftWindow,
  ServiceItem,
} from '../../types/carex';
import { AppFeedbackModal } from '../modals/AppFeedbackModal';

const normalizeSkillText = (val?: string | null): string => String(val || '').trim().toLowerCase();

const doesBadgeMatchService = (badge: string, srv: ServiceItem): boolean => {
  const b = normalizeSkillText(badge);
  if (!b) return false;
  const candidates = [srv.name, srv.laymanTitle, srv.title].map(normalizeSkillText).filter(Boolean);
  return candidates.includes(b);
};

interface SubViewHeaderProps {
  title: string;
  subtitle: string;
  onBack: () => void;
  rightBadge?: React.ReactNode;
}

const SubViewHeader: React.FC<SubViewHeaderProps> = ({ title, subtitle, onBack, rightBadge }) => (
  <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3.5 sm:px-6 py-3">
    <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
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
          <h1 className="text-sm sm:text-base font-extrabold font-heading text-slate-900 truncate">{title}</h1>
          <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
        </div>
      </div>
      {rightBadge}
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/* 1. MY SERVICES & SKILLS SUB-VIEW                                           */
/* -------------------------------------------------------------------------- */
export const ProviderServicesSkillsSubView: React.FC<{
  provider: HealthcareProvider;
  onBack: () => void;
}> = ({ provider, onBack }) => {
  const { services, categories, updateProviderProfile, showToast } = useCareX();
  const [skillSearchQuery, setSkillSearchQuery] = useState('');
  const [skillCategoryFilter, setSkillCategoryFilter] = useState('all');
  const [togglingSkillId, setTogglingSkillId] = useState<string | null>(null);

  const activeBadges = provider.badges || [];

  const skillCategoryOptions = useMemo(() => {
    if (categories && categories.length > 0) {
      return categories.map((c) => ({
        code: c.categoryCode,
        title: c.consumerGroupTitle || c.name || c.title || c.categoryCode,
        subTitle: c.subCategoryName || '',
      }));
    }
    const seen = new Map<string, { code: string; title: string; subTitle: string }>();
    for (const s of services) {
      const code = s.categoryCode || s.category;
      if (code && !seen.has(code)) {
        seen.set(code, {
          code,
          title: s.consumerGroupTitle || code.replace(/_/g, ' '),
          subTitle: s.subCategoryName || '',
        });
      }
    }
    return Array.from(seen.values());
  }, [categories, services]);

  const handleToggleSkill = async (service: ServiceItem) => {
    if (togglingSkillId) return;
    const isAlreadyAdded = activeBadges.some((b) => doesBadgeMatchService(b, service));
    const displayLabel = service.laymanTitle || service.name;
    const storedValue = service.name || displayLabel;

    const updatedBadges = isAlreadyAdded
      ? activeBadges.filter((b) => !doesBadgeMatchService(b, service))
      : Array.from(new Set([...activeBadges, storedValue]));

    setTogglingSkillId(service.id);
    try {
      await updateProviderProfile(provider.id, { badges: updatedBadges });
      showToast(
        isAlreadyAdded ? 'Skill Removed' : 'Skill Added',
        isAlreadyAdded
          ? `"${displayLabel}" removed from your active procedures.`
          : `"${displayLabel}" added to your certified capabilities.`,
        isAlreadyAdded ? 'info' : 'success'
      );
    } finally {
      setTogglingSkillId(null);
    }
  };

  const filteredServices = services.filter((srv) => {
    const srvCatCode = srv.categoryCode || srv.category;
    const matchCat = skillCategoryFilter === 'all' || srvCatCode === skillCategoryFilter;
    const query = skillSearchQuery.toLowerCase().trim();
    const matchQuery =
      !query ||
      srv.name.toLowerCase().includes(query) ||
      (srv.laymanTitle && srv.laymanTitle.toLowerCase().includes(query)) ||
      (srv.laymanSubtitle && srv.laymanSubtitle.toLowerCase().includes(query)) ||
      (srv.consumerGroupTitle && srv.consumerGroupTitle.toLowerCase().includes(query)) ||
      (srv.subCategoryName && srv.subCategoryName.toLowerCase().includes(query)) ||
      (srv.searchSynonyms && srv.searchSynonyms.toLowerCase().includes(query)) ||
      srv.description.toLowerCase().includes(query);
    return matchCat && matchQuery;
  });

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-28">
      <SubViewHeader
        title="My Services & Skills"
        subtitle="Manage doorstep procedures eligible for skill-matched dispatch"
        onBack={onBack}
        rightBadge={
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold font-mono-num shrink-0">
            {activeBadges.length} Active
          </span>
        }
      />

      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {/* Search & Category Filter */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={skillSearchQuery}
              onChange={(e) => setSkillSearchQuery(e.target.value)}
              placeholder="Search clinical procedures..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          <select
            value={skillCategoryFilter}
            onChange={(e) => setSkillCategoryFilter(e.target.value)}
            className="w-full sm:w-auto min-h-[44px] py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
          >
            <option value="all">All Categories ({services.length})</option>
            {skillCategoryOptions.map((cat) => (
              <option key={cat.code} value={cat.code}>
                {cat.title}
                {cat.subTitle ? ` — ${cat.subTitle}` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* 2-Column Mobile / 3-Column Desktop Skill Toggle Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          {filteredServices.map((srv) => {
            const isMapped = activeBadges.some((b) => doesBadgeMatchService(b, srv));
            const displayTitle = srv.laymanTitle || srv.name;
            const showClinicalName =
              srv.name && srv.laymanTitle && srv.name.toLowerCase() !== srv.laymanTitle.toLowerCase();
            const categoryLabel =
              srv.consumerGroupTitle || srv.subCategoryName || srv.category.replace(/_/g, ' ');
            const isBusy = togglingSkillId === srv.id;

            return (
              <div
                key={srv.id}
                className={`p-3 sm:p-4 rounded-2xl border transition-all flex flex-col justify-between space-y-3 shadow-2xs ${
                  isMapped ? 'bg-emerald-50/50 border-emerald-500' : 'bg-white border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 truncate">
                      {categoryLabel}
                    </span>
                    {isMapped && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                  </div>

                  <h3 className="text-xs font-extrabold text-slate-900 line-clamp-2 whitespace-normal break-words">
                    {displayTitle}
                  </h3>
                  {showClinicalName && (
                    <p className="text-[10.5px] font-semibold text-emerald-800 line-clamp-1">{srv.name}</p>
                  )}
                  <p className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                    {srv.laymanSubtitle || srv.description}
                  </p>
                  <div className="text-[10.5px] text-slate-500 font-semibold pt-0.5 font-mono-num">
                    {srv.duration} · ₹{srv.price}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleToggleSkill(srv)}
                  className={`w-full min-h-[44px] py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs active:scale-[0.97] disabled:opacity-60 ${
                    isMapped
                      ? 'bg-rose-50/80 hover:bg-rose-100 text-rose-700 border border-rose-300'
                      : 'bg-[#084d3e] hover:bg-[#063f33] text-white'
                  }`}
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : isMapped ? (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Skill</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {filteredServices.length === 0 && (
          <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
            <Award className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <p className="font-bold text-slate-700">No Matching Procedures</p>
            <p>Adjust your search keyword or category filter.</p>
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. SERVICE AREA & SHIFTS SUB-VIEW (PHASE 2)                                */
/* -------------------------------------------------------------------------- */
const DEFAULT_WEEK_SHIFTS: ProviderShiftWindow[] = [
  { dayOfWeek: 0, dayLabel: 'Mon', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 1, dayLabel: 'Tue', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 2, dayLabel: 'Wed', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 3, dayLabel: 'Thu', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 4, dayLabel: 'Fri', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 5, dayLabel: 'Sat', isActive: true, startTime: '08:00', endTime: '20:00' },
  { dayOfWeek: 6, dayLabel: 'Sun', isActive: false, startTime: '09:00', endTime: '17:00' },
];

export const ProviderAvailabilitySubView: React.FC<{
  provider: HealthcareProvider;
  onBack: () => void;
  onUpdated?: () => void;
}> = ({ provider, onBack, onUpdated }) => {
  const { refreshProviderAvailability, refreshData, showToast } = useCareX();

  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [serviceRadiusKm, setServiceRadiusKm] = useState<number>(
    Number(provider.serviceRadiusKm ?? 8.0)
  );
  const [baseLocalityLabel, setBaseLocalityLabel] = useState<string>(
    provider.baseLocalityLabel || provider.currentLocationName || ''
  );
  const [baseLatitude, setBaseLatitude] = useState<string>(
    provider.baseLatitude != null
      ? String(provider.baseLatitude)
      : provider.latitude != null
      ? String(provider.latitude)
      : ''
  );
  const [baseLongitude, setBaseLongitude] = useState<string>(
    provider.baseLongitude != null
      ? String(provider.baseLongitude)
      : provider.longitude != null
      ? String(provider.longitude)
      : ''
  );
  const [hourlyRate, setHourlyRate] = useState<string>(
    provider.hourlyRate ? String(provider.hourlyRate) : '55'
  );
  const [acceptQueuedVisits, setAcceptQueuedVisits] = useState<boolean>(
    provider.acceptQueuedVisits ?? true
  );
  const [pauseNewRequests, setPauseNewRequests] = useState<boolean>(
    provider.pauseNewRequests ?? false
  );
  const [shifts, setShifts] = useState<ProviderShiftWindow[]>(DEFAULT_WEEK_SHIFTS);

  const loadSettings = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const res = await api.getProviderAvailabilitySettings(provider.id);
      const s = res?.settings;
      if (s) {
        setServiceRadiusKm(Math.min(25, Math.max(2, Number(s.serviceRadiusKm ?? 8))));
        setBaseLocalityLabel(s.baseLocalityLabel || provider.currentLocationName || '');
        setBaseLatitude(s.baseLatitude != null ? String(s.baseLatitude) : '');
        setBaseLongitude(s.baseLongitude != null ? String(s.baseLongitude) : '');
        setHourlyRate(String(s.hourlyRate ?? provider.hourlyRate ?? 55));
        setAcceptQueuedVisits(Boolean(s.acceptQueuedVisits));
        setPauseNewRequests(Boolean(s.pauseNewRequests));
        if (Array.isArray(s.shifts) && s.shifts.length > 0) {
          const merged = DEFAULT_WEEK_SHIFTS.map((def) => {
            const match = s.shifts.find((item) => Number(item.dayOfWeek) === def.dayOfWeek);
            return match
              ? {
                  dayOfWeek: def.dayOfWeek,
                  dayLabel: match.dayLabel || def.dayLabel,
                  isActive: Boolean(match.isActive),
                  startTime: String(match.startTime || def.startTime).slice(0, 5),
                  endTime: String(match.endTime || def.endTime).slice(0, 5),
                }
              : def;
          });
          setShifts(merged);
        }
      }
    } catch {
      // Keep local defaults if settings endpoint temporarily unreachable
    } finally {
      setIsLoadingSettings(false);
    }
  }, [provider.id, provider.currentLocationName, provider.hourlyRate]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleUseCurrentGps = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsError('Browser geolocation is unavailable. Enter latitude and longitude manually.');
      return;
    }
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setBaseLatitude(String(lat));
        setBaseLongitude(String(lng));
        try {
          const controller = new AbortController();
          const tid = setTimeout(() => controller.abort(), 3000);
          const revRes = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
            { signal: controller.signal }
          );
          clearTimeout(tid);
          if (revRes.ok) {
            const data = await revRes.json();
            const addr = data?.address || {};
            const area =
              addr.suburb ||
              addr.neighbourhood ||
              addr.city_district ||
              addr.city ||
              addr.town ||
              addr.state_district;
            if (area) {
              const cityPart = addr.city && addr.city !== area ? `, ${addr.city}` : '';
              setBaseLocalityLabel(`${area}${cityPart}`);
            }
          }
        } catch {
          // Coordinates still populated cleanly
        } finally {
          setIsLocatingGps(false);
          showToast('GPS Coordinates Applied', 'Tap Save Availability & Shifts to persist to MySQL.', 'info');
        }
      },
      async () => {
        try {
          const ipRes = await api.ipGeocode();
          if (ipRes?.success && typeof ipRes.latitude === 'number' && typeof ipRes.longitude === 'number') {
            setBaseLatitude(String(Number(ipRes.latitude).toFixed(6)));
            setBaseLongitude(String(Number(ipRes.longitude).toFixed(6)));
            const label = [ipRes.city, ipRes.region].filter(Boolean).join(', ');
            if (label && !baseLocalityLabel.trim()) {
              setBaseLocalityLabel(label);
            }
            showToast('Approximate Location Set', 'GPS permission denied; applied network locality.', 'info');
          } else {
            setGpsError('Location permission denied. Enter base coordinates manually.');
          }
        } catch {
          setGpsError('Unable to read GPS location. Enter base coordinates manually.');
        } finally {
          setIsLocatingGps(false);
        }
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
    );
  };

  const updateShiftField = (
    dayOfWeek: number,
    patch: Partial<Pick<ProviderShiftWindow, 'isActive' | 'startTime' | 'endTime'>>
  ) => {
    setShifts((prev) =>
      prev.map((s) => (s.dayOfWeek === dayOfWeek ? { ...s, ...patch } : s))
    );
  };

  const handleSaveAvailabilitySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAll) return;

    const clampedRadius = Math.min(25, Math.max(2, Number(serviceRadiusKm) || 8));
    const parsedLat = baseLatitude.trim() !== '' ? Number(baseLatitude) : null;
    const parsedLng = baseLongitude.trim() !== '' ? Number(baseLongitude) : null;

    if ((parsedLat !== null && Number.isNaN(parsedLat)) || (parsedLng !== null && Number.isNaN(parsedLng))) {
      showToast('Invalid Coordinates', 'Latitude and Longitude must be valid decimal numbers.', 'warning');
      return;
    }

    for (const sh of shifts) {
      if (sh.isActive && sh.startTime >= sh.endTime) {
        showToast(
          'Invalid Shift Time',
          `${sh.dayLabel} end time must be later than start time.`,
          'warning'
        );
        return;
      }
    }

    setIsSavingAll(true);
    try {
      await api.updateProviderAvailabilitySettings(
        {
          serviceRadiusKm: clampedRadius,
          pauseNewRequests,
          acceptQueuedVisits,
          baseLatitude: parsedLat,
          baseLongitude: parsedLng,
          baseLocalityLabel: baseLocalityLabel.trim(),
          hourlyRate: Math.max(0, parseFloat(hourlyRate) || provider.hourlyRate || 55),
          shifts: shifts.map((s) => ({
            dayOfWeek: s.dayOfWeek,
            isActive: s.isActive,
            startTime: s.startTime,
            endTime: s.endTime,
          })),
        },
        provider.id
      );
      await Promise.all([refreshProviderAvailability(provider.id), refreshData()]);
      onUpdated?.();
      showToast(
        'Availability & Shifts Saved',
        `${clampedRadius.toFixed(1)} km radius and weekly shift windows persisted to MySQL.`,
        'success'
      );
    } catch (err: any) {
      showToast('Save Failed', err?.message || 'Unable to update availability settings.', 'error');
    } finally {
      setIsSavingAll(false);
    }
  };

  const activeShiftDaysCount = shifts.filter((s) => s.isActive).length;

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-32">
      <SubViewHeader
        title="Service Area & Shifts"
        subtitle="Radius fence, base GPS, queue chaining & weekly shift windows"
        onBack={onBack}
        rightBadge={
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold font-mono-num shrink-0">
            {serviceRadiusKm.toFixed(1)} km
          </span>
        }
      />

      <form onSubmit={handleSaveAvailabilitySettings} className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {isLoadingSettings ? (
          <div className="space-y-4">
            <div className="h-44 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
            <div className="h-64 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
          </div>
        ) : (
          <>
            {/* Service Radius Slider & Base Zone */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4">
              <div className="border-b border-slate-100 pb-2.5 flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-emerald-700" />
                  <span>Service Radius &amp; Base GPS</span>
                </h2>
                <button
                  type="button"
                  disabled={isLocatingGps}
                  onClick={handleUseCurrentGps}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isLocatingGps ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LocateFixed className="w-3.5 h-3.5 text-emerald-700" />
                  )}
                  <span>Use Current GPS</span>
                </button>
              </div>

              {/* Radius Slider */}
              <div className="p-3.5 rounded-2xl bg-[#f6f8f7] border border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900">Maximum Travel Radius</span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#084d3e] text-white text-xs font-extrabold font-mono-num">
                    {serviceRadiusKm.toFixed(1)} km
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={25}
                  step={0.5}
                  value={serviceRadiusKm}
                  onChange={(e) => setServiceRadiusKm(Number(e.target.value))}
                  className="w-full accent-[#084d3e] cursor-pointer"
                />
                <div className="flex items-center justify-between text-[10.5px] text-slate-500 font-mono-num">
                  <span>2.0 km (Hyper-local)</span>
                  <span>12.5 km</span>
                  <span>25.0 km (Metro)</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Base Locality / City Area
                  </label>
                  <input
                    type="text"
                    required
                    value={baseLocalityLabel}
                    onChange={(e) => setBaseLocalityLabel(e.target.value)}
                    placeholder="e.g. Saket, South Delhi"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Hourly Consultation Rate (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="5"
                    value={hourlyRate}
                    onChange={(e) => setHourlyRate(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Base Latitude
                  </label>
                  <input
                    type="text"
                    value={baseLatitude}
                    onChange={(e) => setBaseLatitude(e.target.value)}
                    placeholder="e.g. 28.5245"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Base Longitude
                  </label>
                  <input
                    type="text"
                    value={baseLongitude}
                    onChange={(e) => setBaseLongitude(e.target.value)}
                    placeholder="e.g. 77.2066"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              {gpsError && (
                <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  {gpsError}
                </p>
              )}
            </div>

            {/* Dispatch & Multi-Visit Chaining Switches */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3">
              <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-2.5 flex items-center gap-2">
                <Repeat className="w-4 h-4 text-emerald-700" />
                <span>Dispatch &amp; Queue Controls</span>
              </h2>

              <button
                type="button"
                role="switch"
                aria-checked={acceptQueuedVisits}
                onClick={() => setAcceptQueuedVisits((v) => !v)}
                className={`w-full min-h-[54px] p-3.5 rounded-xl border flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                  acceptQueuedVisits
                    ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">Accept Next-in-Queue Bookings</p>
                  <p className="text-[11px] opacity-80 leading-snug mt-0.5">
                    Receive nearby follow-up requests during the final 15 mins of an active visit
                  </p>
                </div>
                <span
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                    acceptQueuedVisits ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-2xs ${
                      acceptQueuedVisits ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={pauseNewRequests}
                onClick={() => setPauseNewRequests((v) => !v)}
                className={`w-full min-h-[54px] p-3.5 rounded-xl border flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                  pauseNewRequests
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="min-w-0 flex items-start gap-2.5">
                  <PauseCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <p className="text-xs font-extrabold">Pause New Dispatch Requests</p>
                    <p className="text-[11px] opacity-80 leading-snug mt-0.5">
                      Stop receiving new or queued dispatches while finishing an active patient visit
                    </p>
                  </div>
                </div>
                <span
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                    pauseNewRequests ? 'bg-amber-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-2xs ${
                      pauseNewRequests ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Weekly Shift Windows (0 = Mon .. 6 = Sun) */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3">
              <div className="border-b border-slate-100 pb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-700" />
                  <span>Weekly Shift Schedule (IST)</span>
                </h2>
                <span className="text-[11px] font-bold font-mono-num text-emerald-800">
                  {activeShiftDaysCount}/7 days active
                </span>
              </div>

              <div className="space-y-2.5">
                {shifts.map((shift) => (
                  <div
                    key={shift.dayOfWeek}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => updateShiftField(shift.dayOfWeek, { isActive: !shift.isActive })}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto ${
                        shift.isActive
                          ? 'bg-emerald-100 border-emerald-300 text-emerald-950'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          shift.isActive ? 'bg-emerald-600' : 'bg-slate-400'
                        }`}
                      />
                      <span className="w-16 text-left">{shift.dayLabel}</span>
                      <span className="text-[10px] font-bold uppercase opacity-75">
                        {shift.isActive ? 'On' : 'Off'}
                      </span>
                    </button>

                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        type="time"
                        disabled={!shift.isActive}
                        value={shift.startTime}
                        onChange={(e) => updateShiftField(shift.dayOfWeek, { startTime: e.target.value })}
                        className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-mono-num font-semibold disabled:opacity-50"
                      />
                      <span className="text-xs text-slate-400 font-bold">to</span>
                      <input
                        type="time"
                        disabled={!shift.isActive}
                        value={shift.endTime}
                        onChange={(e) => updateShiftField(shift.dayOfWeek, { endTime: e.target.value })}
                        className="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-mono-num font-semibold disabled:opacity-50"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Sticky Bottom Save Action */}
            <div className="sticky bottom-3 z-20 pt-1">
              <button
                type="submit"
                disabled={isSavingAll}
                className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs sm:text-sm font-extrabold shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-60"
              >
                {isSavingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>Save Availability, Radius &amp; Shifts</span>
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. BANK & TAX DETAILS SUB-VIEW                                             */
/* -------------------------------------------------------------------------- */
export const ProviderBankDetailsSubView: React.FC<{
  provider: HealthcareProvider;
  onBack: () => void;
  onUpdated?: () => void;
}> = ({ provider, onBack, onUpdated }) => {
  const { showToast } = useCareX();
  const [bankAccount, setBankAccount] = useState<ProviderBankAccount | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [holderName, setHolderName] = useState(provider.name || '');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [panNumber, setPanNumber] = useState('');

  const loadBank = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.getProviderBankDetails(provider.id);
      const acct = res?.bankAccount || null;
      setBankAccount(acct);
      if (acct) {
        setHolderName(acct.accountHolderName || provider.name || '');
        setBankName(acct.bankName || '');
        setIfscCode(acct.ifscCode || '');
        setUpiId(acct.upiId || '');
        setPanNumber('');
      }
    } catch {
      // Allow linking new payout profile
    } finally {
      setIsLoading(false);
    }
  }, [provider.id, provider.name]);

  useEffect(() => {
    loadBank();
  }, [loadBank]);

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanHolder = holderName.trim();
    const cleanBankName = bankName.trim();
    const cleanAcct = accountNumber.trim().replace(/\s+/g, '');
    const cleanIfsc = ifscCode.trim().toUpperCase();
    const cleanUpi = upiId.trim();
    const cleanPan = panNumber.trim().toUpperCase();

    if (!cleanHolder) {
      showToast('Name Required', 'Account holder / legal name is required.', 'warning');
      return;
    }

    const hasExistingBank = Boolean(bankAccount?.accountNumberMasked && bankAccount?.ifscCode);
    const hasBankInput = Boolean(cleanAcct || cleanIfsc);
    if (cleanAcct && cleanAcct.length < 6) {
      showToast('Invalid Account Number', 'Bank account number must be at least 6 digits.', 'warning');
      return;
    }
    if ((cleanAcct || cleanIfsc) && !cleanIfsc) {
      showToast('IFSC Required', 'Enter a valid 11-character IFSC code for your bank account.', 'warning');
      return;
    }
    if (cleanIfsc && !cleanAcct && !hasExistingBank) {
      showToast('Account Number Required', 'Enter your bank account number along with the IFSC code.', 'warning');
      return;
    }
    if (!cleanUpi && !hasBankInput && !hasExistingBank) {
      showToast('Payout Method Required', 'Provide a UPI ID or complete bank account details.', 'warning');
      return;
    }

    setIsSaving(true);
    try {
      const res = await api.upsertProviderBankDetails(
        {
          accountHolderName: cleanHolder,
          bankName: cleanBankName || undefined,
          accountNumber: cleanAcct || undefined,
          ifscCode: cleanIfsc || undefined,
          upiId: cleanUpi || undefined,
          panNumber: cleanPan || undefined,
        },
        provider.id
      );
      if (res?.bankAccount) {
        setBankAccount(res.bankAccount);
      }
      setAccountNumber('');
      setPanNumber('');
      onUpdated?.();
      showToast('Payout Details Saved', 'Bank & UPI settlement settings updated in MySQL.', 'success');
    } catch (err: any) {
      showToast('Save Failed', err?.message || 'Could not update payout details.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const verStatus =
    bankAccount?.verificationStatus ||
    (bankAccount?.pennyDropStatus === 'verified'
      ? 'VERIFIED'
      : bankAccount?.pennyDropStatus === 'failed'
      ? 'REJECTED'
      : bankAccount
      ? 'PENDING_REVIEW'
      : 'NOT_ADDED');

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-28">
      <SubViewHeader
        title="Bank & Tax Details"
        subtitle="Manage settlement bank account, UPI ID & optional TDS PAN"
        onBack={onBack}
        rightBadge={
          <span
            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold border shrink-0 ${
              verStatus === 'VERIFIED'
                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                : verStatus === 'REJECTED'
                ? 'bg-rose-100 text-rose-900 border-rose-300'
                : verStatus === 'PENDING_REVIEW'
                ? 'bg-sky-100 text-sky-900 border-sky-300'
                : 'bg-amber-100 text-amber-900 border-amber-300'
            }`}
          >
            {verStatus === 'VERIFIED'
              ? 'Verified'
              : verStatus === 'REJECTED'
              ? 'Rejected'
              : verStatus === 'PENDING_REVIEW'
              ? 'Pending Review'
              : 'Not Added'}
          </span>
        }
      />

      <div className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {bankAccount && (
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
            <Landmark className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1 text-xs">
              <p className="font-extrabold text-emerald-950">Current Linked Payout Profile</p>
              <p className="text-emerald-900 whitespace-normal break-words">
                {bankAccount.accountHolderName}
                {bankAccount.accountNumberMasked ? (
                  <>
                    {' · '}
                    {bankAccount.bankName ? `${bankAccount.bankName} ` : ''}A/C{' '}
                    <span className="font-mono-num font-bold">{bankAccount.accountNumberMasked}</span>
                    {bankAccount.ifscCode ? (
                      <>
                        {' · IFSC '}
                        <span className="font-mono-num font-bold">{bankAccount.ifscCode}</span>
                      </>
                    ) : null}
                  </>
                ) : null}
              </p>
              <p className="text-[11px] text-emerald-800 font-mono-num">
                {bankAccount.upiId ? `UPI: ${bankAccount.upiId}` : 'No UPI linked'}
                {bankAccount.panNumberMasked || bankAccount.panNumber
                  ? ` · PAN: ${bankAccount.panNumberMasked || bankAccount.panNumber}`
                  : ' · PAN not added (optional)'}
              </p>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="h-64 bg-white rounded-2xl border border-slate-200/80 skeleton-shimmer" />
        ) : (
          <form
            onSubmit={handleSaveBank}
            className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4"
          >
            <h2 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-2.5 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <span>{bankAccount ? 'Update Bank & Tax Profile' : 'Add Bank Account or UPI'}</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Account Holder / Legal Name *
                </label>
                <input
                  type="text"
                  required
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  UPI ID (Instant Payouts)
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="e.g. clinician@okaxis"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. HDFC Bank"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  {bankAccount?.accountNumberMasked
                    ? 'New Account Number (leave blank to keep existing)'
                    : 'Bank Account Number'}
                </label>
                <input
                  type="text"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder={bankAccount?.accountNumberMasked || 'Enter account number'}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  IFSC Code
                </label>
                <input
                  type="text"
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  placeholder="e.g. HDFC0001234"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold uppercase focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  {bankAccount?.panNumberMasked
                    ? `PAN for TDS (saved: ${bankAccount.panNumberMasked})`
                    : 'PAN Number (Optional, for TDS)'}
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={panNumber}
                  onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                  placeholder={bankAccount?.panNumberMasked || 'e.g. ABCDE1234F'}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs font-mono-num text-slate-900 font-semibold uppercase focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                Account numbers and PAN are masked automatically on the server.
              </span>
              <button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>Save Bank &amp; Tax Details</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. APP FEEDBACK & SUPPORT SUB-VIEW                                         */
/* -------------------------------------------------------------------------- */
export const ProviderFeedbackSubView: React.FC<{
  provider: HealthcareProvider;
  onBack: () => void;
}> = ({ provider, onBack }) => {
  const [existingFeedback, setExistingFeedback] = useState<AppFeedback | null>(null);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);

  const loadExisting = useCallback(() => {
    api
      .getMyAppFeedback('provider')
      .then((res) => setExistingFeedback(res?.feedback || null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadExisting();
  }, [loadExisting]);

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-800 pb-28">
      <SubViewHeader
        title="App Feedback & Support"
        subtitle="Share clinician product feedback or contact 24/7 dispatch triage"
        onBack={onBack}
      />

      <div className="max-w-4xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
              <MessageSquarePlus className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-sm font-extrabold text-slate-900">Provider App Experience Feedback</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Tell our engineering &amp; clinical ops team how we can improve dispatch alerts, navigation, or payouts.
              </p>
            </div>
          </div>

          {existingFeedback && (
            <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-extrabold text-emerald-950 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                  {existingFeedback.rating}/5 · {existingFeedback.category}
                </span>
                <span className="text-[10px] font-bold text-emerald-800 uppercase">Submitted</span>
              </div>
              {existingFeedback.comment && (
                <p className="text-slate-700 whitespace-normal break-words">{existingFeedback.comment}</p>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {existingFeedback ? <Edit3 className="w-4 h-4" /> : <MessageSquarePlus className="w-4 h-4" />}
            <span>{existingFeedback ? 'Update My Feedback' : 'Send App Feedback'}</span>
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">24/7 Clinician Operations &amp; Triage Desk</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Immediate assistance for active doorstep visits, patient OTPs, or safety escalations.
              </p>
            </div>
          </div>
          <a
            href="tel:18006272633"
            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <PhoneCall className="w-4 h-4 text-teal-700" />
            <span>1-800-MAP2MEDIC</span>
          </a>
        </div>
      </div>

      <AppFeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => {
          setIsFeedbackModalOpen(false);
          loadExisting();
        }}
        userId={provider.id}
        userRole="provider"
      />
    </div>
  );
};
