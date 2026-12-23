export type SubcategorySvgVariant =
  | 'ryles_tube'
  | 'suction'
  | 'elder_care'
  | 'medication_doses'
  | 'hygiene_care'
  | 'nurse_shift'
  | 'bedsore_pad'
  | 'meal_feeding'
  | 'assisted_walk'
  | 'newborn_care'
  | 'pain_relief'
  | 'scan'
  | 'pharmacy_delivery'
  | 'ambulance'
  | 'diet_consult';

export type SubcategoryVisualSpec =
  | {
      kind: 'image';
      src: string;
      alt: string;
      fallbackGradient: string;
    }
  | {
      kind: 'svg';
      variant: SubcategorySvgVariant;
      alt: string;
    };

/**
 * Local tight close-up macro photography under frontend/public/assets/services/.
 * Each image isolates the distinct clinical procedure and tools without room backgrounds.
 */
export const SUBCATEGORY_MEDIA_ASSETS = {
  injectionSyringe: '/assets/services/injection_syringe_macro.jpg',
  ivDripSaline: '/assets/services/iv_drip_saline_macro.jpg',
  woundStitches: '/assets/services/wound_stitches_macro.jpg',
  catheterCare: '/assets/services/catheter_care_macro.jpg',
  nebulizerMask: '/assets/services/nebulizer_oxygen_macro.jpg',
  oxygenFlowmeter: '/assets/services/oxygen_flowmeter_macro.jpg',
  vitalsBp: '/assets/services/vitals_bp_macro.jpg',
  bloodSample: '/assets/services/blood_sample_macro.jpg',
  physioMobility: '/assets/services/physio_mobility_macro.jpg',
  teleconsultTablet: '/assets/services/teleconsult_stethoscope_macro.jpg',
} as const;

export function resolveSubcategoryVisual(
  serviceId?: string | null,
  category?: string | null,
  title?: string | null
): SubcategoryVisualSpec {
  const id = (serviceId || '').toLowerCase();
  const cat = (category || '').toLowerCase();
  const label = (title || '').toLowerCase();

  // Distinct Theme 1 — Injection (Syringe drawing clear medication from glass ampoule/vial)
  if (
    id.includes('injection') ||
    id === 'srv-im' ||
    id.includes('vac') ||
    label.includes('injection') ||
    label.includes('vaccin') ||
    label.includes('im ')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.injectionSyringe,
      alt: 'Close-up of gloved nurse hands drawing medication from a glass ampoule with a sterile syringe',
      fallbackGradient: 'from-amber-50 to-slate-100',
    };
  }

  // Distinct Theme 2 — IV Drips Setup (Hanging 0.9% NaCl saline pouch, drip chamber droplets & tubing)
  if (
    id.includes('iv-drip') ||
    id.includes('iv_drip') ||
    label.includes('iv drip') ||
    label.includes('drip setup') ||
    label.includes('saline') ||
    label.includes('infusion')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.ivDripSaline,
      alt: 'Close-up of hanging clear IV saline pouch with droplets inside transparent drip chamber',
      fallbackGradient: 'from-emerald-50 to-teal-100',
    };
  }

  // Bedsore / Pressure Ulcer Care (distinct from forearm stitches & sutures)
  if (id.includes('bedsore') || label.includes('bed sore') || label.includes('bedsore')) {
    return {
      kind: 'svg',
      variant: 'bedsore_pad',
      alt: 'Close-up of sterile hydrocolloid pressure-relief dressing pad and barrier care',
    };
  }

  // Stitches, Wound Dressing & Post-Surgery Wound Recovery
  if (
    cat === 'wound' ||
    id.includes('wound') ||
    id.includes('dressing') ||
    id.includes('postsurgery') ||
    label.includes('stitch') ||
    label.includes('suture') ||
    label.includes('dressing') ||
    label.includes('wound') ||
    label.includes('post-surgery') ||
    label.includes('debridement')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.woundStitches,
      alt: 'Close-up of gloved hands applying sterile gauze and forceps to surgical stitches',
      fallbackGradient: 'from-emerald-50 to-teal-100',
    };
  }

  // Urine Pipe / Foley Catheter Fixation
  if (id.includes('catheter') || label.includes('catheter') || label.includes('urine pipe')) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.catheterCare,
      alt: 'Close-up of gloved hands securing a sterile silicone Foley catheter valve',
      fallbackGradient: 'from-teal-50 to-cyan-100',
    };
  }

  // Nose Feeding Pipe (Ryles Tube — distinct enteral syringe + nasal tube macro)
  if (id.includes('ryles') || label.includes('feeding pipe') || label.includes('ryles')) {
    return {
      kind: 'svg',
      variant: 'ryles_tube',
      alt: 'Close-up of sterile enteral feeding syringe and nasal feeding tube markings',
    };
  }

  // Steam / Nebulizer Setup (Transparent nebulizer mask + cool mist)
  if (id.includes('nebul') || label.includes('nebuliz') || label.includes('steam')) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.nebulizerMask,
      alt: 'Close-up of clear respiratory nebulizer mask releasing fine mist',
      fallbackGradient: 'from-sky-50 to-emerald-100',
    };
  }

  // Oxygen Machine Setup (Oxygen flowmeter dial + bubbling humidifier bottle)
  if (id.includes('oxygen') || label.includes('oxygen machine')) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.oxygenFlowmeter,
      alt: 'Close-up of precision oxygen LPM flowmeter gauge and humidifier bottle',
      fallbackGradient: 'from-cyan-50 to-teal-100',
    };
  }

  // Throat Clearing / Airway Suctioning (distinct suction tip & vacuum gauge)
  if (id.includes('suction') || label.includes('throat clearing') || label.includes('suction')) {
    return {
      kind: 'svg',
      variant: 'suction',
      alt: 'Close-up of sterile Yankauer airway suction tip and vacuum pressure gauge',
    };
  }

  // Blood Sample Collection (Butterfly needle & vacutainer blood tube)
  if (
    id.includes('sample') ||
    id.includes('blood') ||
    label.includes('sample collection') ||
    label.includes('blood') ||
    label.includes('phlebotomy')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.bloodSample,
      alt: 'Close-up of gloved hands drawing a venous blood sample into a vacutainer tube',
      fallbackGradient: 'from-cyan-50 to-teal-100',
    };
  }

  // BP, Sugar & Oxygen Checkup (Digital BP arm cuff + SpO2 + glucometer)
  if (
    cat === 'vitals' ||
    id.includes('vital') ||
    label.includes('bp,') ||
    label.includes('sugar') ||
    label.includes('vital')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.vitalsBp,
      alt: 'Close-up of digital BP cuff 120/80, pulse oximeter 98%, and glucometer on arm',
      fallbackGradient: 'from-teal-50 to-emerald-100',
    };
  }

  // Physiotherapy at Home (Therapist hands guiding knee mobilization with resistance band)
  if (id.includes('physio') || label.includes('physiotherapy')) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.physioMobility,
      alt: 'Close-up of physiotherapist hands guiding knee joint flexion with therapy band',
      fallbackGradient: 'from-emerald-50 to-teal-100',
    };
  }

  // Pain Relief Assistance (distinct TENS electrotherapy pads & thermal compress)
  if (id.includes('pain') || label.includes('pain relief')) {
    return {
      kind: 'svg',
      variant: 'pain_relief',
      alt: 'Close-up of targeted TENS electrotherapy relief pads and therapeutic pulse gel pack',
    };
  }

  // Video Call Doctor & Doctor Appointment (Stethoscope + telehealth consultation tablet)
  if (
    id.includes('doctor') ||
    id.includes('followup') ||
    label.includes('video call doctor') ||
    label.includes('doctor appointment')
  ) {
    return {
      kind: 'image',
      src: SUBCATEGORY_MEDIA_ASSETS.teleconsultTablet,
      alt: 'Close-up of clinical stethoscope resting over telehealth consultation tablet',
      fallbackGradient: 'from-teal-50 to-emerald-100',
    };
  }

  // Emergency Ambulance
  if (id.includes('ambulance') || label.includes('ambulance')) {
    return {
      kind: 'svg',
      variant: 'ambulance',
      alt: 'Close-up of emergency response kit, cardiac ECG waveform, and priority cross',
    };
  }

  // Custom Diet Consult
  if (id.includes('diet') || label.includes('diet')) {
    return {
      kind: 'svg',
      variant: 'diet_consult',
      alt: 'Close-up of clinical nutrition macro wheel, measuring tape, and dietary target chart',
    };
  }

  // Book Scan (X-Ray/MRI)
  if (id.includes('lab-test') || label.includes('scan') || label.includes('x-ray') || label.includes('mri')) {
    return {
      kind: 'svg',
      variant: 'scan',
      alt: 'Close-up of radiograph diagnostic X-ray film and laser alignment line',
    };
  }

  // Medicine & Equipment Delivery (distinct sealed Rx courier kit box)
  if (id.includes('medicine-pickup') || label.includes('delivery') || label.includes('equipment')) {
    return {
      kind: 'svg',
      variant: 'pharmacy_delivery',
      alt: 'Close-up of sealed green pharmacy dispatch box with Rx prescription seal',
    };
  }

  // Timely Medicine (distinct AM/PM daily pill organizer & blister capsules)
  if (id.includes('medication') || label.includes('timely medicine') || label.includes('medicine')) {
    return {
      kind: 'svg',
      variant: 'medication_doses',
      alt: 'Close-up of daily AM/PM pill organizer tray and timed dose capsules',
    };
  }

  // 12hr / 24hr Nurse Shift Observation
  if (id.includes('bedside-observation') || label.includes('12hr') || label.includes('24hr nurse')) {
    return {
      kind: 'svg',
      variant: 'nurse_shift',
      alt: 'Close-up of nursing shift clipboard chart, 24-hour clock dial, and stethoscope',
    };
  }

  // Grooming & Diaper Care
  if (id.includes('hygiene') || label.includes('grooming') || label.includes('diaper')) {
    return {
      kind: 'svg',
      variant: 'hygiene_care',
      alt: 'Close-up of folded sterile cotton towels, mild antiseptic cleanser, and sponge',
    };
  }

  // Meal Feeding
  if (id.includes('feeding-assistance') || label.includes('meal feeding')) {
    return {
      kind: 'svg',
      variant: 'meal_feeding',
      alt: 'Close-up of warm nutrition bowl, assisted-grip feeding spoon, and hydration cup',
    };
  }

  // Bed-to-Chair Walk
  if (id.includes('mobility') || label.includes('bed-to-chair') || label.includes('walk')) {
    return {
      kind: 'svg',
      variant: 'assisted_walk',
      alt: 'Close-up of padded transfer gait belt and silver medical walker grip',
    };
  }

  // Newborn & Mother Care
  if (id.includes('newborn') || label.includes('newborn') || label.includes('mother')) {
    return {
      kind: 'svg',
      variant: 'newborn_care',
      alt: 'Close-up of soft swaddle wrap, gentle infant forehead thermometer, and feeding bottle',
    };
  }

  // Senior Day Care & default attentive care
  return {
    kind: 'svg',
    variant: 'elder_care',
    alt: 'Close-up of supportive caregiver hands holding a senior wrist gently',
  };
}
