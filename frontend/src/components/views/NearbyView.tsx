import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useCareX } from '../../context/CareXContext';
import { api } from '../../api/client';
import { HealthcareProvider, PatientDemandPoint } from '../../types/carex';
import { CARE_IMAGE_ASSETS, MediaThumb } from '../flow/MedicalIllustrations';
import {
  Search,
  Navigation,
  Clock,
  ShieldCheck,
  Calendar,
  X,
  Zap,
  AlertCircle,
  Stethoscope,
  User,
  RefreshCw,
  MapPin,
  Loader2,
} from 'lucide-react';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Number((earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

function deriveRadarOffset(
  idx: number,
  anchor: { lat: number; lng: number } | null,
  ptLat: number | null | undefined,
  ptLng: number | null | undefined,
  withinRadius: boolean
): { x: number; y: number } {
  if (anchor && typeof ptLat === 'number' && typeof ptLng === 'number') {
    const dLat = ptLat - anchor.lat;
    const dLng = ptLng - anchor.lng;
    const mag = Math.hypot(dLat, dLng);
    if (mag > 0.0001) {
      const distKm = haversineKm(anchor.lat, anchor.lng, ptLat, ptLng);
      const radiusPx = withinRadius
        ? Math.max(48, Math.min(115, 48 + (distKm / 10) * 67))
        : Math.max(135, Math.min(168, 135 + Math.min(distKm - 10, 15) * 2.2));
      const angle = Math.atan2(-dLat, dLng);
      return {
        x: Math.round(Math.cos(angle) * radiusPx),
        y: Math.round(Math.sin(angle) * radiusPx),
      };
    }
  }
  const innerFallback = [
    { x: -100, y: -65 },
    { x: 85, y: -80 },
    { x: -75, y: 75 },
    { x: 95, y: 65 },
    { x: 0, y: -95 },
    { x: -108, y: 8 },
  ];
  const outerFallback = [
    { x: -145, y: -120 },
    { x: 145, y: -115 },
    { x: -145, y: 120 },
    { x: 145, y: 125 },
  ];
  const pool = withinRadius ? innerFallback : outerFallback;
  return pool[idx % pool.length];
}

export const NearbyView: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const {
    providers,
    bookings,
    startBookingWithService,
    services,
    showToast,
    activeRole,
    activeProviderId,
    isDbAvailable,
    isLoadingDb,
    dbError,
    refreshData,
    selectedAddress,
    patientUser,
    fetchIncomingRequestsForProvider,
    respondToBookingRequest,
    subscribeRealtimeEvent,
  } = useCareX();

  // -------------------------------------------------------------
  // SHARED LIVE GEOLOCATION & LOCALITY STATE
  // -------------------------------------------------------------
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoLocality, setGeoLocality] = useState<string | null>(null);
  const [isResolvingLocation, setIsResolvingLocation] = useState<boolean>(false);

  // -------------------------------------------------------------
  // PATIENT VIEW STATE
  // -------------------------------------------------------------
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [maxDistance, setMaxDistance] = useState<number>(10);
  const [onlyAvailable, setOnlyAvailable] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProviderForModal, setSelectedProviderForModal] = useState<HealthcareProvider | null>(null);
  const [liveSpecialists, setLiveSpecialists] = useState<HealthcareProvider[] | null>(null);

  // -------------------------------------------------------------
  // PROVIDER DEMAND MAP STATE
  // -------------------------------------------------------------
  const [demandFilter, setDemandFilter] = useState<'all' | 'within_radius' | 'outer_surge'>('all');
  const [selectedDemandPoint, setSelectedDemandPoint] = useState<PatientDemandPoint | null>(null);
  const [incomingOffers, setIncomingOffers] = useState<any[]>([]);
  const [respondingOfferId, setRespondingOfferId] = useState<string | null>(null);

  const currentProvider = useMemo(
    () => providers.find((p) => p.id === activeProviderId) || providers[0] || null,
    [providers, activeProviderId]
  );

  // Resolve real browser GPS or IP-based coordinates + dynamic locality label
  const resolveLiveLocation = useCallback(async () => {
    let cancelled = false;
    setIsResolvingLocation(true);

    const resolveFromIp = async () => {
      try {
        const ipRes = await api.ipGeocode();
        if (!cancelled && ipRes?.success && typeof ipRes.latitude === 'number' && typeof ipRes.longitude === 'number') {
          setGeoCoords({ lat: ipRes.latitude, lng: ipRes.longitude });
          const label = [ipRes.city, ipRes.region].filter(Boolean).join(', ');
          if (label) setGeoLocality(label);
        }
      } catch {
        // Leave anchor fallback to MySQL profile / service area label
      } finally {
        if (!cancelled) setIsResolvingLocation(false);
      }
    };

    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (cancelled) return;
          const { latitude, longitude } = pos.coords;
          setGeoCoords({ lat: latitude, lng: longitude });
          try {
            const controller = new AbortController();
            const tid = setTimeout(() => controller.abort(), 3000);
            const revRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
              { signal: controller.signal }
            );
            clearTimeout(tid);
            if (!cancelled && revRes.ok) {
              const data = await revRes.json();
              const addr = data?.address || {};
              const locality =
                addr.suburb ||
                addr.neighbourhood ||
                addr.city_district ||
                addr.city ||
                addr.town ||
                addr.state_district ||
                addr.state;
              if (locality) {
                setGeoLocality(String(locality));
              }
            }
          } catch {
            // Coordinates succeeded even if reverse geocode timed out
          } finally {
            if (!cancelled) setIsResolvingLocation(false);
          }
        },
        () => {
          resolveFromIp();
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      );
    } else {
      await resolveFromIp();
    }

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    resolveLiveLocation().then((fn) => {
      cleanup = fn;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, [resolveLiveLocation]);

  const anchorCoords = useMemo<{ lat: number; lng: number } | null>(() => {
    if (activeRole === 'provider') {
      if (geoCoords) return geoCoords;
      if (typeof currentProvider?.latitude === 'number' && typeof currentProvider?.longitude === 'number') {
        return { lat: currentProvider.latitude, lng: currentProvider.longitude };
      }
      return null;
    }
    if (typeof selectedAddress?.latitude === 'number' && typeof selectedAddress?.longitude === 'number') {
      return { lat: selectedAddress.latitude, lng: selectedAddress.longitude };
    }
    if (typeof patientUser?.latitude === 'number' && typeof patientUser?.longitude === 'number') {
      return { lat: patientUser.latitude, lng: patientUser.longitude };
    }
    return geoCoords;
  }, [
    activeRole,
    geoCoords,
    currentProvider?.latitude,
    currentProvider?.longitude,
    selectedAddress?.latitude,
    selectedAddress?.longitude,
    patientUser?.latitude,
    patientUser?.longitude,
  ]);

  const anchorLocalityLabel = useMemo(() => {
    if (activeRole === 'provider') {
      const provLoc = currentProvider?.currentLocationName?.trim();
      if (provLoc) return provLoc;
      if (geoLocality) return geoLocality;
      return isResolvingLocation ? 'Current Area' : 'Live Service Area';
    }
    const addr = selectedAddress?.address?.trim() || patientUser?.address?.trim();
    if (addr) return addr;
    if (geoLocality) return geoLocality;
    return isResolvingLocation ? 'Current Area' : 'Live Service Area';
  }, [
    activeRole,
    currentProvider?.currentLocationName,
    selectedAddress?.address,
    patientUser?.address,
    geoLocality,
    isResolvingLocation,
  ]);

  // Fetch provider's active 20s dispatch offers & refresh on live WS events
  const loadIncomingOffers = useCallback(async () => {
    if (activeRole !== 'provider' || !currentProvider?.id) {
      setIncomingOffers([]);
      return;
    }
    const list = await fetchIncomingRequestsForProvider(currentProvider.id);
    setIncomingOffers(Array.isArray(list) ? list : []);
  }, [activeRole, currentProvider?.id, fetchIncomingRequestsForProvider]);

  useEffect(() => {
    loadIncomingOffers();
  }, [loadIncomingOffers]);

  useEffect(() => {
    if (!subscribeRealtimeEvent) return;
    return subscribeRealtimeEvent((event) => {
      if (
        [
          'dispatch_offer',
          'dispatch_expired',
          'dispatch_declined',
          'booking_created',
          'booking_accepted',
          'booking_cancelled',
          'booking_completed',
          'booking_status_updated',
        ].includes(event.type)
      ) {
        if (activeRole === 'provider') {
          loadIncomingOffers();
        }
      }
    });
  }, [subscribeRealtimeEvent, activeRole, loadIncomingOffers]);

  const incomingOfferByBookingId = useMemo(() => {
    const map = new Map<string, any>();
    for (const req of incomingOffers) {
      if (req?.bookingId && req?.requestId) {
        map.set(String(req.bookingId), req);
      }
    }
    return map;
  }, [incomingOffers]);

  // Patient view: hydrate live specialist distances from MySQL when coordinates are available
  useEffect(() => {
    if (activeRole === 'provider' || !anchorCoords) {
      setLiveSpecialists(null);
      return;
    }
    let cancelled = false;
    api
      .getSpecialists({
        patientLat: anchorCoords.lat,
        patientLng: anchorCoords.lng,
        patientId: patientUser?.id,
      })
      .then((rows) => {
        if (!cancelled && Array.isArray(rows) && rows.length > 0) {
          const mapped: HealthcareProvider[] = rows.map((r: any) => {
            const base = providers.find((p) => p.id === r.id);
            return {
              ...(base || {}),
              id: r.id,
              name: r.name || base?.name || 'Care Specialist',
              title: r.title || base?.title || 'Registered Nurse (RN)',
              avatar: r.avatar || base?.avatar || '',
              rating: r.rating ?? base?.rating ?? 0,
              reviewCount: r.reviewCount ?? base?.reviewCount ?? 0,
              experienceYears: r.experienceYears ?? base?.experienceYears ?? 0,
              distanceKm: typeof r.distanceKm === 'number' ? r.distanceKm : base?.distanceKm ?? 0,
              etaMinutes: typeof r.etaMinutes === 'number' ? r.etaMinutes : base?.etaMinutes ?? 15,
              isAvailable: r.isAvailable ?? base?.isAvailable ?? true,
              currentLocationName: r.currentLocationName || base?.currentLocationName || '',
              latitude: base?.latitude ?? null,
              longitude: base?.longitude ?? null,
              badges: base?.badges || r.matchedSkills || [],
              hourlyRate: r.hourlyRate ?? base?.hourlyRate ?? 0,
              completedVisits: r.completedVisits ?? base?.completedVisits ?? 0,
              phone: base?.phone || '',
              email: base?.email || '',
              bio: base?.bio || '',
              documents: base?.documents || [],
              pendingPayout: base?.pendingPayout ?? 0,
              totalEarningsMonth: base?.totalEarningsMonth ?? 0,
            };
          });
          setLiveSpecialists(mapped);
        }
      })
      .catch(() => {
        if (!cancelled) setLiveSpecialists(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRole, anchorCoords?.lat, anchorCoords?.lng, patientUser?.id, providers]);

  // Derive live patient demand points directly from MySQL bookings (zero mock fallback)
  const liveDemandPoints = useMemo<PatientDemandPoint[]>(() => {
    const activeStatuses = new Set([
      'requested',
      'pending',
      'confirmed',
      'searching',
      'assigning',
      'awaiting_provider_approval',
      'reassigning',
    ]);
    return (bookings || [])
      .filter((b) => activeStatuses.has((b.status || '').toLowerCase()))
      .map((b) => {
        const hasCoords = typeof b.patientLat === 'number' && typeof b.patientLng === 'number';
        let dist: number | undefined =
          typeof (b as any).distanceKm === 'number' ? Number((b as any).distanceKm) : undefined;
        if (dist === undefined && anchorCoords && hasCoords) {
          dist = haversineKm(anchorCoords.lat, anchorCoords.lng, b.patientLat as number, b.patientLng as number);
        }
        const within = typeof dist === 'number' ? dist <= 10 : true;
        const isHigh = (b.status || '').toLowerCase() === 'reassigning';
        return {
          id: b.id,
          lat: b.patientLat ?? null,
          lng: b.patientLng ?? null,
          patientName: b.patientName || 'Patient Visit',
          areaName: b.patientAddress
            ? String(b.patientAddress).split(',')[0].trim()
            : 'Live Service Area',
          distanceKm: dist,
          requestedProcedure: b.serviceName || 'Home Healthcare Visit',
          demandLevel: isHigh ? 'high' : within ? 'normal' : 'surge',
          etaMinutes: typeof dist === 'number' ? Math.max(8, Math.round(dist * 3)) : 15,
          surgeMultiplier: within ? '1.0x Standard' : '1.2x Outer Zone',
          isWithinRadius: within,
        };
      });
  }, [bookings, anchorCoords]);

  const filteredDemandPoints = useMemo(() => {
    return liveDemandPoints.filter((pt) => {
      if (demandFilter === 'within_radius') return pt.isWithinRadius;
      if (demandFilter === 'outer_surge') return !pt.isWithinRadius;
      return true;
    });
  }, [liveDemandPoints, demandFilter]);

  const innerDemandPoints = useMemo(() => {
    return liveDemandPoints.filter((pt) => pt.isWithinRadius);
  }, [liveDemandPoints]);

  const outerSurgeHotspots = useMemo(() => {
    return liveDemandPoints.filter((pt) => !pt.isWithinRadius);
  }, [liveDemandPoints]);

  const handleAcceptDemandPoint = async (pt: PatientDemandPoint) => {
    if (!currentProvider?.id) {
      showToast('Provider Required', 'Sign in as a verified provider to respond to dispatches.', 'warning');
      return;
    }
    const matchingOffer = incomingOfferByBookingId.get(pt.id);
    if (!matchingOffer?.requestId) {
      showToast(
        'Dispatch Routing Active',
        'You can accept this visit as soon as the 20s offer routes to your Visits queue.',
        'info'
      );
      return;
    }
    setRespondingOfferId(pt.id);
    try {
      const res = await respondToBookingRequest(matchingOffer.requestId, 'ACCEPT', currentProvider.id);
      if (res && !res.error) {
        setSelectedDemandPoint(null);
        await loadIncomingOffers();
      }
    } finally {
      setRespondingOfferId(null);
    }
  };

  const specialties = [
    { id: 'all', label: 'All Specialties' },
    { id: 'nurse', label: 'Registered Nurses' },
    { id: 'doctor', label: 'Physicians (MD)' },
    { id: 'physio', label: 'Physiotherapists' },
    { id: 'lab', label: 'Lab Techs' },
  ];

  const sourceProviders = liveSpecialists || providers;

  const filteredProviders = useMemo(() => {
    return sourceProviders.filter((p) => {
      let matchesSpec = true;
      if (selectedSpecialty === 'nurse') matchesSpec = p.title.toLowerCase().includes('nurse');
      else if (selectedSpecialty === 'doctor')
        matchesSpec = p.title.toLowerCase().includes('physician') || p.title.toLowerCase().includes('md');
      else if (selectedSpecialty === 'physio') matchesSpec = p.title.toLowerCase().includes('physio');
      else if (selectedSpecialty === 'lab')
        matchesSpec = p.title.toLowerCase().includes('lab') || p.title.toLowerCase().includes('phleb');

      const distVal = typeof p.distanceKm === 'number' ? p.distanceKm : 0;
      const matchesDist = distVal <= maxDistance;
      const matchesAvail = !onlyAvailable || (p.isAvailable && p.isDispatchEligible !== false);

      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.bio.toLowerCase().includes(q);

      return matchesSpec && matchesDist && matchesAvail && matchesQuery;
    });
  }, [sourceProviders, selectedSpecialty, maxDistance, onlyAvailable, searchQuery]);

  if (dbError || (!isLoadingDb && !isDbAvailable)) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-xl mx-auto bg-white border border-rose-200 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 font-heading">
            Database Connection Error / Service Unavailable
          </h2>
          <p className="text-xs text-slate-500">
            {dbError || 'Live MySQL provider and dispatch demand feeds are currently unreachable.'}
          </p>
          <button
            type="button"
            onClick={() => refreshData(true)}
            disabled={isLoadingDb}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingDb ? 'animate-spin' : ''}`} />
            <span>Retry Database Connection</span>
          </button>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER DEMAND MAP FOR PROVIDER ROLE
  // -------------------------------------------------------------
  if (activeRole === 'provider') {
    return (
      <div className={embedded ? 'text-slate-800' : 'min-h-screen bg-[#f6f8f7] py-5 sm:py-8 px-3.5 sm:px-6 lg:px-8 pb-28'}>
        <div className={embedded ? 'space-y-4' : 'max-w-7xl mx-auto space-y-5'}>
          {/* Header Banner */}
          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-200 mb-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Live GPS Demand Radar
              </span>
              <h1 className="text-xl sm:text-2xl font-extrabold font-heading text-slate-900">
                Live Patient Demand &amp; Surge Radar
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl">
                Real-time patient care dispatches within your 10 km service zone and outer surge clusters.
              </p>
            </div>

            <div className="flex items-center gap-2 self-start md:self-auto">
              <div className="px-4 py-2.5 bg-[#f6f8f7] border border-slate-200 rounded-xl">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Active Service Zone</span>
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{anchorLocalityLabel} (10 km)</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  resolveLiveLocation();
                  refreshData(true);
                  loadIncomingOffers();
                }}
                className="min-h-[46px] px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                title="Refresh GPS & Live Demand"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isResolvingLocation || isLoadingDb ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {/* RADAR MAP CANVAS */}
          <div className="relative rounded-3xl overflow-hidden bg-slate-900 text-white shadow-lg border border-slate-800 h-[360px] sm:h-[440px] flex items-center justify-center">
            <div className="absolute inset-0 bg-[radial-gradient(#14b8a6_1.5px,transparent_1.5px)] [background-size:28px_28px] opacity-20 pointer-events-none" />

            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-56 h-56 rounded-full border border-teal-500/25" />
              <div className="w-[360px] h-[360px] rounded-full border-2 border-dashed border-teal-400/45 flex items-start justify-center pt-2">
                <span className="bg-teal-950 text-teal-300 font-mono-num text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-teal-500/40">
                  10 km Service Radius
                </span>
              </div>
            </div>

            {/* CENTER PROVIDER LOCATION PIN */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-30 pointer-events-none">
              <div className="w-11 h-11 rounded-full bg-teal-600 border-2 border-white flex items-center justify-center shadow-xl">
                <Stethoscope className="w-5 h-5 text-white" />
              </div>
              <span className="bg-slate-950/90 text-teal-200 text-[10px] font-bold px-2.5 py-0.5 rounded-full mt-1.5 border border-teal-500/40 max-w-[180px] truncate">
                {anchorLocalityLabel}
              </span>
            </div>

            {/* INNER PATIENT DEMAND PINS (<= 10km) */}
            {innerDemandPoints.map((pt, idx) => {
              const pos = deriveRadarOffset(idx, anchorCoords, pt.lat, pt.lng, true);
              const isDirectOffer = incomingOfferByBookingId.has(pt.id);

              return (
                <button
                  type="button"
                  key={pt.id}
                  onClick={() => setSelectedDemandPoint(pt)}
                  style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
                  className="absolute inset-0 m-auto w-max h-max flex flex-col items-center cursor-pointer group z-20 transition-transform hover:scale-105"
                >
                  <div
                    className={`w-8 h-8 rounded-full border-2 border-white flex items-center justify-center shadow-lg ${
                      isDirectOffer ? 'bg-amber-500 group-hover:bg-amber-400' : 'bg-emerald-600 group-hover:bg-emerald-500'
                    }`}
                  >
                    <User className="w-4 h-4 text-white" />
                  </div>
                  <div className="bg-slate-950/95 px-2.5 py-1 rounded-xl border border-emerald-400/40 text-[10px] font-bold text-white shadow-lg mt-1 whitespace-nowrap">
                    <span className="text-emerald-300">{pt.patientName}</span>
                    {typeof pt.distanceKm === 'number' ? ` · ${pt.distanceKm}km` : ''}
                  </div>
                </button>
              );
            })}

            {/* OUTER SURGE HOTSPOTS */}
            {outerSurgeHotspots.map((spot, idx) => {
              const pos = deriveRadarOffset(idx, anchorCoords, spot.lat, spot.lng, false);

              return (
                <button
                  type="button"
                  key={spot.id}
                  onClick={() => setSelectedDemandPoint(spot)}
                  style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
                  className="absolute inset-0 m-auto w-max h-max flex flex-col items-center cursor-pointer group z-20 transition-transform hover:scale-105"
                >
                  <div className="flex items-center gap-1 bg-rose-600 text-white px-2.5 py-1 rounded-xl text-[10px] font-bold shadow-lg border border-rose-300">
                    <Zap className="w-3 h-3 text-amber-300 fill-amber-300 shrink-0" />
                    <span>{spot.areaName}</span>
                  </div>
                  <span className="bg-slate-950/90 text-rose-200 text-[9px] font-bold px-2 py-0.5 rounded-full mt-1 border border-rose-500/30 font-mono-num">
                    {typeof spot.distanceKm === 'number' ? `${spot.distanceKm} km` : 'Outer Zone'}
                  </span>
                </button>
              );
            })}

            {/* MAP OVERLAY LEGEND */}
            <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between pointer-events-none flex-wrap gap-2">
              <div className="pointer-events-auto bg-slate-950/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-[11px] font-semibold flex items-center gap-3">
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="font-mono-num">{innerDemandPoints.length}</span> In-Zone
                </span>
                <span className="text-slate-600">|</span>
                <span className="flex items-center gap-1.5 text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span className="font-mono-num">{outerSurgeHotspots.length}</span> Outer Surge
                </span>
              </div>

              {liveDemandPoints.length === 0 && (
                <div className="pointer-events-auto bg-slate-950/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-[11px] text-slate-300">
                  No active patient demand nearby right now
                </div>
              )}
            </div>

            {selectedDemandPoint && (
              <div className="absolute bottom-3.5 left-3.5 right-3.5 bg-white text-slate-900 p-3.5 rounded-2xl shadow-xl border border-slate-200 flex items-center justify-between gap-3 z-40">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold truncate">
                    {selectedDemandPoint.patientName} · {selectedDemandPoint.areaName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {selectedDemandPoint.requestedProcedure}
                    {typeof selectedDemandPoint.distanceKm === 'number'
                      ? ` · ${selectedDemandPoint.distanceKm} km`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {(() => {
                    const hasOffer = incomingOfferByBookingId.has(selectedDemandPoint.id);
                    const isBusy = respondingOfferId === selectedDemandPoint.id;
                    return (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAcceptDemandPoint(selectedDemandPoint)}
                        className={`min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60 ${
                          hasOffer
                            ? 'bg-[#084d3e] hover:bg-[#063f33] text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{hasOffer ? 'Accept Offer' : 'In Queue'}</span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setSelectedDemandPoint(null)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-slate-100 text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* DEMAND FILTER BUTTONS & ACTIVE DISPATCH GRID */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Active Patient Dispatch Feed</h3>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto max-w-full">
                {[
                  { id: 'all', label: 'All Points' },
                  { id: 'within_radius', label: 'Within 10km' },
                  { id: 'outer_surge', label: 'Outer Surge' },
                ].map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    onClick={() => setDemandFilter(f.id as any)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      demandFilter === f.id ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDemandPoints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-[#f6f8f7] py-10 px-4 text-center space-y-1.5">
                <MapPin className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-700">No active patient demand nearby right now</p>
                <p className="text-xs text-slate-500">
                  New home-care bookings in {anchorLocalityLabel} appear here automatically in real time.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {filteredDemandPoints.map((pt) => {
                  const hasOffer = incomingOfferByBookingId.has(pt.id);
                  const isBusy = respondingOfferId === pt.id;
                  return (
                    <div
                      key={pt.id}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between space-y-3 ${
                        pt.isWithinRadius
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : 'bg-rose-50/40 border-rose-200'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border truncate ${
                              pt.isWithinRadius
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                                : 'bg-rose-100 text-rose-900 border-rose-200'
                            }`}
                          >
                            {pt.isWithinRadius ? 'In Zone' : 'Surge'}
                          </span>
                          <span className="text-[10px] font-bold text-slate-600 font-mono-num shrink-0">
                            {typeof pt.distanceKm === 'number' ? `${pt.distanceKm} km` : 'Live Zone'}
                          </span>
                        </div>

                        <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">{pt.areaName}</h4>
                        <p className="text-[11px] font-semibold text-slate-700 truncate">{pt.patientName}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-1">{pt.requestedProcedure}</p>
                        <p className="text-[10px] text-slate-500 font-mono-num">ETA ~{pt.etaMinutes}m</p>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAcceptDemandPoint(pt)}
                        className={`w-full min-h-[42px] py-2 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-[0.97] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                          hasOffer
                            ? 'bg-[#084d3e] hover:bg-[#063f33] text-white'
                            : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{hasOffer ? 'Accept Offer' : 'In Dispatch Queue'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER PATIENT SEARCH FOR PATIENT / ADMIN ROLES
  // -------------------------------------------------------------
  const handleBookProvider = (prov: HealthcareProvider) => {
    let matchedSrv = services[0];
    if (prov.title.includes('Physician')) {
      matchedSrv = services.find((s) => s.category === 'doctor') || services[0];
    } else if (prov.title.includes('Physio')) {
      matchedSrv = services.find((s) => s.category === 'physiotherapy') || services[0];
    } else if (prov.title.includes('Lab') || prov.title.includes('Phleb')) {
      matchedSrv = services.find((s) => s.category === 'diagnostics') || services[0];
    } else {
      matchedSrv = services.find((s) => s.category === 'nursing') || services[0];
    }

    startBookingWithService(matchedSrv);
  };

  return (
    <div className="min-h-screen bg-[#f6f8f7] py-5 sm:py-8 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold text-[#084d3e] uppercase tracking-wider block mb-1">
              Live Geographic Dispatch
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold font-heading text-slate-900">
              Nearby Medical Providers
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-xl">
              Locate certified nurses and practitioners currently on duty near your doorstep.
            </p>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-2.5 bg-[#f6f8f7] rounded-xl border border-slate-200 text-xs text-slate-700 self-start md:self-auto max-w-full">
            <Navigation className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">
              <strong className="text-slate-900">{anchorLocalityLabel}</strong> ·{' '}
              <span className="font-mono-num">{maxDistance}km</span>
            </span>
          </div>
        </div>

        {/* Interactive Radar Map Preview */}
        <div className="relative rounded-3xl overflow-hidden bg-slate-900 text-white shadow-lg border border-slate-800 h-64 sm:h-80">
          <div className="absolute inset-0 bg-[radial-gradient(#0d9488_1px,transparent_1px)] [background-size:24px_24px] opacity-25" />

          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-44 h-44 rounded-full border border-teal-500/25" />
            <div className="w-80 h-80 rounded-full border border-teal-500/15" />
          </div>

          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="flex flex-col items-center">
              <div className="w-4 h-4 rounded-full bg-emerald-400 border-2 border-white shadow-lg" />
              <span className="mt-1 px-2 py-0.5 rounded-full bg-slate-950/90 text-[10px] font-bold text-emerald-300 border border-emerald-500/30 max-w-[180px] truncate">
                {anchorLocalityLabel}
              </span>
            </div>
          </div>

          {filteredProviders.map((p, idx) => {
            const angles = [45, 130, 220, 310, 85];
            const angle = angles[idx % angles.length];
            const dist = 52 + Math.min(p.distanceKm ?? 3, 12) * 14;
            const x = Math.cos((angle * Math.PI) / 180) * dist;
            const y = Math.sin((angle * Math.PI) / 180) * dist;

            return (
              <button
                type="button"
                key={p.id}
                onClick={() => setSelectedProviderForModal(p)}
                style={{ transform: `translate(${x}px, ${y}px)` }}
                className="absolute inset-0 m-auto w-max h-max flex flex-col items-center cursor-pointer group z-20 transition-transform hover:scale-105"
              >
                <div className="relative">
                  <img
                    src={p.avatar || CARE_IMAGE_ASSETS.vitalsCheckup}
                    alt={p.name}
                    className="w-9 h-9 rounded-full object-cover border-2 border-teal-400 shadow-lg"
                  />
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${
                      p.isAvailable ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                </div>
                <div className="bg-slate-950/90 px-2 py-0.5 rounded-lg border border-teal-500/30 text-[10px] font-bold text-white shadow-md mt-1 whitespace-nowrap">
                  {p.name.split(',')[0]} • {p.etaMinutes}m
                </div>
              </button>
            );
          })}

          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between pointer-events-none gap-2">
            <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-xs font-semibold flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="font-mono-num">{filteredProviders.length}</span> active within {maxDistance}km
            </div>

            <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-xs text-slate-300 hidden sm:flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-teal-400" />
              <span>Avg arrival: 18–25 mins</span>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-2xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search provider name or specialty..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 no-scrollbar">
            {specialties.map((spec) => (
              <button
                type="button"
                key={spec.id}
                onClick={() => setSelectedSpecialty(spec.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedSpecialty === spec.id
                    ? 'bg-[#084d3e] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {spec.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-4 pt-1 lg:pt-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Radius:</span>
              <input
                type="range"
                min={2}
                max={20}
                value={maxDistance}
                onChange={(e) => setMaxDistance(Number(e.target.value))}
                className="w-24 accent-teal-700 cursor-pointer"
              />
              <span className="font-bold text-slate-900 font-mono-num w-9">{maxDistance}km</span>
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 min-h-[38px]">
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
                className="w-4 h-4 rounded text-teal-700 focus:ring-teal-600 accent-teal-700"
              />
              <span>Online</span>
            </label>
          </div>
        </div>

        {/* Provider Directory Grid */}
        {filteredProviders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center space-y-2">
            <Stethoscope className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-800">No verified providers found nearby right now</p>
            <p className="text-xs text-slate-500">
              Try expanding your search radius beyond {maxDistance} km or clearing the availability filter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
            {filteredProviders.map((prov) => (
              <div
                key={prov.id}
                onClick={() => setSelectedProviderForModal(prov)}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-md transition-all duration-200 ease-out flex flex-col justify-between overflow-hidden cursor-pointer group"
              >
                <div>
                  <div className="relative">
                    <MediaThumb
                      src={prov.avatar || CARE_IMAGE_ASSETS.vitalsCheckup}
                      alt={prov.name}
                      aspectClass="aspect-[4/3]"
                      className="w-full"
                    />
                    <span
                      className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg text-[10px] font-bold shadow-2xs ${
                        prov.isAvailable
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800/85 text-slate-100'
                      }`}
                    >
                      {prov.isAvailable ? 'Online' : 'Busy'}
                    </span>
                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-white/95 text-slate-900 text-[10px] font-bold font-mono-num shadow-2xs">
                      ★ {prov.rating ?? '—'}
                    </span>
                  </div>

                  <div className="p-3 sm:p-4 space-y-1.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <h3 className="font-extrabold text-slate-900 text-xs sm:text-sm truncate">{prov.name}</h3>
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    </div>
                    <p className="text-[11px] font-semibold text-teal-800 truncate">{prov.title}</p>

                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 font-mono-num">
                      <span className="text-slate-500">ETA {prov.etaMinutes}m</span>
                      <span className="font-extrabold text-slate-900">₹{prov.hourlyRate}/hr</span>
                    </div>
                  </div>
                </div>

                <div className="px-3 pb-3 sm:px-4 sm:pb-4">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleBookProvider(prov);
                    }}
                    className="w-full min-h-[42px] py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Book {prov.name.split(' ')[0]}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Selected Provider Quick Modal */}
      {selectedProviderForModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="relative">
              <MediaThumb
                src={selectedProviderForModal.avatar || CARE_IMAGE_ASSETS.vitalsCheckup}
                alt={selectedProviderForModal.name}
                aspectClass="aspect-[16/9]"
                className="w-full"
              />
              <button
                type="button"
                onClick={() => setSelectedProviderForModal(null)}
                className="absolute top-3 right-3 min-w-[38px] min-h-[38px] rounded-xl bg-white/90 text-slate-800 flex items-center justify-center shadow-sm cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-slate-900">{selectedProviderForModal.name}</h3>
                  <span className="text-xs font-bold font-mono-num text-amber-600">
                    ★ {selectedProviderForModal.rating ?? '—'}
                  </span>
                </div>
                <p className="text-xs font-semibold text-teal-800 mt-0.5">{selectedProviderForModal.title}</p>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{selectedProviderForModal.bio}</p>
              <div className="grid grid-cols-2 gap-2.5 text-xs pt-1">
                <div className="p-2.5 rounded-xl bg-[#f6f8f7] border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Arrival ETA</span>
                  <strong className="font-mono-num text-slate-900">{selectedProviderForModal.etaMinutes} mins</strong>
                </div>
                <div className="p-2.5 rounded-xl bg-[#f6f8f7] border border-slate-200/70">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Visit Rate</span>
                  <strong className="font-mono-num text-slate-900">₹{selectedProviderForModal.hourlyRate}/hr</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const target = selectedProviderForModal;
                  setSelectedProviderForModal(null);
                  handleBookProvider(target);
                }}
                className="w-full min-h-[46px] py-3 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-xl text-xs font-bold cursor-pointer active:scale-[0.98]"
              >
                Book Visit with {selectedProviderForModal.name.split(' ')[0]}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
