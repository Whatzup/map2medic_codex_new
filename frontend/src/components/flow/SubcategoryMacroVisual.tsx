import React from 'react';
import { MediaThumb } from './MedicalIllustrations';
import {
  resolveSubcategoryVisual,
  SubcategorySvgVariant,
} from '../../data/mediaAssets';

interface SubcategoryMacroVisualProps {
  serviceId?: string | null;
  category?: string | null;
  title?: string | null;
  className?: string;
  priority?: boolean;
}

const MacroSvgBackdrop: React.FC<{
  variant: SubcategorySvgVariant;
  className?: string;
}> = ({ variant, className = '' }) => {
  switch (variant) {
    case 'ryles_tube':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          <path d="M0 124 Q100 105 200 128 L200 200 L0 200 Z" fill="#d1fae5" />
          {/* 50mL Enteral Feeding Syringe */}
          <g transform="rotate(-24 92 94)">
            <rect x="34" y="76" width="88" height="36" rx="7" fill="#ffffff" stroke="#084d3e" strokeWidth="3.5" />
            <rect x="40" y="81" width="44" height="26" rx="3" fill="#fef3c7" />
            {[50, 62, 74, 86, 98, 110].map((x) => (
              <line key={x} x1={x} y1="76" x2={x} y2="85" stroke="#0f766e" strokeWidth="2" />
            ))}
            <rect x="10" y="88" width="24" height="12" rx="3" fill="#0d9488" />
            <rect x="122" y="86" width="20" height="16" rx="4" fill="#14b8a6" />
          </g>
          {/* Graduated Nasal Feeding Tube curving out */}
          <path
            d="M138 74 C162 66, 178 96, 166 132 C158 156, 122 162, 82 158"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M138 74 C162 66, 178 96, 166 132 C158 156, 122 162, 82 158"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.55"
            strokeWidth="3"
            strokeDasharray="6 6"
          />
        </svg>
      );

    case 'suction':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#f0fdfa" />
          {/* Vacuum Suction Pressure Gauge */}
          <circle cx="66" cy="70" r="40" fill="#ffffff" stroke="#084d3e" strokeWidth="5" />
          <circle cx="66" cy="70" r="30" fill="#ecfdf5" />
          <path d="M44 82 A26 26 0 1 1 88 82" fill="none" stroke="#14b8a6" strokeWidth="5" strokeLinecap="round" />
          <line x1="66" y1="70" x2="84" y2="54" stroke="#e11d48" strokeWidth="4" strokeLinecap="round" />
          <circle cx="66" cy="70" r="5" fill="#084d3e" />
          {/* Curved Yankauer Suction Tip & Clear Tubing */}
          <path d="M74 108 C80 144, 108 156, 134 138 L166 112" fill="none" stroke="#99f6e4" strokeWidth="10" strokeLinecap="round" />
          <path d="M134 138 L166 112" stroke="#0284c7" strokeOpacity="0.45" strokeWidth="12" strokeLinecap="round" />
          <circle cx="170" cy="108" r="7" fill="#e0f2fe" stroke="#0284c7" strokeWidth="3" />
          <text x="66" y="100" textAnchor="middle" fontSize="9" fontWeight="800" fill="#064e3b" fontFamily="monospace">
            mmHg
          </text>
        </svg>
      );

    case 'bedsore_pad':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* Quilted Pressure-Relief Hydrocolloid Foam Pad */}
          <rect x="28" y="38" width="144" height="124" rx="26" fill="#ffffff" stroke="#0d9488" strokeWidth="4" />
          <rect x="44" y="54" width="112" height="92" rx="18" fill="#fef3c7" stroke="#f59e0b" strokeOpacity="0.45" strokeWidth="2.5" />
          {[70, 100, 130].map((x) =>
            [74, 100, 126].map((y) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="6" fill="#fde68a" stroke="#f59e0b" strokeOpacity="0.4" strokeWidth="1.5" />
            ))
          )}
          {/* Protective barrier shield badge */}
          <circle cx="148" cy="144" r="24" fill="#084d3e" />
          <path d="M148 130 L160 136 V146 C160 153 148 159 148 159 C148 159 136 153 136 146 V136 Z" fill="#34d399" />
        </svg>
      );

    case 'medication_doses':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* AM / PM Daily Pill Organizer Tray */}
          <rect x="24" y="48" width="152" height="104" rx="18" fill="#ffffff" stroke="#084d3e" strokeWidth="4" />
          <line x1="24" y1="100" x2="176" y2="100" stroke="#cbd5e1" strokeWidth="3" />
          <line x1="75" y1="48" x2="75" y2="152" stroke="#cbd5e1" strokeWidth="3" />
          <line x1="125" y1="48" x2="125" y2="152" stroke="#cbd5e1" strokeWidth="3" />
          {/* Capsules inside compartments */}
          <ellipse cx="50" cy="74" rx="10" ry="13" fill="#0d9488" transform="rotate(25 50 74)" />
          <circle cx="100" cy="74" r="10" fill="#f59e0b" />
          <ellipse cx="150" cy="74" rx="10" ry="13" fill="#10b981" transform="rotate(-20 150 74)" />
          <circle cx="50" cy="126" r="10" fill="#3b82f6" />
          <ellipse cx="100" cy="126" rx="10" ry="13" fill="#084d3e" transform="rotate(15 100 126)" />
          <circle cx="150" cy="126" r="10" fill="#ec4899" />
          <rect x="64" y="24" width="72" height="22" rx="11" fill="#084d3e" />
          <text x="100" y="39" textAnchor="middle" fontSize="10" fontWeight="800" fill="#ffffff" fontFamily="monospace">
            AM · PM
          </text>
        </svg>
      );

    case 'pharmacy_delivery':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#f0fdfa" />
          {/* Sealed Pharmacy Courier Kit Box */}
          <rect x="34" y="48" width="132" height="114" rx="18" fill="#ffffff" stroke="#084d3e" strokeWidth="4.5" />
          <rect x="34" y="48" width="132" height="36" rx="14" fill="#084d3e" />
          {/* Tamper-evident green Rx seal ribbon */}
          <rect x="86" y="48" width="28" height="114" fill="#d1fae5" stroke="#059669" strokeWidth="2.5" />
          <circle cx="100" cy="116" r="24" fill="#059669" />
          <path d="M100 104 V128 M88 116 H112" stroke="#ffffff" strokeWidth="5.5" strokeLinecap="round" />
          <text x="100" y="70" textAnchor="middle" fontSize="13" fontWeight="800" fill="#ffffff" fontFamily="sans-serif">
            Rx KIT
          </text>
        </svg>
      );

    case 'nurse_shift':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* Nursing Shift Observation Chart Clipboard */}
          <rect x="38" y="32" width="112" height="142" rx="14" fill="#ffffff" stroke="#084d3e" strokeWidth="4" />
          <rect x="70" y="22" width="48" height="20" rx="7" fill="#0f766e" />
          {/* Chart ECG & Hourly Checkboxes */}
          <path d="M52 72 H70 L78 58 L86 84 L94 64 L102 72 H136" fill="none" stroke="#059669" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="52" y1="106" x2="112" y2="106" stroke="#cbd5e1" strokeWidth="5" strokeLinecap="round" />
          <line x1="52" y1="126" x2="104" y2="126" stroke="#cbd5e1" strokeWidth="5" strokeLinecap="round" />
          <line x1="52" y1="146" x2="96" y2="146" stroke="#cbd5e1" strokeWidth="5" strokeLinecap="round" />
          {/* 24h Nurse Watch Dial */}
          <circle cx="146" cy="138" r="32" fill="#084d3e" stroke="#ffffff" strokeWidth="4" />
          <path d="M146 122 V138 L158 146" fill="none" stroke="#34d399" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );

    case 'hygiene_care':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#f0fdfa" />
          {/* Folded Sterile Cotton Towels Stack */}
          <rect x="30" y="114" width="112" height="30" rx="12" fill="#ffffff" stroke="#99f6e4" strokeWidth="3" />
          <rect x="34" y="86" width="104" height="30" rx="12" fill="#e6f4f1" stroke="#5eead4" strokeWidth="3" />
          <rect x="38" y="60" width="96" height="28" rx="12" fill="#ffffff" stroke="#14b8a6" strokeWidth="3" />
          {/* Gentle Antiseptic Dispenser Pump Bottle */}
          <rect x="122" y="72" width="52" height="86" rx="14" fill="#0d9488" stroke="#084d3e" strokeWidth="3.5" />
          <rect x="138" y="54" width="20" height="18" rx="4" fill="#ffffff" stroke="#084d3e" strokeWidth="3" />
          <path d="M148 54 V42 H166" fill="none" stroke="#084d3e" strokeWidth="4.5" strokeLinecap="round" />
          <circle cx="148" cy="116" r="12" fill="#ffffff" fillOpacity="0.25" />
          <path d="M148 109 V123 M141 116 H155" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );

    case 'meal_feeding':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#fefce8" />
          {/* Warm Clinical Nutrition Bowl */}
          <ellipse cx="94" cy="108" rx="58" ry="22" fill="#ffffff" stroke="#084d3e" strokeWidth="4" />
          <path d="M36 108 C38 154, 150 154, 152 108 Z" fill="#0d9488" stroke="#084d3e" strokeWidth="4" />
          <ellipse cx="94" cy="108" rx="44" ry="13" fill="#fde68a" />
          {/* Ergonomic Assisted Spoon */}
          <path d="M112 106 L160 44" stroke="#64748b" strokeWidth="7" strokeLinecap="round" />
          <ellipse cx="106" cy="108" rx="12" ry="7" fill="#cbd5e1" transform="rotate(-35 106 108)" />
          {/* Warm steam lines */}
          <path d="M74 74 Q80 62 74 50 M96 70 Q102 58 96 46 M116 74 Q122 62 116 50" fill="none" stroke="#059669" strokeOpacity="0.45" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );

    case 'assisted_walk':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* Brushed Aluminum Medical Walker Frame & Soft Foam Grips */}
          <path d="M46 172 L60 66 C62 52 72 46 86 46 H114 C128 46 138 52 140 66 L154 172" fill="none" stroke="#475569" strokeWidth="10" strokeLinecap="round" />
          <line x1="56" y1="106" x2="144" y2="106" stroke="#64748b" strokeWidth="8" strokeLinecap="round" />
          {/* Ergonomic Teal Foam Hand Grips */}
          <rect x="66" y="40" width="28" height="14" rx="7" fill="#084d3e" />
          <rect x="106" y="40" width="28" height="14" rx="7" fill="#084d3e" />
          {/* Padded Support Gait Belt Strap */}
          <path d="M36 134 C76 148, 124 148, 164 134" fill="none" stroke="#10b981" strokeWidth="14" strokeLinecap="round" />
          <rect x="88" y="136" width="24" height="18" rx="4" fill="#064e3b" />
        </svg>
      );

    case 'newborn_care':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#f0fdfa" />
          {/* Soft Pastel Mint & Cream Swaddle Cocoon */}
          <ellipse cx="96" cy="116" rx="52" ry="44" fill="#99f6e4" stroke="#0d9488" strokeWidth="3.5" />
          <path d="M52 104 Q96 134 140 104" fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
          <circle cx="96" cy="76" r="24" fill="#fde6d2" stroke="#5eead4" strokeWidth="3" />
          {/* Gentle Digital Forehead Thermometer */}
          <g transform="rotate(28 148 76)">
            <rect x="136" y="44" width="24" height="68" rx="12" fill="#ffffff" stroke="#084d3e" strokeWidth="3.5" />
            <rect x="141" y="54" width="14" height="22" rx="4" fill="#d1fae5" />
            <circle cx="148" cy="92" r="5" fill="#10b981" />
          </g>
        </svg>
      );

    case 'pain_relief':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* TENS Electrotherapy Relief Pads + Therapeutic Pulse Rings */}
          <rect x="34" y="44" width="60" height="72" rx="14" fill="#ffffff" stroke="#0d9488" strokeWidth="4" />
          <circle cx="64" cy="80" r="10" fill="#084d3e" />
          <rect x="106" y="84" width="60" height="72" rx="14" fill="#ffffff" stroke="#0d9488" strokeWidth="4" />
          <circle cx="136" cy="120" r="10" fill="#084d3e" />
          {/* Connecting Lead Wires */}
          <path d="M64 44 C64 20, 136 20, 136 84" fill="none" stroke="#0f766e" strokeWidth="4" strokeDasharray="6 4" />
          {/* Soothing Therapeutic Pulse Arcs */}
          <circle cx="64" cy="80" r="24" fill="none" stroke="#10b981" strokeOpacity="0.45" strokeWidth="3" />
          <circle cx="136" cy="120" r="24" fill="none" stroke="#10b981" strokeOpacity="0.45" strokeWidth="3" />
        </svg>
      );

    case 'scan':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#e2f2ee" />
          <rect x="30" y="24" width="140" height="152" rx="14" fill="#0f172a" stroke="#14b8a6" strokeWidth="4" />
          <path d="M100 48 V152" stroke="#94a3b8" strokeWidth="5" strokeLinecap="round" />
          {[62, 80, 98, 116, 134].map((y) => (
            <g key={y}>
              <path d={`M96 ${y} C74 ${y}, 58 ${y + 8}, 54 ${y + 14}`} fill="none" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
              <path d={`M104 ${y} C126 ${y}, 142 ${y + 8}, 146 ${y + 14}`} fill="none" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
            </g>
          ))}
          <line x1="42" y1="100" x2="158" y2="100" stroke="#34d399" strokeWidth="2.5" strokeDasharray="5 4" />
        </svg>
      );

    case 'ambulance':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          <rect x="28" y="42" width="144" height="116" rx="18" fill="#ffffff" stroke="#084d3e" strokeWidth="4" />
          <rect x="28" y="42" width="144" height="32" rx="12" fill="#084d3e" />
          <path
            d="M44 114 H76 L88 92 L102 138 L116 100 L126 114 H158"
            fill="none"
            stroke="#e11d48"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="146" cy="58" r="8" fill="#fb7185" />
          <path d="M56 58 h20 M66 48 v20" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );

    case 'diet_consult':
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <rect width="200" height="200" fill="#ecfdf5" />
          {/* Balanced Clinical Nutrition Wheel Plate */}
          <circle cx="100" cy="100" r="62" fill="#ffffff" stroke="#084d3e" strokeWidth="4.5" />
          <path d="M100 100 L100 48 A52 52 0 0 1 152 100 Z" fill="#10b981" />
          <path d="M100 100 L152 100 A52 52 0 0 1 100 152 Z" fill="#34d399" />
          <path d="M100 100 L100 152 A52 52 0 0 1 48 100 Z" fill="#fbbf24" />
          <path d="M100 100 L48 100 A52 52 0 0 1 100 48 Z" fill="#0d9488" />
          <circle cx="100" cy="100" r="18" fill="#ffffff" stroke="#084d3e" strokeWidth="3" />
          <text x="100" y="104" textAnchor="middle" fontSize="10" fontWeight="800" fill="#064e3b" fontFamily="monospace">
            KCAL
          </text>
        </svg>
      );

    case 'elder_care':
    default:
      return (
        <svg viewBox="0 0 200 200" className={`w-full h-full object-cover ${className}`} aria-hidden="true">
          <defs>
            <linearGradient id="eldBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ecfdf5" />
              <stop offset="100%" stopColor="#d1fae5" />
            </linearGradient>
          </defs>
          <rect width="200" height="200" fill="url(#eldBg)" />
          <path d="M16 146 C44 128, 86 114, 132 108 L184 146 L140 190 L22 184 Z" fill="#f1c7a7" />
          <path d="M72 52 C88 46, 128 52, 152 72 C164 82, 156 108, 132 108 L86 102 C68 96, 60 66, 72 52 Z" fill="#93c5fd" />
          <rect x="86" y="114" width="28" height="34" rx="7" fill="#084d3e" transform="rotate(-12 100 131)" />
          <circle cx="100" cy="131" r="7" fill="#34d399" />
        </svg>
      );
  }
};

export const SubcategoryMacroVisual: React.FC<SubcategoryMacroVisualProps> = ({
  serviceId,
  category,
  title,
  className = '',
  priority = false,
}) => {
  const visual = resolveSubcategoryVisual(serviceId, category, title);

  if (visual.kind === 'image') {
    return (
      <MediaThumb
        src={visual.src}
        alt={visual.alt}
        priority={priority}
        className={`w-full h-full ${className}`}
        fallbackGradient={visual.fallbackGradient}
      />
    );
  }

  return <MacroSvgBackdrop variant={visual.variant} className={className} />;
};
