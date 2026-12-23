import React, { useEffect } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';

interface SplashScreenProps {
  onContinue: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onContinue }) => {
  // Automatically transition to Login page after 1 second or immediately on tap
  useEffect(() => {
    const timer = setTimeout(() => {
      onContinue();
    }, 1000);

    return () => clearTimeout(timer);
  }, [onContinue]);

  return (
    <div
      onClick={onContinue}
      className="min-h-[100dvh] sm:min-h-[680px] w-full bg-gradient-to-b from-[#043b2e] via-[#06523f] to-[#03291f] text-white flex flex-col justify-between overflow-hidden cursor-pointer select-none animate-in fade-in duration-200 relative"
    >
      {/* Top Brand Header matching reference landing page */}
      <div className="pt-8 sm:pt-10 px-6 flex flex-col items-center text-center relative z-10">
        {/* White Rounded Logo Card with glowing emerald indicator */}
        <div className="relative inline-flex items-center justify-center bg-white rounded-3xl px-5 py-3 shadow-[0_14px_40px_rgba(0,0,0,0.28)]">
          <img
            src="/map2medic_logo.jpeg"
            alt="map2medic logo"
            className="h-12 sm:h-14 w-auto object-contain rounded-lg"
          />
          <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#10b981] border-2 border-[#043b2e] shadow-[0_0_12px_#10b981]" />
        </div>

        {/* Title & Sparkle */}
        <div className="mt-4 flex items-center justify-center gap-1.5">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white font-heading drop-shadow-xs">
            Map2Medic
          </h1>
          <Sparkles className="w-5 h-5 text-[#34d399]" />
        </div>

        {/* Subtitle */}
        <p className="text-sm sm:text-base font-semibold text-emerald-50/95 mt-1">
          Quality Care At Your Home
        </p>

        {/* Pill Badge */}
        <div className="mt-3 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 backdrop-blur-xs border border-emerald-300/30 shadow-xs">
          <span className="w-2 h-2 rounded-full bg-[#34d399] shadow-[0_0_8px_#34d399]" />
          <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-50">
            Certified Nurses &amp; Paramedics 24/7
          </span>
        </div>
      </div>

      {/* Bottom Hero Visual with Doctor Image & Tap Hint */}
      <div className="relative mt-5 flex-1 min-h-[300px] sm:min-h-[340px] w-full flex flex-col justify-end overflow-hidden rounded-t-3xl">
        <img
          src="/assets/ui/hero_doctor_seamless.jpg"
          alt="Certified Map2Medic Healthcare Specialist"
          className="absolute inset-0 w-full h-full object-cover object-top pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#02241b] via-transparent to-[#06523f]/35 pointer-events-none" />

        <div className="relative z-10 pb-6 pt-12 px-4 flex flex-col items-center justify-end text-center">
          <div className="w-10 h-1 rounded-full bg-[#10b981] mb-2.5 shadow-[0_0_10px_#10b981]" />
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-white drop-shadow-sm">
            <span>Tap anywhere to continue</span>
            <ArrowRight className="w-4 h-4" />
          </div>
        </div>
      </div>
    </div>
  );
};
