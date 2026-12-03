import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../lib/auth';
import { PrimaryButton } from '../PrimaryButton';

export const SecurityAccessCard: React.FC = () => {
  const { t } = useTranslation(['settings', 'common']);
  const auth = useAuth();

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmNewPw, setConfirmNewPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [isChangingPw, setIsChangingPw] = useState(false);
  const [pwChangeError, setPwChangeError] = useState<string | null>(null);
  const [pwChangeSuccess, setPwChangeSuccess] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwChangeError(null);
    setPwChangeSuccess(null);

    if (!currentPw) {
      setPwChangeError('Current password is required');
      return;
    }
    if (newPw.length < 8) {
      setPwChangeError('New password must be at least 8 characters');
      return;
    }
    if (newPw !== confirmNewPw) {
      setPwChangeError('New passwords do not match');
      return;
    }

    setIsChangingPw(true);
    try {
      await auth.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmNewPw('');
      setPwChangeSuccess('Password changed successfully');
      setTimeout(() => setPwChangeSuccess(null), 3000);
    } catch (err: unknown) {
      setPwChangeError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsChangingPw(false);
    }
  };

  const handleResetCredentials = async () => {
    setIsResetting(true);
    try {
      await auth.reset();
      setShowResetConfirm(false);
      toast.success(t('settings:securitySection.resetSuccess'));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(t('settings:securitySection.resetFailed', { error: msg }));
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div
      className="rounded-2xl p-5 shadow-sm border transition space-y-4"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:securitySection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:securitySection.desc')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {auth.status?.os_auth_available && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-300 border-emerald-500/20">
              {auth.status.provider_name}
            </span>
          )}
          <span
            className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${
              auth.status?.authenticated
                ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
                : !auth.status?.configured
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                : 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
            }`}
          >
            {auth.status?.authenticated
              ? 'Authenticated'
              : !auth.status?.configured
              ? 'Unconfigured'
              : 'Protected'}
          </span>
        </div>
      </div>

      {/* Current Status Row */}
      <div className="p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-200">
            {auth.status?.authenticated ? (
              (() => {
                const username = auth.status.username ?? 'admin';
                const marker = '\u0000';
                const parts = t('settings:securitySection.authenticatedAs', {
                  username: marker,
                }).split(marker);
                return (
                  <>
                    {parts[0]}
                    <span className="text-indigo-300 font-mono">{username}</span>
                    {parts[1] ?? ''}
                  </>
                );
              })()
            ) : !auth.status?.configured ? (
              t('settings:securitySection.notConfigured')
            ) : (
              t('settings:securitySection.notAuthenticated')
            )}
          </p>
          <p className="text-[11px] text-slate-400">
            {auth.status?.authenticated
              ? t('settings:securitySection.sessionActiveDesc')
              : !auth.status?.configured
              ? t('settings:securitySection.notConfiguredDesc')
              : t('settings:securitySection.notAuthenticatedDesc')}
          </p>
        </div>
        <div className="shrink-0">
          {auth.status?.authenticated ? (
            <button
              type="button"
              onClick={() => auth.logout()}
              className="px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 text-xs font-semibold transition cursor-pointer"
            >
              {t('common:buttons.logOut')}
            </button>
          ) : !auth.status?.configured && !auth.status?.os_auth_available ? (
            <PrimaryButton
              onClick={() => auth.openLoginModal()}
              icon={<KeyRound className="w-3.5 h-3.5" />}
            >
              <span>{t('settings:securitySection.setupCredentials')}</span>
            </PrimaryButton>
          ) : (
            <PrimaryButton
              onClick={() => auth.requireAuth(() => {}, 'Unlock Security Settings')}
              icon={<Lock className="w-3.5 h-3.5" />}
            >
              <span>
                {auth.status?.os_auth_available
                  ? `Unlock with ${auth.status.provider_name}`
                  : t('settings:securitySection.unlockSession')}
              </span>
            </PrimaryButton>
          )}
        </div>
      </div>

      {/* Change Password Sub-Card (Only relevant when not using OS Native Auth or if fallback password is in use) */}
      {auth.status?.configured && !auth.status?.os_auth_available && (
        <div className="p-4 rounded-xl border border-white/[0.07] bg-white/[0.02] space-y-3">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t('settings:securitySection.changePassword')}</span>
            </h5>
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              className="text-[11px] text-slate-400 hover:text-slate-200 transition flex items-center gap-1 cursor-pointer"
            >
              {showPw ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>{showPw ? 'Hide' : 'Show'}</span>
            </button>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                  {t('settings:securitySection.currentPassword')}
                </label>
                <input
                  type={showPw ? 'text' : 'password'}
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  placeholder="••••••••"
                  disabled={isChangingPw}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                  {t('settings:securitySection.newPassword')}
                </label>
                <input
                  type={showPw ? 'text' : 'password'}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="Min 8 characters"
                  disabled={isChangingPw}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                  {t('settings:securitySection.confirmNewPassword')}
                </label>
                <input
                  type={showPw ? 'text' : 'password'}
                  value={confirmNewPw}
                  onChange={(e) => setConfirmNewPw(e.target.value)}
                  placeholder="Re-enter password"
                  disabled={isChangingPw}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                />
              </div>
            </div>

            {pwChangeError && (
              <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs">
                {pwChangeError}
              </div>
            )}
            {pwChangeSuccess && (
              <div className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs">
                {pwChangeSuccess}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isChangingPw || !currentPw || !newPw || !confirmNewPw}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-950/40 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isChangingPw ? 'Updating...' : t('settings:securitySection.updatePasswordBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Danger Zone (Only relevant for fallback password store) */}
      {auth.status?.configured && !auth.status?.os_auth_available && (
        <div className="p-3.5 rounded-xl border border-rose-500/20 bg-rose-500/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-rose-300">
              {t('settings:securitySection.resetTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:securitySection.resetDesc')}
            </p>
          </div>

          {showResetConfirm ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                disabled={isResetting}
                className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-white/[0.04] border border-white/[0.08] rounded-xl transition cursor-pointer"
              >
                {t('common:buttons.cancel')}
              </button>
              <button
                type="button"
                onClick={handleResetCredentials}
                disabled={isResetting}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition shadow-lg shadow-rose-950/40 cursor-pointer"
              >
                {isResetting ? 'Resetting...' : t('settings:securitySection.confirmResetBtn')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-xl transition cursor-pointer self-start sm:self-auto"
            >
              {t('settings:securitySection.resetBtn')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
