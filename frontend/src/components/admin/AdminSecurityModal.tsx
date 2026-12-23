import React, { useState } from 'react';
import { X, ShieldCheck, Copy, KeyRound } from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminPrincipal } from '../../types/admin';

interface AdminSecurityModalProps {
  isOpen: boolean;
  token: string;
  admin: AdminPrincipal;
  onClose: () => void;
  on2faChanged: (is2faEnabled: boolean) => void;
}

export const AdminSecurityModal: React.FC<AdminSecurityModalProps> = ({
  isOpen,
  token,
  admin,
  onClose,
  on2faChanged,
}) => {
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    issuer: string;
  } | null>(null);
  const [code, setCode] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleInitSetup = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await adminApi.setup2fa(token);
      setSetupData(res);
      setCode('');
    } catch (err: any) {
      setError(err?.message || 'Unable to generate authenticator secret.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = await adminApi.enable2fa(token, code.trim());
      if (res.is2faEnabled) {
        on2faChanged(true);
        setSetupData(null);
        setCode('');
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid 6-digit code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = await adminApi.disable2fa(token, code.trim());
      if (!res.is2faEnabled) {
        on2faChanged(false);
        setCode('');
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!setupData) return;
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#084d3e]/10 text-[#084d3e] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold font-heading text-slate-900">
                Admin Security &amp; Access Scope
              </h2>
              <p className="text-xs text-slate-500">
                {admin.email} · {admin.adminRole.replace(/_/g, ' ')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-slate-900">TOTP Two-Factor Authentication</p>
              <p className="text-xs text-slate-500">
                Status:{' '}
                <span className={admin.is2faEnabled ? 'text-emerald-700 font-bold' : 'text-slate-600 font-bold'}>
                  {admin.is2faEnabled ? 'Enabled' : 'Disabled (Username & Password Only)'}
                </span>
              </p>
              {!admin.is2faEnabled && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Currently using username &amp; password only. You can enable optional TOTP 2FA anytime after launch.
                </p>
              )}
            </div>

            {!admin.is2faEnabled && !setupData && (
              <button
                type="button"
                onClick={handleInitSetup}
                disabled={isLoading}
                className="min-h-[40px] px-4 py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {isLoading ? 'Preparing…' : 'Set Up 2FA'}
              </button>
            )}
          </div>

          {setupData && !admin.is2faEnabled && (
            <form onSubmit={handleEnable} className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Authenticator Secret Key
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-xs font-bold text-[#084d3e] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="font-mono-num text-sm font-bold text-slate-900 break-all select-all">
                {setupData.secret}
              </p>
              <p className="text-[11px] text-slate-500 font-mono-num break-all">
                {setupData.otpauthUri}
              </p>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="flex-1 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-sm text-slate-900"
                />
                <button
                  type="submit"
                  disabled={isLoading}
                  className="min-h-[40px] px-4 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Activate 2FA
                </button>
              </div>
            </form>
          )}

          {admin.is2faEnabled && (
            <form onSubmit={handleDisable} className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <p className="text-xs font-semibold text-slate-700">
                To disable 2FA, confirm with your current 6-digit authenticator code:
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit TOTP"
                  className="flex-1 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-sm text-slate-900"
                />
                <button
                  type="submit"
                  disabled={isLoading}
                  className="min-h-[40px] px-4 border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Disable 2FA
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />
            <span>Granted RBAC Permissions ({admin.permissions.length})</span>
          </div>
          <p className="text-xs text-slate-500 font-mono-num leading-relaxed">
            {admin.permissions.join(' · ')}
          </p>
        </div>
      </div>
    </div>
  );
};
