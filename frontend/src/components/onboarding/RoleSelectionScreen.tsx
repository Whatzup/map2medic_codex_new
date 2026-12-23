import React from 'react';
import { ArrowRight, ChevronLeft, HeartPulse, Stethoscope } from 'lucide-react';
import { UserRole } from '../../types/carex';

interface RoleSelectionScreenProps {
  onBackToAuth: () => void;
  onRoleSelected: (role: UserRole) => void;
}

export const RoleSelectionScreen: React.FC<RoleSelectionScreenProps> = ({
  onBackToAuth,
  onRoleSelected,
}) => {
  const roleOptions: {
    id: UserRole;
    title: string;
    subtext: string;
    icon: React.ElementType;
    badge: string;
  }[] = [
    {
      id: 'patient',
      title: 'I am a Patient',
      subtext: 'Book verified nurse & paramedic home visits in 15–30 minutes',
      icon: HeartPulse,
      badge: 'Doorstep Care',
    },
    {
      id: 'provider',
      title: 'I am a Nurse',
      subtext: 'Accept home care requests, vitals checks & clinical procedures',
      icon: Stethoscope,
      badge: 'Care Specialist',
    },
  ];

  return (
    <div className="min-h-[100dvh] sm:min-h-[620px] w-full bg-white text-slate-900 flex flex-col justify-between p-6 sm:p-8 select-none animate-in fade-in duration-200">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-between gap-6">
        <div>
          {/* Top Bar */}
          <div className="flex items-center justify-between mb-6">
            <button
              type="button"
              onClick={onBackToAuth}
              className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-all cursor-pointer active:scale-[0.97]"
              title="Back to login"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <img
              src="/map2medic_logo.jpeg"
              alt="Map2Medic"
              className="h-9 w-9 object-cover rounded-xl border border-slate-200"
            />
          </div>

          <div className="space-y-1.5 mb-6">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-heading">
              Select Your Role
            </h1>
            <p className="text-sm font-medium text-slate-500">
              Choose how you want to sign up on Map2Medic
            </p>
          </div>

          {/* Clean Icon-Driven Role Cards */}
          <div className="space-y-3">
            {roleOptions.map((roleOpt) => {
              const Icon = roleOpt.icon;
              return (
                <button
                  key={roleOpt.id}
                  type="button"
                  onClick={() => onRoleSelected(roleOpt.id)}
                  className="w-full text-left p-4 rounded-2xl bg-slate-50/70 hover:bg-emerald-50/50 border border-slate-200 hover:border-teal-600 transition-all cursor-pointer flex items-center gap-4 group active:scale-[0.98]"
                >
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0 group-hover:bg-[#084d3e] group-hover:text-white transition-colors">
                    <Icon className="w-6 h-6" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold text-slate-900">
                        {roleOpt.title}
                      </h2>
                      <span className="text-[10px] font-bold text-teal-800 bg-teal-100/80 px-2 py-0.5 rounded-md">
                        {roleOpt.badge}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-medium mt-0.5 leading-snug">
                      {roleOpt.subtext}
                    </p>
                  </div>

                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#084d3e] shrink-0 transition-colors" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 text-center border-t border-slate-100">
          <p className="text-xs text-slate-400 font-medium">
            You will be redirected to the dedicated sign-up form for your chosen role.
          </p>
        </div>
      </div>
    </div>
  );
};
