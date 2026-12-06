import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { AppUpdaterState } from '../lib/updater';

interface AppUpdatesCardProps {
  updater?: AppUpdaterState;
}

function formatLastChecked(iso: string | null, neverLabel: string, locale: string): string {
  if (!iso) return neverLabel;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return neverLabel;
  return parsed.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AppUpdatesCard: React.FC<AppUpdatesCardProps> = ({ updater }) => {
  const { t, i18n } = useTranslation(['settings']);
  const [notesExpanded, setNotesExpanded] = useState(false);

  if (!updater) return null;

  const {
    currentVersion,
    status,
    update,
    progress,
    error,
    autoCheckEnabled,
    lastCheckedAt,
    setAutoCheckEnabled,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  } = updater;

  const isChecking = status === 'checking';
  const isDownloading = status === 'downloading';
  const isInstalling = status === 'installing';
  const isReady = status === 'ready';
  const isBusy = isDownloading || isInstalling;

  const statusPill = (() => {
    if (update) {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>{t('settings:updates.availablePill', { version: update.version })}</span>
        </span>
      );
    }
    if (isChecking) {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 shrink-0">
          <RefreshCw className="w-3 h-3 animate-spin" />
          <span>{t('settings:updates.checkingPill')}</span>
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0">
          <AlertCircle className="w-3 h-3" />
          <span>{t('settings:updates.failedPill')}</span>
        </span>
      );
    }
    if (status === 'up-to-date') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t('settings:updates.upToDatePill')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08] shrink-0">
        <span>v{currentVersion}</span>
      </span>
    );
  })();

  return (
    <div
      className="rounded-2xl p-6 space-y-5 border"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
            <Download className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('settings:updates.title')}</h3>
            <p className="text-xs text-slate-400">
              {t('settings:updates.subtitle')}
            </p>
          </div>
        </div>
        {statusPill}
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <span className="text-[11px] text-slate-400 block">{t('settings:updates.installedVersion')}</span>
          <span className="text-sm font-semibold font-mono text-slate-100">v{currentVersion}</span>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <span className="text-[11px] text-slate-400 block">{t('settings:updates.lastChecked')}</span>
          <span className="text-sm font-medium text-slate-200 tabular-nums">
            {formatLastChecked(lastCheckedAt, t('settings:updates.never'), i18n.language)}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <span className="text-[11px] text-slate-400 block">{t('settings:updates.verification')}</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{t('settings:updates.minisignVerified')}</span>
          </span>
        </div>
      </div>

      {/* Auto-check toggle */}
      <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]">
        <div className="min-w-0">
          <span className="text-xs font-semibold text-slate-200 block">
            {t('settings:updates.autoCheckTitle')}
          </span>
          <span className="text-[11px] text-slate-400">
            {t('settings:updates.autoCheckDesc')}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCheckEnabled}
          onClick={() => setAutoCheckEnabled(!autoCheckEnabled)}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors ${
            autoCheckEnabled
              ? 'bg-emerald-500 border-emerald-400/50'
              : 'bg-white/[0.08] border-white/[0.12]'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-[1px] ${
              autoCheckEnabled ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {/* Available Update Details + Release Notes */}
      {update && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-emerald-400">
                {t('settings:updates.readyToInstall', { version: update.version })}
              </p>
              {update.date && (
                <p className="text-[11px] text-slate-400">
                  {t('settings:updates.releasedOn', { date: new Date(update.date).toLocaleDateString(i18n.language) })}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void (isReady ? installUpdate() : downloadUpdate())}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold transition cursor-pointer"
            >
              {isBusy ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {isInstalling
                      ? t('settings:updates.restarting')
                      : `${t('settings:updates.downloading')} ${progress.total > 0 ? `${progress.percent}%` : ''}`}
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {isReady
                      ? t('settings:updates.installAndRestart')
                      : t('settings:updates.downloadUpdate')}
                  </span>
                </>
              )}
            </button>
          </div>

          {isBusy && (
            <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${isInstalling ? 100 : progress.percent}%` }}
              />
            </div>
          )}

          {update.body && (
            <div>
              <button
                type="button"
                onClick={() => setNotesExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 transition cursor-pointer"
              >
                {notesExpanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>{t('settings:updates.hideReleaseNotes')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>{t('settings:updates.whatsNewVersion', { version: update.version })}</span>
                  </>
                )}
              </button>
              {notesExpanded && (
                <pre className="mt-2 p-3 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[11px] text-slate-300 whitespace-pre-wrap font-sans leading-relaxed max-h-40 overflow-y-auto custom-scrollbar">
                  {update.body}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Inline Error Callout */}
      {status === 'error' && error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-start gap-2.5 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <span className="text-[11px] text-slate-400">
          {t('settings:updates.endpointLabel')} <code className="font-mono text-slate-300">releases/latest/download/latest.json</code>
        </span>
        <button
          type="button"
          onClick={() => void checkForUpdates(true)}
          disabled={isChecking || isDownloading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-cyan-400' : ''}`} />
          <span>{isChecking ? t('settings:updates.checkingPill') : t('settings:updates.checkForUpdates')}</span>
        </button>
      </div>
    </div>
  );
};
