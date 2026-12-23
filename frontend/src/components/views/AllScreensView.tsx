import React, { useState } from 'react';
import { useCareX, NavigationTab } from '../../context/CareXContext';
import { UserRole } from '../../types/carex';
import { CARE_IMAGE_ASSETS, MediaThumb } from '../flow/MedicalIllustrations';
import {
  Layers,
  Monitor,
  Tablet,
  Smartphone,
  ArrowRight,
  HeartPulse,
  Calendar,
  MapPin,
  User,
  Stethoscope,
  ShieldCheck,
  Lock,
} from 'lucide-react';

export const AllScreensView: React.FC = () => {
  const { setActiveTab, setActiveRole, openAuthModal, setFlowCurrentScreen } = useCareX();

  const [deviceFrame, setDeviceFrame] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const screens: {
    id: string;
    title: string;
    role: UserRole;
    tab: NavigationTab;
    icon: any;
    imageSrc: string;
    description: string;
    keyFeatures: string[];
    isModal?: boolean;
  }[] = [
    {
      id: 'screen-home',
      title: 'Home & Service Directory',
      role: 'patient',
      tab: 'home',
      icon: HeartPulse,
      imageSrc: CARE_IMAGE_ASSETS.nurseIv,
      description: 'Public catalog of healthcare procedures, pricing per visit, and 24/7 helpline.',
      keyFeatures: ['Search & category filtering', 'Transparent pricing', 'Verified provider badges', '24/7 Triage hotline'],
    },
    {
      id: 'screen-booking',
      title: 'Visit Booking & Cart',
      role: 'patient',
      tab: 'booking',
      icon: Calendar,
      imageSrc: CARE_IMAGE_ASSETS.woundDressing,
      description: 'Interactive booking flow with address selection, specialist mode, and checkout.',
      keyFeatures: ['Add-on kits & slots', 'Allergy safety check', 'Auto or manual match', 'Real-time booking ID'],
    },
    {
      id: 'screen-orders',
      title: 'Live Visit & Assignment',
      role: 'patient',
      tab: 'orders',
      icon: ShieldCheck,
      imageSrc: CARE_IMAGE_ASSETS.elderBedside,
      description: 'End-to-end patient journey: specialist assignment, live transit, and bedside checklist.',
      keyFeatures: ['Live specialist scanner', 'Route & arrival ETA', 'Bedside checklist', 'Completion summary'],
    },
    {
      id: 'screen-nearby',
      title: 'Nearby Providers Radar',
      role: 'patient',
      tab: 'nearby',
      icon: MapPin,
      imageSrc: CARE_IMAGE_ASSETS.vitalsCheckup,
      description: 'Geographic locator showing certified practitioners on duty within 2–20 km.',
      keyFeatures: ['Radar map view', 'Distance & arrival ETA', 'Specialty filters', 'Direct booking'],
    },
    {
      id: 'screen-patient',
      title: 'Patient Profile & Records',
      role: 'patient',
      tab: 'patient-portal',
      icon: User,
      imageSrc: CARE_IMAGE_ASSETS.labDiagnostics,
      description: 'Patient dashboard with saved addresses, medical history, and uploaded records.',
      keyFeatures: ['Saved addresses', 'Allergy & condition log', 'Emergency kin info', 'Prescriptions vault'],
    },
    {
      id: 'screen-provider',
      title: 'Clinician Dispatch Hub',
      role: 'provider',
      tab: 'provider-portal',
      icon: Stethoscope,
      imageSrc: CARE_IMAGE_ASSETS.physioRehab,
      description: 'Provider workstation: online status switch, certified skills catalog, and credentials.',
      keyFeatures: ['Online/Offline toggle', 'Certified skills catalog', 'Board credential audit', 'Quick profile edit'],
    },
    {
      id: 'screen-auth',
      title: 'OTP Authentication Modal',
      role: 'patient',
      tab: 'home',
      isModal: true,
      icon: Lock,
      imageSrc: CARE_IMAGE_ASSETS.nurseIv,
      description: 'Multi-role authentication modal supporting 4-digit SMS OTP and role switching.',
      keyFeatures: ['4-digit SMS OTP', 'Role selection', 'Instant switch', 'Session persistence'],
    },
  ];

  const handleLaunchScreen = (screen: (typeof screens)[0]) => {
    setActiveRole(screen.role);
    if (screen.isModal) {
      openAuthModal(screen.role);
    } else {
      if (screen.tab === 'home') setFlowCurrentScreen(1);
      if (screen.tab === 'booking') setFlowCurrentScreen(2);
      if (screen.tab === 'orders') setFlowCurrentScreen(3);
      setActiveTab(screen.tab);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8f7] py-6 sm:py-10 px-3.5 sm:px-6 lg:px-8 pb-28">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold text-[#084d3e] uppercase tracking-wider block mb-1">
              Healthcare Application Matrix
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold font-heading text-slate-900">
              Map2Medic Screen Showcase
            </h1>
            <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-2xl">
              Dedicated interfaces for patients and clinical specialists.
            </p>
          </div>

          {/* Device Frame Switcher */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setDeviceFrame('desktop')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                deviceFrame === 'desktop' ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-4 h-4" />
              <span className="hidden sm:inline">Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => setDeviceFrame('tablet')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                deviceFrame === 'tablet' ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tablet className="w-4 h-4" />
              <span className="hidden sm:inline">Tablet</span>
            </button>
            <button
              type="button"
              onClick={() => setDeviceFrame('mobile')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                deviceFrame === 'mobile' ? 'bg-[#084d3e] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span className="hidden sm:inline">Mobile</span>
            </button>
          </div>
        </div>

        {/* Strict 2-Column Mobile / 4-Column Desktop Image-Hero Screen Cards Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
          {screens.map((screen) => {
            const Icon = screen.icon;

            return (
              <div
                key={screen.id}
                onClick={() => handleLaunchScreen(screen)}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-md transition-all duration-200 ease-out overflow-hidden flex flex-col justify-between group cursor-pointer"
              >
                <div>
                  <div className="relative">
                    <MediaThumb
                      src={screen.imageSrc}
                      alt={screen.title}
                      aspectClass="aspect-[4/3]"
                      className="w-full"
                    />
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/95 text-slate-900 text-[10px] font-bold uppercase shadow-2xs">
                      <Icon className="w-3 h-3 text-[#084d3e]" />
                      <span>{screen.role}</span>
                    </span>
                  </div>

                  <div className="p-3 sm:p-4 space-y-1.5">
                    <h3 className="text-xs sm:text-sm font-extrabold font-heading text-slate-900 line-clamp-1">
                      {screen.title}
                    </h3>
                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">{screen.description}</p>
                  </div>
                </div>

                <div className="p-3 sm:p-4 pt-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLaunchScreen(screen);
                    }}
                    className="w-full min-h-[42px] py-2 bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.97]"
                  >
                    <span>Launch</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Role Quick Launcher Bar */}
        <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#084d3e] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">Adaptive Responsive Viewport</h4>
              <p className="text-[11px] text-slate-500">
                Switch active workspace role instantly for testing and previews.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveRole('patient');
                setActiveTab('home');
              }}
              className="min-h-[42px] px-3.5 py-2 bg-[#084d3e] text-white text-xs font-bold rounded-xl hover:bg-[#063f33] transition-colors cursor-pointer"
            >
              Patient
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRole('provider');
                setActiveTab('provider-portal');
              }}
              className="min-h-[42px] px-3.5 py-2 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Provider
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
