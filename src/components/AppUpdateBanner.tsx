import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, RefreshCw, X, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { AppUpdaterState } from '../lib/updater';

interface AppUpdateBannerProps {
  updater: AppUpdaterState;
}

export const AppUpdateBanner: React.FC<AppUpdateBannerProps> = ({ updater }) => {
  const { t } = useTranslation(['settings']);
  const { update, status, progress, error, dismissed, dismiss, downloadUpdate, installUpdate } = updater;
  const [notesOpen, setNotesOpen] = useState(false);

  if (!update || dismissed) return null;

  const isDownloading = status === 'downloading';
  const isInstalling = status === 'installing';
  const isReady = status === 'ready';
  const isBusy = isDownloading || isInstalling;

  return (
    <div
      className="relative overflow-hidden border-b text-xs"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Slim left emerald accent bar */}
      <div className="absolute top-0 left-0 bottom-0 w-1 bg-emerald-500" />

      <div className="px-4 py-2.5 pl-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2.5 min-w-0">
          <span className="inline-flex items-center justify-center p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 shrink-0">
            {isBusy ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : status === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
          </span>
          <div className="min-w-0">
            <span className="font-semibold text-slate-100">
              {t('settings:updates.bannerAvailable', { version: update.version })}
            </span>
            {status === 'downloading' && (
              <span className="ml-2 text-slate-300 font-mono tabular-nums">
                {t('settings:updates.downloadingProgress', { percent: progress.total > 0 ? `${progress.percent}%` : '' })}
              </span>
            )}
            {status === 'ready' && (
              <span className="ml-2 text-emerald-400 font-medium">{t('settings:updates.downloadedReady')}</span>
            )}
            {status === 'installing' && (
              <span className="ml-2 text-emerald-500 font-medium">{t('settings:updates.restartingBanner')}</span>
            )}
            {status === 'error' && error && (
              <span className="ml-2 text-rose-400 truncate">{error}</span>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          {update.body && (
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] font-medium transition cursor-pointer"
            >
              <span>{t('settings:updates.whatsNew')}</span>
              {notesOpen ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void (isReady ? installUpdate() : downloadUpdate())}
            disabled={isBusy}
            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold transition cursor-pointer"
          >
            {isInstalling
              ? t('settings:updates.restarting')
              : isDownloading
              ? t('settings:updates.updating')
              : isReady
              ? t('settings:updates.installAndRestart')
              : t('settings:updates.downloadUpdate')}
          </button>
          {!isBusy && (
            <button
              type="button"
              onClick={dismiss}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition cursor-pointer"
              aria-label={t('settings:updates.dismissNotification')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {notesOpen && update.body && (
        <div className="px-5 pb-3 pt-0.5">
          <pre className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[11px] text-slate-300 whitespace-pre-wrap font-sans leading-relaxed max-h-32 overflow-y-auto custom-scrollbar">
            {update.body}
          </pre>
        </div>
      )}

      {/* Slim download progress bar */}
      {isBusy && (
        <div className="w-full h-[2px] bg-white/[0.06]">
          <div
            className="h-full bg-emerald-500 transition-all duration-200"
            style={{ width: `${isInstalling ? 100 : progress.percent}%` }}
          />
        </div>
      )}
    </div>
  );
};
