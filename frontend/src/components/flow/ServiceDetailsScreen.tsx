import React, { useState } from 'react';
import {
  ChevronLeft,
  Share2,
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  Check,
  Plus,
  ArrowRight,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  PackageCheck
} from 'lucide-react';
import { FlowServiceItem } from '../../types/flowTypes';
import { HeaderBar } from './HeaderBar';
import {
  InjectionsCategoryIcon,
  WoundCareCategoryIcon,
  VitalsCategoryIcon,
  LabTestsCategoryIcon,
  PhysioCategoryIcon,
  ElderCareCategoryIcon
} from './MedicalIllustrations';

interface ServiceDetailsScreenProps {
  service: FlowServiceItem;
  onBack: () => void;
  onAddToCart: (service: FlowServiceItem) => void;
  onGoToCart: () => void;
  isInCart: boolean;
  deliveryAddress?: string;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
}

export const ServiceDetailsScreen: React.FC<ServiceDetailsScreenProps> = ({
  service,
  onBack,
  onAddToCart,
  onGoToCart,
  isInCart,
  deliveryAddress,
  onAddressClick,
  onCallSupportClick
}) => {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [addedJustNow, setAddedJustNow] = useState(false);

  const toggleFaq = (idx: number) => {
    setOpenFaqIndex(openFaqIndex === idx ? null : idx);
  };

  const handleAddClick = () => {
    onAddToCart(service);
    setAddedJustNow(true);
    setTimeout(() => setAddedJustNow(false), 2000);
  };

  const isRxRequired =
    service.category === 'injections' ||
    service.id.includes('inj') ||
    service.id.includes('iv') ||
    service.id.includes('wound') ||
    service.title.toLowerCase().includes('injection') ||
    service.title.toLowerCase().includes('drip') ||
    service.title.toLowerCase().includes('suture');

  const procedureSteps = (() => {
    switch (service.category) {
      case 'injections':
        return [
          { step: '1', title: 'Prescription & Drug Verification', desc: 'Nurse checks physician Rx, drug expiration, dosage, and allergy history.' },
          { step: '2', title: 'Vitals & Pre-Assessment', desc: 'Pre-injection blood pressure, pulse, and temperature checks recorded.' },
          { step: '3', title: 'Aseptic Site Prep', desc: 'Alcohol swab sterilization using single-touch sterile technique.' },
          { step: '4', title: 'Gentle Administration', desc: 'Single-use sterile syringe administration with minimal discomfort.' },
          { step: '5', title: '15-Min Observation & Disposal', desc: 'Post-dose monitoring and puncture-proof biohazard disposal.' }
        ];
      case 'wound':
        return [
          { step: '1', title: 'Wound Bed Assessment', desc: 'Clinical inspection of wound margins, depth, and healing progress.' },
          { step: '2', title: 'Sterile Saline Irrigation', desc: 'Gentle cleansing with warm sterile saline to remove debris.' },
          { step: '3', title: 'Aseptic Suture / Debridement', desc: 'Autoclaved forceps and surgical cutters used under sterile field.' },
          { step: '4', title: 'Antiseptic Barrier Dressing', desc: 'Application of non-adherent sterile dressing as ordered.' },
          { step: '5', title: 'Post-Care Advisory', desc: 'Dressing change schedule and warning signs shared with family.' }
        ];
      case 'vitals':
        return [
          { step: '1', title: 'Patient Resting Equilibrium', desc: 'Patient rests quietly for 5 minutes prior to baseline checks.' },
          { step: '2', title: 'Digital & Manual Dual BP', desc: 'Hospital-calibrated check for systolic and diastolic readings.' },
          { step: '3', title: 'Pulse Oximetry & Resp Rate', desc: 'Continuous SpO2 measurement with fingertip probe.' },
          { step: '4', title: 'Glucose & Temperature', desc: 'Sterile capillary glucose check and infrared thermometry.' },
          { step: '5', title: 'Digital Trend Sync', desc: 'Instant sync to Map2Medic patient records.' }
        ];
      case 'lab':
        return [
          { step: '1', title: 'Test Order & Fasting Check', desc: 'Phlebotomist verifies fasting state and barcoded kit.' },
          { step: '2', title: 'Vein Selection & Tourniquet', desc: 'Gentle palpation and brief tourniquet placement.' },
          { step: '3', title: 'Sterile Vacuum Phlebotomy', desc: 'Closed vacuum tube blood draw using sterile butterfly needle.' },
          { step: '4', title: 'Barcoding & Cold-Chain', desc: 'Immediate barcode labeling and temperature-controlled storage.' },
          { step: '5', title: 'Digital Lab Report', desc: 'Official accredited lab PDF report shared within 6 hours.' }
        ];
      case 'physio':
        return [
          { step: '1', title: 'Musculoskeletal Assessment', desc: 'Range of motion, joint stability, and pain index review.' },
          { step: '2', title: 'Therapeutic Warmup', desc: 'Gentle passive joint mobilization and muscle activation.' },
          { step: '3', title: 'Targeted Clinical Rehab', desc: 'Tailored resistance exercises and gait re-training.' },
          { step: '4', title: 'Pain Relief Therapy', desc: 'Portable TENS / IFT application for inflammation relief.' },
          { step: '5', title: 'Home Exercise Protocol', desc: 'Structured routine assigned between clinical sessions.' }
        ];
      default:
        return [
          { step: '1', title: 'Arrival & Sanitization', desc: 'Clinician sanitizes hands and dons disposable sterile gear.' },
          { step: '2', title: 'Comfort & Vitals Review', desc: 'Review of patient comfort and primary clinical goals.' },
          { step: '3', title: 'Procedure Execution', desc: 'Delivery of scheduled care following hospital SOPs.' },
          { step: '4', title: 'Post-Care Check', desc: 'Ensuring comfort, hydration, and safe resting posture.' },
          { step: '5', title: 'Digital Care Log', desc: 'Notes logged on Map2Medic portal for family review.' }
        ];
    }
  })();

  const kitInclusions = [
    'Single-use sealed medical sterile pack opened at bedside',
    'Medical-grade nitrile gloves & surgical mask',
    'Antiseptic chlorhexidine / alcohol prep wipes',
    'Sterile gauze swabs & hypoallergenic tape',
    'Calibrated digital diagnostic instruments',
    'Puncture-resistant biohazard disposal container'
  ];

  const safetyGuidelines = [
    'Keep valid doctor prescription and prescribed medication ready.',
    'Inform the specialist of any known drug allergies upon arrival.',
    'Ensure a well-lit, clean, ventilated room for the procedure.',
    'An adult family member is encouraged to be present.'
  ];

  const faqs = [
    {
      q: 'Do I need to buy syringes or dressings beforehand?',
      a: 'No. Our nurse arrives with a sealed sterile kit containing syringes, needles, swabs, and dressings. Only the prescribed medication ampoule is needed.'
    },
    {
      q: 'How are Map2Medic specialists verified?',
      a: 'Every clinician passes State Nursing Council license validation, background verification, 3+ years hospital tenure review, and aseptic certification.'
    },
    {
      q: 'What if I need to reschedule or cancel?',
      a: 'You can cancel directly from My Bookings at zero fee before the specialist is en route.'
    }
  ];

  const renderHeroImage = () => {
    const cat = (service.category || '').toLowerCase();
    const title = (service.title || '').toLowerCase();
    if (cat === 'wound' || title.includes('wound') || title.includes('dressing') || title.includes('stitches')) {
      return <WoundCareCategoryIcon fullBleed />;
    }
    if (cat === 'diagnostics_pharmacy' || cat === 'lab' || title.includes('lab') || title.includes('blood') || title.includes('medicine')) {
      return <LabTestsCategoryIcon fullBleed />;
    }
    if (cat === 'recovery_physio' || cat === 'physio' || title.includes('physio') || title.includes('rehab')) {
      return <PhysioCategoryIcon fullBleed />;
    }
    if (cat === 'daily_attendant' || cat === 'elder' || title.includes('elder') || title.includes('attendant')) {
      return <ElderCareCategoryIcon fullBleed />;
    }
    if (cat === 'emergency_consult' || cat === 'vitals') {
      return <VitalsCategoryIcon fullBleed />;
    }
    return <InjectionsCategoryIcon fullBleed />;
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left min-h-screen">
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      {/* Sub-navigation bar */}
      <div className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-5 py-2 flex items-center justify-between sticky top-[61px] z-20">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 text-xs font-bold text-slate-800 hover:text-teal-800 transition-colors min-h-[40px] cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
          </div>
          <span>Back to Services</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (navigator.share) {
              navigator.share({
                title: `${service.title} - Map2Medic`,
                text: `Book ${service.title} at home via Map2Medic.`,
                url: window.location.href,
              }).catch(() => {});
            }
          }}
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
          title="Share Service"
        >
          <Share2 className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-28 max-w-4xl mx-auto w-full">
        {/* Image-Driven Hero Card */}
        <div className="rounded-3xl overflow-hidden bg-white border border-slate-200/80 shadow-sm">
          <div className="relative aspect-[16/9] sm:aspect-[21/9] w-full overflow-hidden bg-slate-100">
            {renderHeroImage()}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-end justify-between gap-3 text-white">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block mb-0.5">
                  {service.duration || '20–30 mins'} • Sterile Home Visit
                </span>
                <h1 className="text-lg sm:text-2xl font-bold leading-tight truncate">
                  {service.title}
                </h1>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono-num text-xl sm:text-2xl font-bold text-white">₹{service.price}</div>
                <span className="text-[11px] text-slate-300">per {service.unit}</span>
              </div>
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3 bg-white">
            <p className="text-xs text-slate-600 leading-relaxed flex-1">
              {service.description || service.subtitle || 'Administered by state-registered nurses using hospital-standard aseptic protocols.'}
            </p>
          </div>
        </div>

        {/* Key Highlights: Strict 2-Col Mobile Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] text-slate-500 font-medium">Duration</p>
              <p className="text-xs font-bold text-slate-900 truncate">{service.duration || '20–30 mins'}</p>
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] text-slate-500 font-medium">Safety</p>
              <p className="text-xs font-bold text-slate-900 truncate">Single-Use Kit</p>
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 flex items-center gap-2.5">
            <FileCheck className={`w-4 h-4 shrink-0 ${isRxRequired ? 'text-amber-600' : 'text-emerald-600'}`} />
            <div className="min-w-0">
              <p className="text-[10px] text-slate-500 font-medium">Prescription</p>
              <p className="text-xs font-bold text-slate-900 truncate">{isRxRequired ? 'Rx Required' : 'Not Needed'}</p>
            </div>
          </div>
          <div className="bg-white rounded-2xl p-3 border border-slate-200/80 flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10px] text-slate-500 font-medium">Location</p>
              <p className="text-xs font-bold text-slate-900 truncate">Doorstep Visit</p>
            </div>
          </div>
        </div>

        {/* Clinical Protocol Steps */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 space-y-3">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-teal-700" />
            <span>Clinical Protocol</span>
          </h3>
          <div className="space-y-3">
            {procedureSteps.map((s) => (
              <div key={s.step} className="flex items-start gap-3">
                <div className="font-mono-num w-6 h-6 rounded-full bg-teal-50 text-teal-800 font-bold text-xs flex items-center justify-center shrink-0 border border-teal-200">
                  {s.step}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-slate-900">{s.title}</h4>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Kit & Guidelines */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <PackageCheck className="w-4 h-4 text-teal-700" />
              <span>Visit Kit Includes</span>
            </h3>
            <ul className="space-y-2">
              {kitInclusions.map((item, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                  <Check className="w-3.5 h-3.5 text-teal-600 stroke-[2.5] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-teal-700" />
              <span>Patient Preparation</span>
            </h3>
            <ul className="space-y-2">
              {safetyGuidelines.map((guideline, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-slate-600">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0 mt-1.5" />
                  <span>{guideline}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Clinical FAQs */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 space-y-2">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-teal-700" />
            <span>FAQs</span>
          </h3>
          <div className="divide-y divide-slate-100">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={idx} className="py-2">
                  <button
                    type="button"
                    onClick={() => toggleFaq(idx)}
                    className="w-full flex items-center justify-between gap-3 text-left min-h-[40px] cursor-pointer"
                  >
                    <span className="text-xs font-bold text-slate-800">{faq.q}</span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-teal-700 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="text-xs text-slate-500 leading-relaxed mt-1 pb-1">{faq.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sticky Bottom Bar */}
      <div className="fixed bottom-0 inset-x-0 max-w-5xl mx-auto w-full bg-white/95 backdrop-blur-md border-t border-slate-200/80 z-40 px-4 py-2.5 pb-safe shadow-lg">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-semibold text-slate-500 uppercase block">Visit Fee</span>
            <div className="flex items-baseline gap-1">
              <span className="font-mono-num text-lg font-bold text-slate-900">₹{service.price}</span>
              <span className="text-xs text-slate-500">/{service.unit}</span>
            </div>
          </div>

          {isInCart ? (
            <button
              type="button"
              onClick={onGoToCart}
              className="flex-1 max-w-xs bg-emerald-700 hover:bg-emerald-800 active:scale-[0.97] text-white font-bold min-h-[44px] px-4 rounded-xl shadow-sm flex items-center justify-center gap-2 transition-all duration-200 ease-out cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span className="text-xs font-bold">In Cart • View Cart</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAddClick}
              className="flex-1 max-w-xs bg-teal-800 hover:bg-teal-900 active:scale-[0.97] text-white font-bold min-h-[44px] px-4 rounded-xl shadow-sm flex items-center justify-center gap-2 transition-all duration-200 ease-out cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span className="text-xs font-bold">
                {addedJustNow ? 'Added to Cart' : 'Add Service to Visit'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
