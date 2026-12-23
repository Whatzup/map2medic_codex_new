import {DobAgeFields} from '../DobAgeFields';
import {ageFromDob} from '../../../../shared/demographics';
import React, { useState } from 'react';
import {
  ChevronLeft,
  User,
  Phone,
  Mail,
  Lock,
  MapPin,
  Award,
  FileText,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { useCareX } from '../../context/CareXContext';
import { UserRole, ProviderSpecialty } from '../../types/carex';

interface SignUpFormScreenProps {
  selectedRole: UserRole;
  onBackToRoleSelection: () => void;
  onSignUpComplete: (role: UserRole) => void;
}

export const SignUpFormScreen: React.FC<SignUpFormScreenProps> = ({
  selectedRole,
  onBackToRoleSelection,
  onSignUpComplete,
}) => {
  const { signupWithCredentials } = useCareX();

  // Patient Form State
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [patientPassword, setPatientPassword] = useState('');
  const [patientAddress, setPatientAddress] = useState('');
  const [patientDob, setPatientDob] = useState('');
  const [patientGender, setPatientGender] = useState('Male');

  // Nurse / Specialist Form State
  const [nurseName, setNurseName] = useState('');
  const [nursePhone, setNursePhone] = useState('');
  const [nurseEmail, setNurseEmail] = useState('');
  const [nursePassword, setNursePassword] = useState('');
  const [nurseRegistrationNo, setNurseRegistrationNo] = useState('');
  const [nurseQualification, setNurseQualification] = useState<ProviderSpecialty>('Registered Nurse (RN)');
  const [nurseExperience] = useState('3-5 Years');
  const [nurseCity, setNurseCity] = useState('');

  const [whatsappOptIn, setWhatsappOptIn] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isNurse = selectedRole === 'provider';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const activePassword = isNurse ? nursePassword : patientPassword;
    if (!activePassword || activePassword.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }

    if (isNurse && !nurseRegistrationNo.trim()) {
      setFormError('Nursing Council Registration / License Number is required.');
      return;
    }

    if (!isNurse && patientDob && ageFromDob(patientDob) === null) {setFormError('Choose a valid date of birth that is not in the future.');return;}
    setIsLoading(true);
    try {
      const payload = !isNurse
        ? {
            fullName: patientName.trim(),
            email: patientEmail.trim() || undefined,
            phone: patientPhone.trim() || undefined,
            password: patientPassword,
            role: 'patient' as const,
            address: patientAddress.trim() || undefined,
            gender: patientGender,
            dateOfBirth: patientDob || undefined,
            whatsappOptIn,
          }
        : {
            fullName: nurseName.trim(),
            email: nurseEmail.trim() || undefined,
            phone: nursePhone.trim() || undefined,
            password: nursePassword,
            role: 'provider' as const,
            licenseNumber: nurseRegistrationNo.trim(),
            title: nurseQualification,
            profession: nurseQualification,
            address: nurseCity.trim() || 'Delhi NCR',
            currentLocationName: nurseCity.trim() || 'Delhi NCR',
            experienceYears: nurseExperience ? parseInt(nurseExperience, 10) || 4 : 4,
            whatsappOptIn,
          };

      const result = await signupWithCredentials(payload);
      if (!result.success) {
        setFormError(result.error || 'Could not create account. Please verify your details.');
        return;
      }

      onSignUpComplete(result.role || selectedRole);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to register account right now.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] sm:min-h-[620px] w-full bg-white text-slate-900 flex flex-col justify-between p-6 sm:p-8 overflow-y-auto select-none animate-in fade-in duration-200">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-between gap-5">
        <div>
          <div className="flex items-center justify-between mb-5">
            <button
              type="button"
              onClick={onBackToRoleSelection}
              className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-all cursor-pointer active:scale-[0.97]"
              title="Back to role selection"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <span className="text-xs font-bold text-[#084d3e] bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-200">
              {isNurse ? 'Nurse Sign-Up' : 'Patient Sign-Up'}
            </span>
          </div>

          <div className="space-y-1 mb-5">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight font-heading">
              {isNurse ? 'Create Nurse Account' : 'Create Patient Account'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 font-medium">
              {isNurse
                ? 'Register to receive verified doorstep clinical requests'
                : 'Sign up to book nurses & paramedics to your doorstep'}
            </p>
          </div>

          {formError && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {!isNurse ? (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Full Name *</label>
                  <div className="relative flex items-center">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="e.g. Rahul Sharma"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Mobile Phone *</label>
                    <div className="relative flex items-center">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="tel"
                        required
                        value={patientPhone}
                        onChange={(e) => setPatientPhone(e.target.value)}
                        placeholder="+91 9876543210"
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Email Address *</label>
                    <div className="relative flex items-center">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={patientEmail}
                        onChange={(e) => setPatientEmail(e.target.value)}
                        placeholder="rahul@example.com"
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Create Password *</label>
                  <div className="relative flex items-center">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={patientPassword}
                      onChange={(e) => setPatientPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Doorstep Care Address *</label>
                  <div className="relative flex items-center">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={patientAddress}
                      onChange={(e) => setPatientAddress(e.target.value)}
                      placeholder="Flat/House No., Building, Area, City"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <DobAgeFields dob={patientDob} onDobChange={setPatientDob}/>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Gender</label>
                    <select
                      value={patientGender}
                      onChange={(e) => setPatientGender(e.target.value)}
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 rounded-xl px-3 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Full Legal Name *</label>
                  <div className="relative flex items-center">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={nurseName}
                      onChange={(e) => setNurseName(e.target.value)}
                      placeholder="e.g. Nurse Anjali Verma"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Mobile Phone *</label>
                    <div className="relative flex items-center">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="tel"
                        required
                        value={nursePhone}
                        onChange={(e) => setNursePhone(e.target.value)}
                        placeholder="+91 9876543210"
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Email Address *</label>
                    <div className="relative flex items-center">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={nurseEmail}
                        onChange={(e) => setNurseEmail(e.target.value)}
                        placeholder="anjali.nurse@example.com"
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">Create Password *</label>
                  <div className="relative flex items-center">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={nursePassword}
                      onChange={(e) => setNursePassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 block">
                    Nursing Council Registration / License No. *
                  </label>
                  <div className="relative flex items-center">
                    <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      required
                      value={nurseRegistrationNo}
                      onChange={(e) => setNurseRegistrationNo(e.target.value)}
                      placeholder="e.g. INC-RN-2024-8841"
                      className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium font-mono-num uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Qualification *</label>
                    <div className="relative flex items-center">
                      <Award className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none z-10" />
                      <select
                        value={nurseQualification}
                        onChange={(e) => setNurseQualification(e.target.value as ProviderSpecialty)}
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 rounded-xl pl-10 pr-3 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      >
                        <option value="Registered Nurse (RN)">Registered Nurse (RN)</option>
                        <option value="Pediatric Nurse">Pediatric Nurse</option>
                        <option value="Licensed Physiotherapist">Licensed Physiotherapist</option>
                        <option value="General Physician (MD)">General Physician (MD)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 block">Service Area / City *</label>
                    <div className="relative flex items-center">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={nurseCity}
                        onChange={(e) => setNurseCity(e.target.value)}
                        placeholder="e.g. Gurugram, Delhi NCR"
                        className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 font-medium"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            <label className="flex items-center gap-2 pt-1 cursor-pointer text-xs text-slate-600 font-medium select-none">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(e) => setWhatsappOptIn(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#084d3e] focus:ring-[#084d3e] accent-[#084d3e] cursor-pointer"
              />
              <span>Receive WhatsApp OTPs &amp; booking status alerts</span>
            </label>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full min-h-[46px] py-3 bg-[#084d3e] hover:bg-[#063f33] active:scale-[0.98] text-white font-bold text-sm rounded-xl shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 mt-2 disabled:opacity-60"
            >
              {isLoading ? (
                <span>Creating Account...</span>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>{isNurse ? 'Complete Nurse Sign-Up' : 'Complete Patient Sign-Up'}</span>
                </>
              )}
            </button>
          </form>
        </div>

        <div className="pt-3 text-center border-t border-slate-100">
          <p className="text-[11px] text-slate-400 font-medium">
            By signing up, you agree to Map2Medic&apos;s Clinical Care Terms &amp; Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  );
};
