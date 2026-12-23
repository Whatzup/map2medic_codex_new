import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Smartphone,
  ChevronRight,
  AlertCircle,
  ArrowLeft,
  MessageCircle,
  Mail,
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
import { useCareX } from '../../context/CareXContext';
import { UserRole } from '../../types/carex';

interface AuthScreenProps {
  onLoginSuccess: (role?: UserRole) => void;
  onGoToRoleSelection: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onLoginSuccess,
  onGoToRoleSelection,
}) => {
  const {
    authCapabilities,
    loginWithPassword,
    requestLoginOtp,
    loginWithOtp,
    loginWithFirebaseIdToken,
    forgotPasswordOtp,
    resetPasswordWithOtp,
  } = useCareX();

  const [useOtp, setUseOtp] = useState<boolean>(false);
  const [forgotMode, setForgotMode] = useState<'none' | 'request' | 'reset'>('none');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [mobileChannel, setMobileChannel] = useState<'whatsapp' | 'sms'>(
    isWhatsAppOtpEnabled ? 'whatsapp' : 'sms'
  );
  const [activeChannel, setActiveChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [firebaseConfirm, setFirebaseConfirm] = useState<ConfirmationResult | null>(null);

  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const isEmailInput = identifier.includes('@');
  const whatsappAvailable =
    isWhatsAppOtpEnabled && (authCapabilities ? authCapabilities.whatsappOtp : true);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (!identifier.trim() || !password) {
      setAuthError('Enter your email/mobile number and password.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await loginWithPassword(identifier.trim(), password);
      if (!res.success) {
        setAuthError(res.error || 'Invalid credentials.');
        return;
      }
      onLoginSuccess(res.role);
    } catch (err: any) {
      setAuthError(err?.message || 'Sign-in failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setAuthError(null);
    setAuthNotice(null);
    if (!identifier.trim()) {
      setAuthError('Enter your email or mobile number first.');
      return;
    }

    const chosenChannel: 'email' | 'whatsapp' | 'sms' = isEmailInput
      ? 'email'
      : whatsappAvailable
      ? mobileChannel
      : 'sms';

    setIsLoading(true);
    try {
      const res = await requestLoginOtp(identifier.trim(), chosenChannel);
      if (!res.success) {
        setAuthError(res.error || 'Unable to send verification code.');
        return;
      }

      const resolvedCh = res.channel || chosenChannel;
      setActiveChannel(resolvedCh);

      if (res.mode === 'firebase_client') {
        if (!auth || !isFirebaseConfigured) {
          setAuthError('SMS verification is not configured on this client yet.');
          return;
        }
        const verifier = new RecaptchaVerifier(auth, 'onboarding-recaptcha-container', {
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
      setOtpStep('verify');
      setAuthNotice(
        res.message ||
          `Enter the 6-digit verification code sent via ${resolvedCh.toUpperCase()}.`
      );
    } catch (err: any) {
      setAuthError(err?.message || 'Unable to request verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setAuthError('Please enter the 6-digit verification code.');
      return;
    }

    setIsLoading(true);
    try {
      if (firebaseConfirm) {
        const cred = await firebaseConfirm.confirm(otpCode.trim());
        const idToken = await cred.user.getIdToken();
        const res = await loginWithFirebaseIdToken(idToken, 'patient');
        if (!res.success) {
          setAuthError(res.error || 'Phone verification exchange failed.');
          return;
        }
        onLoginSuccess(res.role);
        return;
      }

      const ok = await loginWithOtp(identifier.trim(), 'patient', otpCode.trim(), activeChannel);
      if (!ok) {
        setAuthError('Incorrect or expired 6-digit verification code.');
        return;
      }
      onLoginSuccess();
    } catch (err: any) {
      setAuthError(err?.message || 'Verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    if (forgotMode === 'request') {
      if (!identifier.trim()) {
        setAuthError('Enter your registered email or mobile number.');
        return;
      }
      const chosenChannel = isEmailInput ? 'email' : mobileChannel;
      setIsLoading(true);
      try {
        const res = await forgotPasswordOtp(identifier.trim(), chosenChannel);
        if (!res.success) {
          setAuthError(res.error || 'Could not send reset code.');
          return;
        }
        setActiveChannel(res.channel || chosenChannel);
        setOtpCode('');
        setNewPassword('');
        setForgotMode('reset');
        setAuthNotice(res.message || 'Enter the 6-digit reset code and choose a new password.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (forgotMode === 'reset') {
      if (!/^\d{6}$/.test(otpCode.trim())) {
        setAuthError('Enter the 6-digit verification code.');
        return;
      }
      if (newPassword.length < 8) {
        setAuthError('New password must be at least 8 characters.');
        return;
      }
      setIsLoading(true);
      try {
        const res = await resetPasswordWithOtp(
          identifier.trim(),
          otpCode.trim(),
          newPassword,
          activeChannel
        );
        if (!res.success) {
          setAuthError(res.error || 'Could not reset password.');
          return;
        }
        setForgotMode('none');
        setUseOtp(false);
        setPassword('');
        setOtpCode('');
        setAuthNotice(res.message || 'Password updated. You can now sign in with your new password.');
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleSocialLogin = async (providerType: 'google' | 'apple') => {
    if (!auth || !isFirebaseConfigured) {
      setAuthError('Federated sign-in is not configured in this environment.');
      return;
    }
    setAuthError(null);
    setAuthNotice(null);
    setIsLoading(true);
    try {
      const provider = providerType === 'google' ? googleProvider : appleProvider;
      const result = await signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();
      const exchanged = await loginWithFirebaseIdToken(idToken, 'patient');
      if (!exchanged.success) {
        setAuthError(exchanged.error || 'Social sign-in could not be verified.');
        return;
      }
      onLoginSuccess(exchanged.role);
    } catch (err: any) {
      setAuthError(err?.message || 'Social sign-in was cancelled or failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] sm:min-h-[680px] w-full bg-gradient-to-b from-[#042d22] via-[#03251c] to-[#021b14] text-white flex flex-col justify-between px-6 py-7 sm:px-8 sm:py-8 select-none animate-in fade-in duration-200">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-between gap-6">
        <div className="text-center space-y-2 pt-2">
          <div className="flex items-center justify-center">
            <div className="bg-white rounded-2xl px-4 py-2.5 shadow-[0_0_28px_rgba(16,185,129,0.28)] inline-flex items-center justify-center">
              <img
                src="/map2medic_logo.jpeg"
                alt="map2medic logo"
                className="h-10 sm:h-11 w-auto object-contain rounded-lg"
              />
            </div>
          </div>

          <div className="pt-1">
            <h1 className="text-2xl sm:text-[26px] font-extrabold text-white tracking-tight font-heading leading-tight">
              Map2Medic
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[#10b981] mt-0.5">
              {forgotMode !== 'none' ? 'Reset your account password' : 'Login to access'}
            </p>
          </div>
        </div>

        <div className="space-y-4 my-auto">
          {authError && (
            <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-400/40 text-rose-100 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {authNotice && !authError && (
            <div className="p-3 rounded-xl bg-emerald-950/70 border border-emerald-400/40 text-emerald-100 text-xs font-semibold">
              {authNotice}
            </div>
          )}

          {forgotMode !== 'none' ? (
            <form onSubmit={handleForgotSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-white/95 block">
                  Registered Email or Mobile
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter email or +91 phone"
                  disabled={forgotMode === 'reset'}
                  className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-sm focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 focus:border-[#10b981] font-medium"
                />
              </div>

              {forgotMode === 'reset' && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">6-Digit OTP</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-sm font-mono-num tracking-widest focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 font-bold"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">New Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-sm focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 font-medium"
                    />
                  </div>
                </>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode('none');
                    setAuthError(null);
                    setAuthNotice(null);
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-[#154539]/70 border border-emerald-400/25 text-xs font-bold text-emerald-100 flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 min-h-[46px] bg-[#10b981] hover:bg-[#0ea572] text-[#022c22] font-extrabold text-sm rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {isLoading
                    ? 'Processing...'
                    : forgotMode === 'request'
                    ? 'Send Reset Code'
                    : 'Update Password'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0a382b]/90 rounded-full border border-emerald-400/20">
                <button
                  type="button"
                  onClick={() => {
                    setUseOtp(false);
                    setOtpStep('request');
                    setAuthError(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    !useOtp
                      ? 'bg-[#10b981] text-[#022c22] shadow-sm'
                      : 'text-emerald-100/80 hover:text-white'
                  }`}
                >
                  Password Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUseOtp(true);
                    setOtpStep('request');
                    setAuthError(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    useOtp
                      ? 'bg-[#10b981] text-[#022c22] shadow-sm'
                      : 'text-emerald-100/80 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>6-Digit OTP</span>
                </button>
              </div>

              {!useOtp ? (
                <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">
                      Email / Mobile Phone
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter email or +91 phone"
                      className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-sm focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 focus:border-[#10b981] transition-all font-medium"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">Password</label>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl pl-4 pr-11 py-2.5 text-sm focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 focus:border-[#10b981] transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#10b981] hover:text-emerald-300 cursor-pointer rounded-lg"
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <label className="flex items-center gap-2 cursor-pointer text-xs text-white/90 font-medium select-none min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-emerald-400/40 text-[#10b981] focus:ring-[#10b981] accent-[#10b981] cursor-pointer"
                      />
                      <span>Remember me</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode('request');
                        setAuthError(null);
                        setAuthNotice(null);
                      }}
                      className="text-xs font-bold text-[#10b981] hover:underline cursor-pointer min-h-[34px] px-1"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full min-h-[48px] py-3 bg-[#10b981] hover:bg-[#0ea572] active:scale-[0.98] text-[#022c22] font-extrabold text-sm rounded-xl shadow-[0_8px_24px_rgba(16,185,129,0.28)] transition-all cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60"
                  >
                    {isLoading ? (
                      <span>Signing in...</span>
                    ) : (
                      <>
                        <span>Login</span>
                        <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                      </>
                    )}
                  </button>
                </form>
              ) : otpStep === 'request' ? (
                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">
                      Email / Mobile Phone
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter email or +919876543210"
                      className="w-full min-h-[46px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-sm focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 focus:border-[#10b981] transition-all font-medium"
                    />
                  </div>

                  {!isEmailInput && identifier.trim().length > 0 && (
                    <div className="flex gap-2">
                      {whatsappAvailable && (
                        <button
                          type="button"
                          onClick={() => setMobileChannel('whatsapp')}
                          className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                            mobileChannel === 'whatsapp'
                              ? 'bg-emerald-500/25 border-[#10b981] text-white'
                              : 'bg-[#154539]/60 border-emerald-400/20 text-emerald-100/75'
                          }`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp OTP</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setMobileChannel('sms')}
                        className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                          mobileChannel === 'sms' || !whatsappAvailable
                            ? 'bg-emerald-500/25 border-[#10b981] text-white'
                            : 'bg-[#154539]/60 border-emerald-400/20 text-emerald-100/75'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>SMS OTP</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleRequestOtp}
                    disabled={isLoading}
                    className="w-full min-h-[48px] py-3 bg-[#10b981] hover:bg-[#0ea572] text-[#022c22] font-extrabold text-sm rounded-xl shadow-[0_8px_24px_rgba(16,185,129,0.28)] transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {isEmailInput && <Mail className="w-4 h-4" />}
                    <span>
                      {isLoading
                        ? 'Sending Code...'
                        : isEmailInput
                        ? 'Send Email OTP'
                        : whatsappAvailable && mobileChannel === 'whatsapp'
                        ? 'Send WhatsApp OTP'
                        : 'Send SMS OTP'}
                    </span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3.5 animate-in fade-in duration-150">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-white/95 block">
                      6-Digit {activeChannel.toUpperCase()} OTP Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoFocus
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full min-h-[48px] bg-[#154539]/75 border border-emerald-400/25 text-white placeholder:text-emerald-100/45 rounded-xl px-4 py-2.5 text-lg text-center font-mono-num tracking-[0.4em] focus:bg-[#195043] focus:outline-none focus:ring-2 focus:ring-[#10b981]/50 focus:border-[#10b981] transition-all font-bold"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStep('request');
                        setAuthError(null);
                      }}
                      className="min-h-[46px] px-4 rounded-xl bg-[#154539]/70 border border-emerald-400/25 text-xs font-bold text-emerald-100 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="flex-1 min-h-[46px] bg-[#10b981] hover:bg-[#0ea572] text-[#022c22] font-extrabold text-sm rounded-xl cursor-pointer disabled:opacity-60"
                    >
                      {isLoading ? 'Verifying...' : 'Verify & Login'}
                    </button>
                  </div>
                </form>
              )}

              <div id="onboarding-recaptcha-container" />

              {isFirebaseConfigured && (
                <div className="space-y-3 pt-1">
                  <div className="relative flex items-center justify-end">
                    <div className="border-t border-emerald-400/20 w-full" />
                    <span className="bg-[#03241b] pl-3 text-[10px] font-bold text-emerald-100/55 uppercase tracking-wider shrink-0">
                      Or login with
                    </span>
                  </div>

                  <div className={`grid gap-3 ${isAppleLoginEnabled ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    <button
                      type="button"
                      onClick={() => handleSocialLogin('google')}
                      disabled={isLoading}
                      className="min-h-[44px] bg-[#154539]/70 hover:bg-[#1a5445] border border-emerald-400/25 text-white font-bold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-60"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                        <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.3 9 5 12 5z" />
                        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z" />
                        <path fill="#FBBC05" d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 12.3 0 15s.7 5.3 1.9 7.7l3.7-2.9c-.8-.7-1.3-1.6-1.3-2.6z" />
                        <path fill="#34A853" d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.3-6.4-5.2L1.9 16C3.7 19.7 7.5 23 12 23z" />
                      </svg>
                      <span>Continue with Google</span>
                    </button>

                    {isAppleLoginEnabled && (
                      <button
                        type="button"
                        onClick={() => handleSocialLogin('apple')}
                        disabled={isLoading}
                        className="min-h-[44px] bg-[#154539]/70 hover:bg-[#1a5445] border border-emerald-400/25 text-white font-bold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-60"
                      >
                        <svg className="w-4 h-4 fill-current text-white shrink-0" viewBox="0 0 24 24">
                          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.34c.66-.82 1.11-1.96.99-3.1-.96.04-2.12.64-2.8 1.44-.61.71-1.14 1.87-1 3 1.07.08 2.15-.52 2.81-1.34z" />
                        </svg>
                        <span>Continue with Apple</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="text-center pt-2">
          <p className="text-xs text-white/80 font-medium">
            Don&apos;t have an account?{' '}
            <button
              type="button"
              onClick={onGoToRoleSelection}
              className="text-[#10b981] font-bold hover:underline cursor-pointer ml-1 inline-flex items-center gap-0.5 min-h-[34px]"
            >
              <span>Sign Up &amp; Select Role</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
