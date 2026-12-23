import React, { useState, useEffect, useRef } from 'react';

// ============================================================================
// 0. UNIVERSAL PROGRESSIVE MEDIA THUMBNAIL (SHIMMER + GRACEFUL SVG FALLBACK)
// ============================================================================

export interface MediaThumbProps {
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  aspectClass?: string;
  fallbackGradient?: string;
  fallbackIcon?: React.ReactNode;
  style?: React.CSSProperties;
  priority?: boolean;
}

export const MediaThumb: React.FC<MediaThumbProps> = ({
  src,
  alt,
  className = '',
  imgClassName = '',
  aspectClass = '',
  fallbackGradient = 'from-teal-50 to-emerald-100',
  fallbackIcon,
  style,
  priority = false,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(priority);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
    const el = imgRef.current;
    if (priority || (el && el.complete && el.naturalWidth > 0)) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src, priority]);

  return (
    <div
      style={style}
      className={`relative overflow-hidden bg-slate-100 select-none ${aspectClass} ${className}`}
    >
      {!priority && !loaded && !hasError && (
        <div className="absolute inset-0 skeleton-shimmer" aria-hidden="true" />
      )}
      {!hasError ? (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          fetchPriority={priority ? 'high' : 'auto'}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setHasError(true);
            setLoaded(true);
          }}
          className={`w-full h-full object-cover pointer-events-none ${
            priority
              ? 'opacity-100'
              : `transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`
          } ${imgClassName}`}
        />
      ) : (
        <div
          className={`w-full h-full bg-gradient-to-br ${fallbackGradient} flex items-center justify-center p-2`}
        >
          {fallbackIcon || (
            <svg
              className="w-7 h-7 text-teal-700/70"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          )}
        </div>
      )}
    </div>
  );
};

export const CARE_IMAGE_ASSETS = {
  nurseIv: '/assets/generated/nurse_iv_care.jpg',
  woundDressing: '/assets/generated/wound_dressing_care.jpg',
  vitalsCheckup: '/assets/generated/home_vitals_checkup.jpg',
  labDiagnostics: '/assets/generated/home_lab_diagnostics.jpg',
  physioRehab: '/assets/generated/home_physio_rehab.jpg',
  elderBedside: '/assets/generated/elder_bedside_care.jpg',
};

// ============================================================================
// 1. CATEGORY VISUAL TILES (BESPOKE 4:3 EDITORIAL PHOTOGRAPHY)
// ============================================================================

interface VisualProps {
  size?: number;
  className?: string;
  fullBleed?: boolean;
  priority?: boolean;
}

export const InjectionsCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.nurseIv}
    alt="Nurse Visits & Injections"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-emerald-50 to-teal-100"
  />
);

export const WoundCareCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.woundDressing}
    alt="Wound & Stitches Care"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-amber-50 to-orange-100"
  />
);

export const VitalsCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.vitalsCheckup}
    alt="Vitals & Checkups"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-sky-50 to-blue-100"
  />
);

export const LabTestsCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.labDiagnostics}
    alt="Lab Tests & Diagnostics"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-cyan-50 to-teal-100"
  />
);

export const PhysioCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.physioRehab}
    alt="Physiotherapy & Rehab"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-teal-50 to-emerald-100"
  />
);

export const ElderCareCategoryIcon: React.FC<VisualProps> = ({ size = 44, className = '', fullBleed = false, priority = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.elderBedside}
    alt="Elder Care & Attendants"
    priority={priority}
    style={fullBleed ? undefined : { width: size, height: size }}
    className={fullBleed ? `w-full h-full ${className}` : `rounded-xl ${className}`}
    fallbackGradient="from-amber-50 to-yellow-100"
  />
);

// ============================================================================
// 2. PROCEDURE ILLUSTRATIONS FOR SERVICE CARDS & DETAILS
// ============================================================================

export const InjectionProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.nurseIv}
    alt="Nurse Visit & Injection"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-emerald-50 to-teal-100"
  />
);

export const IVDripProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.nurseIv}
    alt="IV Drip Setup"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-sky-50 to-teal-100"
  />
);

export const VaccineProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.vitalsCheckup}
    alt="Vaccination & Home Checkup"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-amber-50 to-emerald-100"
  />
);

export const IMIProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.nurseIv}
    alt="IM / IV Dose"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-emerald-50 to-teal-100"
  />
);

export const BloodSampleIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.labDiagnostics}
    alt="Home Lab Diagnostics"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-cyan-50 to-sky-100"
  />
);

export const PhysioIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.physioRehab}
    alt="Physiotherapy & Recovery"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-teal-50 to-emerald-100"
  />
);

export const WoundCareProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.woundDressing}
    alt="Wound & Stitches Dressing"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-orange-50 to-amber-100"
  />
);

export const ElderCareProcedureIllustration: React.FC<VisualProps> = ({ size, className = '', fullBleed = false }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.elderBedside}
    alt="Elder Care & Attendant"
    style={!fullBleed && size ? { height: size } : undefined}
    className={`w-full ${fullBleed || !size ? 'h-full' : ''} rounded-xl ${className}`}
    fallbackGradient="from-amber-50 to-yellow-100"
  />
);

// ============================================================================
// 3. BACKGROUND DECORATOR WRAPPERS (SUBTLE GRADIENT SCRIMS)
// ============================================================================

export const BackgroundInjectionAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundIVDripAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundVaccineAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundWoundCareAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundVitalsAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundLabTestAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundPhysioAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

export const BackgroundElderCareAnimation: React.FC = () => (
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl select-none opacity-25">
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
  </div>
);

// ============================================================================
// 4. HERO EDITORIAL SPECIALIST IMAGERY
// ============================================================================

export const NurseDoctorIllustration: React.FC<{ size?: number; className?: string }> = ({ size = 120, className = '' }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.vitalsCheckup}
    alt="Verified Care Specialist"
    style={{ width: size, height: Math.round(size * 0.78) }}
    className={`rounded-2xl shadow-lg ring-1 ring-white/25 ${className}`}
    fallbackGradient="from-teal-700 to-emerald-900"
  />
);

export const ScooterSpecialistIllustration: React.FC<{ size?: number; className?: string }> = ({ size = 140, className = '' }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.nurseIv}
    alt="Specialist On The Way"
    style={{ width: size, height: Math.round(size * 0.75) }}
    className={`rounded-2xl shadow-lg ring-1 ring-white/25 ${className}`}
    fallbackGradient="from-emerald-700 to-teal-900"
  />
);

export const ServiceStartedHeroIllustration: React.FC<{ size?: number; className?: string }> = ({ size = 140, className = '' }) => (
  <MediaThumb
    src={CARE_IMAGE_ASSETS.elderBedside}
    alt="Bedside Care In Progress"
    style={{ width: size, height: Math.round(size * 0.78) }}
    className={`rounded-2xl shadow-lg ring-1 ring-white/25 ${className}`}
    fallbackGradient="from-teal-700 to-emerald-900"
  />
);
