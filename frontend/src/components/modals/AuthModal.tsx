import {DobAgeFields} from '../DobAgeFields';
import {ageFromDob} from '../../../../shared/demographics';
import React, { useState, useEffect, useRef } from 'react';
import { useCareX } from '../../context/CareXContext';
import { UserRole } from '../../types/carex';
import { Map2MedicLogo } from '../Map2MedicLogo';
import {
  X,
  Phone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  UserPlus,
  LogIn,
  User,
  Stethoscope,
  Camera,
  Upload,
  Smartphone,
  MessageCircle,
  ArrowLeft,
} from 'lucide-react';
import {
  signInWithPopup,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  auth,
  googleProvider,
  appleProvider,
  isFirebaseConfigured,
  isAppleLoginEnabled,
  isWhatsAppOtpEnabled,
} from '../../lib/firebase';

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalRole,
    authModalInitialMode,
    authCapabilities,
    loginWithPassword,
    requestLoginOtp,
    loginWithOtp,
    loginWithFirebaseIdToken,
    signupWithCredentials,
    forgotPasswordOtp,
    resetPasswordWithOtp,
    setActiveRole,
    showToast,
  } = useCareX();

  // Mode: 'login' or 'signup'
  const [authMode, setAuthMode] = useState<'login' | 'signup'>(authModalInitialMode || 'login');
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');
  const [forgotMode, setForgotMode] = useState<'none' | 'request' | 'reset'>('none');

  // Role: patient | provider
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    authModalRole === 'provider' ? 'provider' : 'patient'
  );

  // Login states
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginStep, setLoginStep] = useState<'input' | 'otp'>('input');
  const [mobileOtpChannel, setMobileOtpChannel] = useState<'whatsapp' | 'sms'>(
    isWhatsAppOtpEnabled ? 'whatsapp' : 'sms'
  );
  const [activeOtpChannel, setActiveOtpChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [firebaseConfirm, setFirebaseConfirm] = useState<ConfirmationResult | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSigningInSocial, setIsSigningInSocial] = useState(false);

  // Signup form states
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [signupAddress, setSignupAddress] = useState('');
  const [signupDob, setSignupDob] = useState('');
  const [signupAvatar, setSignupAvatar] = useState<string>('');
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);

  // Provider specific fields
  const [providerTitle, setProviderTitle] = useState('Registered Nurse (RN), Critical & Wound Care');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [experienceYears, setExperienceYears] = useState('3');
  const [hourlyRate, setHourlyRate] = useState('65');
  const [isSubmittingSignup, setIsSubmittingSignup] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const whatsappAvailable =
    isWhatsAppOtpEnabled && (authCapabilities ? authCapabilities.whatsappOtp : true);
  const isEmailIdentifier = identifier.includes('@');

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('File Too Large', 'Please select an image smaller than 5MB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSignupAvatar(reader.result);
        showToast('Photo Attached', 'Profile picture ready for account creation.', 'info');
      }
    };
    reader.readAsDataURL(file);
  };

  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (!isAuthModalOpen) {
      setLoginError(null);
      setLoginNotice(null);
    } else if (!prevOpenRef.current) {
      setLoginError(null);
      setLoginNotice(null);
      setLoginStep('input');
      setForgotMode('none');
      setOtpCode('');
      setFirebaseConfirm(null);
      if (authModalInitialMode) {
        setAuthMode(authModalInitialMode);
      }
      if (authModalRole) {
        setSelectedRole(authModalRole === 'provider' ? 'provider' : 'patient');
      }
    }
    prevOpenRef.current = isAuthModalOpen;
  }, [isAuthModalOpen, authModalInitialMode, authModalRole]);

  const modalContentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAuthModalOpen) {
        setIsAuthModalOpen(false);
      }
    };
    if (isAuthModalOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAuthModalOpen, setIsAuthModalOpen]);

  const switchToSignup = () => {
    const trimmed = identifier.trim();
    if (trimmed) {
      if (trimmed.includes('@')) {
        setSignupEmail(trimmed);
      } else {
        setSignupPhone(trimmed);
      }
    }
    setLoginError(null);
    setLoginNotice(null);
    setForgotMode('none');
    setAuthMode('signup');
  };

  if (!isAuthModalOpen) return null;

  // Social Sign-In via Firebase ID Token Verification
  const handleSocialSignIn = async (providerType: 'google' | 'apple') => {
    if (!auth || !isFirebaseConfigured) {
      setLoginError('Federated sign-in is not configured in this environment.');
      return;
    }
    try {
      setLoginError(null);
      setIsSigningInSocial(true);
      const provider = providerType === 'google' ? googleProvider : appleProvider;
      const cred = await signInWithPopup(auth, provider);
      const idToken = await cred.user.getIdToken();
      const exchanged = await loginWithFirebaseIdToken(idToken, selectedRole);
      if (!exchanged.success) {
        setLoginError(exchanged.error || 'Could not complete social authentication.');
        showToast('Sign-In Failed', exchanged.error || 'Could not complete social sign-in.', 'error');
      }
    } catch (error: any) {
      console.error('Social Sign-in error:', error);
      const msg = error?.message || 'Could not complete social sign-in.';
      setLoginError(msg);
      showToast('Social Sign-In', msg, 'error');
    } finally {
      setIsSigningInSocial(false);
    }
  };

  // Password Login
  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginNotice(null);
    if (!identifier.trim() || !loginPassword) {
      setLoginError('Please enter your email/mobile and password.');
      return;
    }
    setIsLoggingIn(true);
    try {
      const res = await loginWithPassword(identifier.trim(), loginPassword);
      if (!res.success) {
        setLoginError(res.error || 'Invalid credentials.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Request Multi-Channel OTP (Email / WhatsApp / SMS)
  const handleSendLoginCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginNotice(null);
    if (!identifier.trim()) {
      setLoginError('Enter your email or mobile number.');
      return;
    }

    const chosenChannel: 'email' | 'whatsapp' | 'sms' = isEmailIdentifier
      ? 'email'
      : whatsappAvailable
      ? mobileOtpChannel
      : 'sms';

    setIsLoggingIn(true);
    try {
      const res = await requestLoginOtp(identifier.trim(), chosenChannel);
      if (!res.success) {
        setLoginError(res.error || 'Unable to send verification code.');
        return;
      }

      const resolvedCh = res.channel || chosenChannel;
      setActiveOtpChannel(resolvedCh);

      if (res.mode === 'firebase_client') {
        if (!auth || !isFirebaseConfigured) {
          setLoginError('SMS verification is not configured on this client.');
          return;
        }
        const verifier = new RecaptchaVerifier(auth, 'modal-recaptcha-container', {
          size: 'invisible',
        });
        const confirmation = await signInWithPhoneNumber(
          auth,
          res.identifier || identifier.trim(),
          verifier
        );
        setFirebaseConfirm(confirmation);
      } else {
        setFirebaseConfirm(null);
      }

      setOtpCode('');
      setLoginStep('otp');
      const noticeMsg =
        res.message || `6-digit verification code sent via ${resolvedCh.toUpperCase()}.`;
      setLoginNotice(noticeMsg);
      showToast('Verification Code Sent', noticeMsg, 'success');
    } catch (err: any) {
      setLoginError(err?.message || 'Unable to send verification code.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Verify 6-digit OTP
  const handleVerifyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setLoginError('Enter the 6-digit verification code sent to your device.');
      return;
    }

    setIsLoggingIn(true);
    try {
      if (firebaseConfirm) {
        const cred = await firebaseConfirm.confirm(otpCode.trim());
        const idToken = await cred.user.getIdToken();
        const exchanged = await loginWithFirebaseIdToken(idToken, selectedRole);
        if (!exchanged.success) {
          setLoginError(exchanged.error || 'Phone verification failed.');
          return;
        }
      } else {
        const ok = await loginWithOtp(
          identifier.trim(),
          selectedRole,
          otpCode.trim(),
          activeOtpChannel
        );
        if (!ok) {
          setLoginError('Invalid or expired 6-digit verification code.');
          return;
        }
      }
      setLoginStep('input');
      setOtpCode('');
    } catch (err: any) {
      setLoginError(err?.message || 'Verification failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Forgot & Reset Password Flow
  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginNotice(null);

    if (forgotMode === 'request') {
      if (!identifier.trim()) {
        setLoginError('Enter your registered email or mobile number.');
        return;
      }
      const chosenChannel = isEmailIdentifier ? 'email' : mobileOtpChannel;
      setIsLoggingIn(true);
      try {
        const res = await forgotPasswordOtp(identifier.trim(), chosenChannel);
        if (!res.success) {
          setLoginError(res.error || 'Could not send reset code.');
          return;
        }
        setActiveOtpChannel(res.channel || chosenChannel);
        setOtpCode('');
        setNewResetPassword('');
        setForgotMode('reset');
        setLoginNotice(res.message || 'Enter the 6-digit reset code and a new password.');
      } finally {
        setIsLoggingIn(false);
      }
      return;
    }

    if (forgotMode === 'reset') {
      if (!/^\d{6}$/.test(otpCode.trim())) {
        setLoginError('Enter the 6-digit verification code.');
        return;
      }
      if (newResetPassword.length < 8) {
        setLoginError('New password must be at least 8 characters long.');
        return;
      }
      setIsLoggingIn(true);
      try {
        const res = await resetPasswordWithOtp(
          identifier.trim(),
          otpCode.trim(),
          newResetPassword,
          activeOtpChannel
        );
        if (!res.success) {
          setLoginError(res.error || 'Could not reset password.');
          return;
        }
        setForgotMode('none');
        setLoginMethod('password');
        setOtpCode('');
        setLoginPassword('');
        setLoginNotice(res.message || 'Password updated. Sign in with your new password.');
      } finally {
        setIsLoggingIn(false);
      }
    }
  };

  // Signup: Submit Registration to /api/auth/signup
  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!fullName.trim() || (!signupEmail.trim() && !signupPhone.trim())) {
      setLoginError('Please provide your full name and an email address or phone number.');
      showToast('Missing Fields', 'Full name and email or phone are required.', 'warning');
      return;
    }

    if (!signupPassword || signupPassword.length < 8) {
      setLoginError('Password must be at least 8 characters long.');
      showToast('Weak Password', 'Password must be at least 8 characters long.', 'warning');
      return;
    }

    if (selectedRole === 'provider' && !licenseNumber.trim()) {
      setLoginError('Medical / Nursing license registration number is required for providers.');
      showToast('License Required', 'Enter your clinical license number.', 'warning');
      return;
    }

    setIsSubmittingSignup(true);
    try {
      if (signupDob && ageFromDob(signupDob) === null) throw Error('Choose a valid date of birth that is not in the future.');
      const calculatedSignupAge = signupDob ? ageFromDob(signupDob) : undefined;

      const payload = {
        fullName: fullName.trim(),
        email: signupEmail.trim() || undefined,
        phone: signupPhone.trim() || undefined,
        password: signupPassword,
        role: selectedRole,
        address: signupAddress.trim() || undefined,
        title: selectedRole === 'provider' ? providerTitle : undefined,
        profession: selectedRole === 'provider' ? providerTitle : undefined,
        licenseNumber: selectedRole === 'provider' ? licenseNumber.trim() : undefined,
        experienceYears: parseInt(experienceYears, 10) || 3,
        hourlyRate: parseInt(hourlyRate, 10) || 60,
        avatar: signupAvatar || '',
        dateOfBirth: signupDob || undefined,
        age: calculatedSignupAge,
        whatsappOptIn,
      };

      const res = await signupWithCredentials(payload);
      if (!res.success) {
        setLoginError(res.error || 'Could not create account.');
        showToast('Registration Notice', res.error || 'Could not create account.', 'error');
        return;
      }

      const resolvedRole = res.role || selectedRole;
      setActiveRole(resolvedRole, true);
      setIsAuthModalOpen(false);

      // Reset form
      setFullName('');
      setSignupEmail('');
      setSignupPhone('');
      setSignupPassword('');
      setSignupAddress('');
      setSignupDob('');
      setLicenseNumber('');
      setSignupAvatar('');
    } catch (err: any) {
      console.error('Registration error:', err);
      setLoginError(err?.message || 'Could not save account to database.');
      showToast('Registration Restriction', err?.message || 'Could not save account to database.', 'error');
    } finally {
      setIsSubmittingSignup(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsAuthModalOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/70 backdrop-blur-xs"
    >
      <div
        ref={modalContentRef}
        className="relative bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-w-full sm:max-w-lg w-full border-t sm:border border-slate-200 overflow-y-auto max-h-[92vh] flex flex-col pb-safe"
      >
        <div className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto my-2 shrink-0 sm:hidden" />

        <div className="bg-gradient-to-r from-teal-800 via-teal-700 to-slate-900 p-4 sm:p-5 text-white relative border-b border-teal-600/30">
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(false)}
            aria-label="Close sign-up dialog"
            title="Close dialog (Esc)"
            className="absolute top-3 right-3 w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-white/20 hover:bg-white/35 text-white transition-all shadow-md active:scale-95 cursor-pointer z-30 border border-white/20"
          >
            <X className="w-5 h-5 text-white stroke-[2.5]" />
          </button>

          <div className="flex items-center gap-2 mb-2 pr-12">
            <Map2MedicLogo variant="light" size="sm" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-teal-200 bg-white/10 px-2 py-0.5 rounded">
              Secure Access
            </span>
          </div>

          <h2 id="auth-modal-title" className="text-xl sm:text-2xl font-extrabold font-heading text-white">
            {forgotMode !== 'none'
              ? 'Reset Account Password'
              : loginStep === 'otp'
              ? 'Verify 6-Digit Security Code'
              : authMode === 'login'
              ? 'Log In to Map2Medic'
              : 'Create Free Account'}
          </h2>
          <p className="text-teal-100 text-xs mt-1">
            {forgotMode !== 'none'
              ? 'Verify your identity via 6-digit OTP to set a new password.'
              : loginStep === 'otp'
              ? `Enter the 6-digit verification code sent via ${activeOtpChannel.toUpperCase()} to ${identifier || 'your device'}.`
              : authMode === 'login'
              ? 'Access your home visit appointments or clinical dispatches.'
              : 'Join as a patient or certified healthcare specialist.'}
          </p>

          {loginStep !== 'otp' && forgotMode === 'none' && (
            <div className="flex items-center gap-2 mt-4 p-1 bg-black/20 rounded-xl max-w-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setLoginStep('input');
                  setLoginError(null);
                  setLoginNotice(null);
                }}
                className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-white text-teal-900 shadow-sm'
                    : 'text-teal-200 hover:text-white'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Log In</span>
              </button>
              <button
                type="button"
                onClick={switchToSignup}
                className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-white text-teal-900 shadow-sm'
                    : 'text-teal-200 hover:text-white'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Sign Up</span>
              </button>
            </div>
          )}
        </div>

        <div className="p-4 sm:p-6">
          {loginStep !== 'otp' && forgotMode === 'none' ? (
            <div className="mb-5">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2 block">
                1. Choose Account Type
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedRole('patient')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    selectedRole === 'patient'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-900 shadow-xs ring-1 ring-emerald-500'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <User className="w-4 h-4 mx-auto mb-1 text-emerald-600" />
                  <p className="text-xs font-bold">Patient</p>
                  <p className="text-[10px] text-slate-400">Home Care</p>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedRole('provider')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                    selectedRole === 'provider'
                      ? 'border-teal-500 bg-teal-50 text-teal-900 shadow-xs ring-1 ring-teal-500'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <Stethoscope className="w-4 h-4 mx-auto mb-1 text-teal-600" />
                  <p className="text-xs font-bold">Care Provider</p>
                  <p className="text-[10px] text-slate-400">Clinicians</p>
                </button>
              </div>
            </div>
          ) : loginStep === 'otp' ? (
            <div className="flex items-center justify-between p-2.5 bg-teal-50/70 border border-teal-200/80 rounded-xl mb-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-500">Signing in as:</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    selectedRole === 'provider'
                      ? 'bg-teal-100 text-teal-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {selectedRole === 'provider' ? 'Care Provider' : 'Patient'}
                </span>
                <span className="text-slate-400">•</span>
                <span className="text-slate-700 font-mono text-xs truncate max-w-[140px]">
                  {identifier}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoginStep('input');
                  setLoginError(null);
                }}
                className="text-teal-700 font-bold hover:underline text-xs cursor-pointer"
              >
                Change
              </button>
            </div>
          ) : null}

          {loginError && (
            <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center justify-between">
              <span>{loginError}</span>
              <button
                type="button"
                onClick={() => setLoginError(null)}
                className="text-rose-400 hover:text-rose-600 font-bold ml-2 text-sm cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          {loginNotice && !loginError && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold">
              {loginNotice}
            </div>
          )}

          {forgotMode !== 'none' ? (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                  Registered Email or Mobile Number
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  disabled={forgotMode === 'reset'}
                  placeholder="name@domain.com or +919876543210"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {forgotMode === 'reset' && (
                <>
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                      6-Digit Verification Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full text-center text-xl tracking-[0.4em] font-mono py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                      New Password (min 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newResetPassword}
                      onChange={(e) => setNewResetPassword(e.target.value)}
                      placeholder="Create a strong new password"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode('none');
                    setLoginError(null);
                    setLoginNotice(null);
                  }}
                  className="px-4 py-2.5 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="flex-1 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-bold rounded-xl text-sm disabled:opacity-60 cursor-pointer"
                >
                  {isLoggingIn
                    ? 'Processing...'
                    : forgotMode === 'request'
                    ? 'Send Reset Code'
                    : 'Update Password'}
                </button>
              </div>
            </form>
          ) : authMode === 'login' ? (
            <div>
              {loginStep === 'input' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('password');
                        setLoginError(null);
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        loginMethod === 'password'
                          ? 'bg-white text-teal-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('otp');
                        setLoginError(null);
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        loginMethod === 'otp'
                          ? 'bg-white text-teal-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>6-Digit OTP</span>
                    </button>
                  </div>

                  {loginMethod === 'password' ? (
                    <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                      <div>
                        <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                          Email or Mobile Number
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            {isEmailIdentifier ? <Mail className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                          </div>
                          <input
                            type="text"
                            required
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            placeholder="name@domain.com or +919876543210"
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-bold text-slate-700">Password</label>
                          <button
                            type="button"
                            onClick={() => {
                              setForgotMode('request');
                              setLoginError(null);
                              setLoginNotice(null);
                            }}
                            className="text-xs text-teal-700 hover:underline font-semibold cursor-pointer"
                          >
                            Forgot Password?
                          </button>
                        </div>
                        <div className="relative flex items-center">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            <Lock className="w-4 h-4" />
                          </div>
                          <input
                            type={showLoginPassword ? 'text' : 'password'}
                            required
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPassword((v) => !v)}
                            className="absolute right-2.5 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                            aria-label="Toggle password visibility"
                          >
                            {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isLoggingIn}
                        className="w-full py-3 bg-teal-700 hover:bg-teal-800 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-teal-700/20 active:scale-98 disabled:opacity-60 cursor-pointer"
                      >
                        <span>{isLoggingIn ? 'Signing In...' : 'Sign In with Password'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleSendLoginCode} className="space-y-3.5">
                      <div>
                        <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                          Email or Mobile Number
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                            {isEmailIdentifier ? <Mail className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                          </div>
                          <input
                            type="text"
                            required
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            placeholder="name@domain.com or +919876543210"
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                          />
                        </div>
                      </div>

                      {!isEmailIdentifier && identifier.trim().length > 0 && (
                        <div className="flex gap-2">
                          {whatsappAvailable && (
                            <button
                              type="button"
                              onClick={() => setMobileOtpChannel('whatsapp')}
                              className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                                mobileOtpChannel === 'whatsapp'
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                                  : 'border-slate-200 text-slate-600'
                              }`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp OTP</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setMobileOtpChannel('sms')}
                            className={`flex-1 py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                              mobileOtpChannel === 'sms' || !whatsappAvailable
                                ? 'border-teal-500 bg-teal-50 text-teal-900'
                                : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>SMS OTP</span>
                          </button>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isLoggingIn}
                        className="w-full py-3 bg-teal-700 hover:bg-teal-800 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 transition-all shadow-md shadow-teal-700/20 active:scale-98 disabled:opacity-60 cursor-pointer"
                      >
                        <span>
                          {isLoggingIn
                            ? 'Sending Code...'
                            : isEmailIdentifier
                            ? 'Send 6-Digit Email OTP'
                            : whatsappAvailable && mobileOtpChannel === 'whatsapp'
                            ? 'Send 6-Digit WhatsApp OTP'
                            : 'Send 6-Digit SMS OTP'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  )}

                  <div id="modal-recaptcha-container" />

                  {isFirebaseConfigured && (
                    <>
                      <div className="relative my-3">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-slate-200" />
                        </div>
                        <div className="relative flex justify-center text-[10px]">
                          <span className="bg-white px-2 text-slate-400 font-bold uppercase">
                            Or continue with
                          </span>
                        </div>
                      </div>

                      <div className={`grid gap-2.5 ${isAppleLoginEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <button
                          type="button"
                          onClick={() => handleSocialSignIn('google')}
                          disabled={isSigningInSocial}
                          className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-2xs disabled:opacity-50 cursor-pointer"
                        >
                          <svg className="w-4 h-4" viewBox="0 0 24 24">
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                          </svg>
                          {isSigningInSocial ? 'Connecting...' : 'Sign in with Google'}
                        </button>

                        {isAppleLoginEnabled && (
                          <button
                            type="button"
                            onClick={() => handleSocialSignIn('apple')}
                            disabled={isSigningInSocial}
                            className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-900 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-2xs disabled:opacity-50 cursor-pointer"
                          >
                            <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                              <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.34c.66-.82 1.11-1.96.99-3.1-.96.04-2.12.64-2.8 1.44-.61.71-1.14 1.87-1 3 1.07.08 2.15-.52 2.81-1.34z" />
                            </svg>
                            <span>Sign in with Apple</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <form onSubmit={handleVerifyLogin} className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1.5 block">
                      Enter 6-Digit Security Code ({activeOtpChannel.toUpperCase()})
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      autoFocus
                      required
                      className="w-full text-center text-2xl tracking-[0.45em] font-mono py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-900 font-bold"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginStep('input');
                        setLoginError(null);
                      }}
                      className="w-1/3 py-2.5 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={isLoggingIn}
                      className="flex-1 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md shadow-teal-700/20 active:scale-98 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      <span>{isLoggingIn ? 'Verifying...' : 'Verify OTP & Enter'}</span>
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-slate-500">Didn&apos;t get the code?</span>
                    <button
                      type="button"
                      onClick={handleSendLoginCode}
                      disabled={isLoggingIn}
                      className="text-xs text-teal-700 font-bold hover:underline cursor-pointer disabled:opacity-60"
                    >
                      Resend Code
                    </button>
                  </div>
                </form>
              )}

              <div className="mt-4 pt-3 border-t border-slate-100 text-center">
                <p className="text-xs text-slate-600">
                  Don&apos;t have a Map2Medic account yet?{' '}
                  <button
                    type="button"
                    onClick={switchToSignup}
                    className="text-teal-700 font-bold hover:underline cursor-pointer"
                  >
                    Sign up now →
                  </button>
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSignupSubmit} className="space-y-3.5">
              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-teal-700 shrink-0" />
                <span>
                  Registering as: <strong className="text-teal-900 uppercase">{selectedRole}</strong>.
                  Password hashed &amp; stored securely.
                </span>
              </div>

              <div className="p-3.5 bg-teal-50/60 border border-teal-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-teal-700" />
                    <span>Upload Profile Picture</span>
                  </label>
                  <span className="text-[10px] font-semibold text-teal-800 bg-teal-100 px-2 py-0.5 rounded-md">
                    Optional
                  </span>
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <div className="relative shrink-0">
                    {signupAvatar ? (
                      <img
                        src={signupAvatar}
                        alt="Uploaded Profile Picture"
                        className="w-14 h-14 rounded-2xl object-cover border-2 border-teal-600 shadow-sm"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-white border-2 border-dashed border-teal-400 text-teal-600 flex flex-col items-center justify-center">
                        <Camera className="w-5 h-5" />
                        <span className="text-[9px] font-bold text-slate-400 mt-0.5">No Photo</span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <label className="px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-sm active:scale-98 transition-all">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{signupAvatar ? 'Change Photo' : 'Upload Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleAvatarFileChange}
                          className="hidden"
                        />
                      </label>
                      {signupAvatar && (
                        <button
                          type="button"
                          onClick={() => setSignupAvatar('')}
                          className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                        >
                          Remove Photo
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500">Select JPG or PNG (max 5MB)</p>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={selectedRole === 'provider' ? 'e.g. Nurse Sarah Jenkins, RN' : 'e.g. Rahul Sharma'}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 mb-1 block">
                    Email Address <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 mb-1 block">Phone Number</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Phone className="w-4 h-4" />
                    </div>
                    <input
                      type="tel"
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="+91 9876543210"
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  Create Password (min 8 chars) <span className="text-rose-500">*</span>
                </label>
                <div className="relative flex items-center">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    type={showSignupPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full pl-9 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSignupPassword((v) => !v)}
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showSignupPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 mb-1 block">
                  {selectedRole === 'patient' ? 'Home Visit Address / City' : 'Operating Territory / City'}
                </label>
                <input
                  type="text"
                  value={signupAddress}
                  onChange={(e) => setSignupAddress(e.target.value)}
                  placeholder="Flat 4B, Sector 14, Gurugram"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 focus:bg-white text-slate-800"
                />
              </div>

              <div className="p-3 bg-slate-50/90 rounded-2xl border border-slate-200 space-y-2">
              <DobAgeFields dob={signupDob} onDobChange={setSignupDob}/>
              </div>

              {selectedRole === 'provider' && (
                <div className="p-3 bg-teal-50/60 rounded-xl border border-teal-200 space-y-3">
                  <span className="text-[10px] font-bold text-teal-800 uppercase tracking-wider block">
                    Provider Professional Credentials
                  </span>

                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1 block">
                      Clinical Specialty / Title
                    </label>
                    <select
                      value={providerTitle}
                      onChange={(e) => setProviderTitle(e.target.value)}
                      className="w-full py-1.5 px-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="Registered Nurse (RN), Critical & Wound Care">
                        Registered Nurse (RN), Critical &amp; Wound Care
                      </option>
                      <option value="Family Physician (MD), Home Consultations">
                        Family Physician (MD), Home Consultations
                      </option>
                      <option value="Licensed Physiotherapist (DPT), Orthopedics">
                        Licensed Physiotherapist (DPT), Orthopedics
                      </option>
                      <option value="Certified Phlebotomist & Diagnostic Tech">
                        Certified Phlebotomist &amp; Diagnostic Tech
                      </option>
                      <option value="Mother & Newborn Clinical Care Specialist">
                        Mother &amp; Newborn Clinical Care Specialist
                      </option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 mb-1 block">
                        License Number *
                      </label>
                      <input
                        type="text"
                        required
                        value={licenseNumber}
                        onChange={(e) => setLicenseNumber(e.target.value)}
                        placeholder="RN-948210"
                        className="w-full py-1.5 px-2 bg-white border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 mb-1 block">
                        Years Experience
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="40"
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(e.target.value)}
                        className="w-full py-1.5 px-2 bg-white border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 mb-1 block">
                        Hourly Rate (₹)
                      </label>
                      <input
                        type="number"
                        min="25"
                        max="5000"
                        value={hourlyRate}
                        onChange={(e) => setHourlyRate(e.target.value)}
                        className="w-full py-1.5 px-2 bg-white border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 cursor-pointer text-xs text-slate-600 font-medium select-none">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  onChange={(e) => setWhatsappOptIn(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 accent-teal-700 cursor-pointer"
                />
                <span>Receive WhatsApp OTPs &amp; booking notifications</span>
              </label>

              <button
                type="submit"
                disabled={isSubmittingSignup}
                className="w-full py-3 bg-gradient-to-r from-teal-700 to-teal-800 hover:from-teal-800 hover:to-teal-900 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md shadow-teal-700/20 active:scale-98 transition-all disabled:opacity-50 mt-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {isSubmittingSignup
                    ? 'Saving to Database...'
                    : selectedRole === 'provider'
                    ? 'Submit Provider Application'
                    : 'Create Free Patient Account'}
                </span>
              </button>

              <div className="pt-2 text-center">
                <p className="text-xs text-slate-600">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setLoginStep('input');
                      setLoginError(null);
                    }}
                    className="text-teal-700 font-bold hover:underline cursor-pointer"
                  >
                    Log in here →
                  </button>
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
