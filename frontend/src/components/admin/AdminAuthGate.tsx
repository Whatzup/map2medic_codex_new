import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Mail,
} from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminBootstrapStatus, AdminPrincipal } from '../../types/admin';

interface AdminAuthGateProps {
  onAuthenticated: (token: string, principal: AdminPrincipal) => void;
  onExitAdmin?: () => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  onAuthenticated,
  onExitAdmin,
}) => {
  const [bootstrapStatus, setBootstrapStatus] = useState<AdminBootstrapStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Login mode ('password' | 'otp')
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');

  // Shared credentials state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Admin Email OTP challenge state
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [otpNotice, setOtpNotice] = useState<string | null>(null);

  // 2FA challenge state
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Bootstrap TOTP reveal state before entering console
  const [pendingBootstrapSession, setPendingBootstrapSession] = useState<{
    token: string;
    principal: AdminPrincipal;
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadBootstrapStatus = async () => {
    setIsLoadingStatus(true);
    setStatusError(null);
    try {
      const status = await adminApi.getBootstrapStatus();
      setBootstrapStatus(status);
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to verify governance initialization status.');
    } finally {
      setIsLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadBootstrapStatus();
  }, []);

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim() || !email.trim() || password.length < 8) {
      setFormError('Enter full name, valid work email, and a password of at least 8 characters.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminApi.bootstrap({
        name: name.trim(),
        email: email.trim(),
        password,
        passcode: passcode.trim() || undefined,
        enable2fa: false,
      });
      if (res.accessToken && res.admin) {
        if (res.totpSetup) {
          setPendingBootstrapSession({
            token: res.accessToken,
            principal: res.admin,
            secret: res.totpSetup.secret,
            otpauthUri: res.totpSetup.otpauthUri,
          });
        } else {
          onAuthenticated(res.accessToken, res.admin);
        }
      }
    } catch (err: any) {
      setFormError(err?.message || 'Unable to claim Super Admin account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!email.trim() || !password) {
      setFormError('Enter both email/mobile/username and password.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminApi.login({ identifier: email.trim(), password });
      if (res.requires2fa && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        setTotpCode('');
      } else if (res.accessToken && res.admin) {
        onAuthenticated(res.accessToken, res.admin);
      } else {
        setFormError('Unexpected authentication response from server.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Invalid credentials or suspended account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestAdminEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setOtpNotice(null);
    if (!email.trim() || !email.includes('@')) {
      setFormError('Enter your registered administrator work email address.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminApi.requestEmailOtp(email.trim());
      setEmailOtpCode('');
      setOtpStep('verify');
      setOtpNotice(
        res?.message || `6-digit verification code sent via Email to ${email.trim()}.`
      );
    } catch (err: any) {
      setFormError(err?.message || 'Unable to send administrator Email OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyAdminEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleaned = emailOtpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setFormError('Enter the 6-digit verification code sent to your admin email.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminApi.verifyEmailOtp(email.trim(), cleaned);
      if (res.requires2fa && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        setTotpCode('');
      } else if (res.accessToken && res.admin) {
        onAuthenticated(res.accessToken, res.admin);
      } else {
        setFormError('Unexpected authentication response from server.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Invalid or expired Email OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handle2faSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setFormError(null);
    const cleaned = totpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setFormError('Enter the 6-digit authenticator code.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await adminApi.verify2fa({ challengeToken, code: cleaned });
      if (res.accessToken && res.admin) {
        onAuthenticated(res.accessToken, res.admin);
      } else {
        setFormError('Unable to verify authenticator code.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Invalid or expired authenticator code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopySecret = async () => {
    if (!pendingBootstrapSession) return;
    try {
      await navigator.clipboard.writeText(pendingBootstrapSession.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Clipboard fallback ignored safely
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col justify-between p-6">
      <div className="max-w-6xl w-full mx-auto flex items-center justify-between py-2">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#084d3e] text-white flex items-center justify-center font-extrabold text-sm">
            M2
          </div>
          <div>
            <p className="text-sm font-extrabold font-heading text-slate-900">Map2Medic Governance</p>
            <p className="text-xs text-slate-500">Clinical Operations &amp; Compliance Console</p>
          </div>
        </div>

        {onExitAdmin ? (
          <button
            type="button"
            onClick={onExitAdmin}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to App Shell</span>
          </button>
        ) : (
          <a
            href="/"
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Patient &amp; Provider App</span>
          </a>
        )}
      </div>

      <div className="w-full max-w-md mx-auto my-8 bg-white border border-slate-200 rounded-xl p-7 shadow-xs">
        {isLoadingStatus ? (
          <div className="py-12 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-[#084d3e] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-600">Checking governance initialization…</p>
          </div>
        ) : statusError ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold">
              {statusError}
            </div>
            <button
              type="button"
              onClick={loadBootstrapStatus}
              className="w-full min-h-[42px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        ) : pendingBootstrapSession ? (
          <div className="space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold font-heading text-slate-900">
                  Save Authenticator Secret
                </h1>
                <p className="text-xs text-slate-600 mt-1">
                  Super Admin account claimed. Add this TOTP secret to Google Authenticator or 1Password before continuing.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  TOTP Secret Key
                </span>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  className="text-xs font-bold text-[#084d3e] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedSecret ? 'Copied' : 'Copy Secret'}</span>
                </button>
              </div>
              <p className="font-mono-num text-sm font-bold text-slate-900 break-all select-all">
                {pendingBootstrapSession.secret}
              </p>
              <p className="text-[11px] text-slate-500 break-all font-mono-num">
                {pendingBootstrapSession.otpauthUri}
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                onAuthenticated(pendingBootstrapSession.token, pendingBootstrapSession.principal)
              }
              className="w-full min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold cursor-pointer"
            >
              Continue to Admin Console
            </button>
          </div>
        ) : bootstrapStatus?.bootstrapRequired ? (
          <form onSubmit={handleBootstrapSubmit} className="space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#084d3e]">
                First-Run Governance Setup
              </p>
              <h1 className="text-xl font-extrabold font-heading text-slate-900">
                Claim Super Admin Account
              </h1>
              <p className="text-xs text-slate-500 leading-relaxed">
                No active administrator exists in MySQL yet. Provision the initial Super Admin to unlock provider KYC and dispatch controls.
              </p>
            </div>

            {formError && (
              <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold">
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Meera Board"
                className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Work Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="governance@map2medic.com"
                className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Password (min 8 characters)</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create strong password"
                  className="w-full min-h-[42px] px-3 py-2 pr-10 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {bootstrapStatus.passcodeConfigured && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Server Setup Passcode
                </label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter configured setup passcode"
                  className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isSubmitting ? 'Provisioning Super Admin…' : 'Claim Super Admin Account'}</span>
            </button>
          </form>
        ) : challengeToken ? (
          <form onSubmit={handle2faSubmit} className="space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#084d3e]">
                Two-Factor Verification
              </p>
              <h1 className="text-xl font-extrabold font-heading text-slate-900">
                Enter Authenticator Code
              </h1>
              <p className="text-xs text-slate-500">
                Provide the 6-digit rotating code from your TOTP authenticator app for {email}.
              </p>
            </div>

            {formError && (
              <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold">
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">6-Digit Code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full min-h-[48px] px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono-num text-lg font-bold tracking-[0.35em] text-center text-slate-900 focus:outline-none focus:border-[#084d3e]"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setChallengeToken(null);
                  setFormError(null);
                }}
                className="min-h-[44px] px-4 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isSubmitting ? 'Verifying…' : 'Verify & Enter Console'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#084d3e]">
                Protected Admin Console
              </p>
              <h1 className="text-xl font-extrabold font-heading text-slate-900">
                Sign In to Governance Portal
              </h1>
              <p className="text-xs text-slate-500">
                Restricted to authorized administrators via Password or Hostinger Email OTP + TOTP 2FA.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setLoginMethod('password');
                  setOtpStep('request');
                  setFormError(null);
                  setOtpNotice(null);
                }}
                className={`min-h-[36px] rounded-md text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  loginMethod === 'password'
                    ? 'bg-white text-slate-900 shadow-2xs'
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
                  setOtpStep('request');
                  setFormError(null);
                  setOtpNotice(null);
                }}
                className={`min-h-[36px] rounded-md text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  loginMethod === 'otp'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email OTP</span>
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold">
                {formError}
              </div>
            )}

            {otpNotice && !formError && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold">
                {otpNotice}
              </div>
            )}

            {loginMethod === 'password' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Email, Mobile, or Username
                  </label>
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@map2medic.com or +91..."
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="w-full min-h-[42px] px-3 py-2 pr-10 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{isSubmitting ? 'Authenticating…' : 'Sign In'}</span>
                </button>
              </form>
            ) : otpStep === 'request' ? (
              <form onSubmit={handleRequestAdminEmailOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Registered Admin Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@map2medic.com"
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>{isSubmitting ? 'Sending Email OTP…' : 'Send 6-Digit Email OTP'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyAdminEmailOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    6-Digit Email Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus
                    required
                    value={emailOtpCode}
                    onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full min-h-[48px] px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono-num text-lg font-bold tracking-[0.35em] text-center text-slate-900 focus:outline-none focus:border-[#084d3e]"
                  />
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('request');
                      setFormError(null);
                      setOtpNotice(null);
                    }}
                    className="min-h-[44px] px-4 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 min-h-[44px] bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{isSubmitting ? 'Verifying…' : 'Verify & Enter Console'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      <div className="max-w-6xl w-full mx-auto text-center text-xs text-slate-400">
        Map2Medic Internal Operations · Role-Based Access &amp; Immutable Audit Enforcement
      </div>
    </div>
  );
};
