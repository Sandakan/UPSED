import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Cpu, ExternalLink, History, RefreshCw, AlertCircle, Info, Download, CheckCircle2 } from 'lucide-react';
import { getVersion } from '@tauri-apps/api/app';
import { marked } from 'marked';
import { UpsedLogo } from './UpsedLogo';
import { PrimaryButton } from './PrimaryButton';
import { APP_CHANGELOG_BLOB_URL, APP_CHANGELOG_RAW_URL, REPO_URL } from '../lib/repo';
import { AppUpdaterState } from '../lib/updater';

export interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  updater?: AppUpdaterState;
}

type AboutTab = 'overview' | 'changelog';

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose, updater }) => {
  const { t } = useTranslation(['modals', 'common']);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [activeTab, setActiveTab] = useState<AboutTab>('overview');

  // Changelog state
  const [changelogContent, setChangelogContent] = useState<string | null>(null);
  const [isChangelogLoading, setIsChangelogLoading] = useState(false);
  const [changelogError, setChangelogError] = useState<string | null>(null);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  // Fetch changelog from GitHub raw repository
  const fetchChangelog = useCallback(async () => {
    setIsChangelogLoading(true);
    setChangelogError(null);
    try {
      const res = await fetch(APP_CHANGELOG_RAW_URL);
      if (!res.ok) {
        throw new Error(t('modals:about.changelogFetchFailed', { status: res.status, statusText: res.statusText }));
      }
      const text = await res.text();
      setChangelogContent(text);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setChangelogError(msg);
    } finally {
      setIsChangelogLoading(false);
    }
  }, [t]);

  // Manage enter and exit animation lifecycle (matching DeviceConnectModal)
  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsClosing(false);
    } else if (shouldRender) {
      setIsClosing(true);
      const timer = setTimeout(() => {
        setShouldRender(false);
        setIsClosing(false);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [isOpen, shouldRender]);

  // Handle ESC key to dismiss
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm ${
        isClosing ? 'animate-backdrop-out' : 'animate-backdrop-in'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-upsed-title"
    >
      <div
        className={`w-full ${
          activeTab === 'changelog' ? 'max-w-2xl' : 'max-w-lg'
        } rounded-2xl border shadow-2xl overflow-hidden flex flex-col transition-all duration-200 ease-out ${
          isClosing ? 'animate-modal-out' : 'animate-modal-in'
        }`}
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        {/* ── Modal Header ────────────────────────────────────── */}
        <div className="p-5 border-b border-white/[0.07] flex items-start justify-between bg-black/20">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center space-x-3">
              <UpsedLogo size="lg" className="text-slate-100" />
              <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                v{appVersion}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {t('modals:about.subtitle')}
            </p>
          </div>
          <div className="flex items-center space-x-1.5">
            {activeTab === 'changelog' && (
              <button
                type="button"
                onClick={() => fetchChangelog()}
                disabled={isChangelogLoading}
                className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition cursor-pointer disabled:opacity-50"
                title={t('modals:about.refreshChangelog')}
                aria-label={t('modals:about.refreshChangelog')}
              >
                <RefreshCw
                  className={`w-4 h-4 ${isChangelogLoading ? 'animate-spin text-emerald-400' : ''}`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition cursor-pointer"
              aria-label={t('common:buttons.closeDialog')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ── Navigation Tabs ─────────────────────────────────── */}
        <div className="flex items-center px-5 border-b border-white/[0.07] bg-white/[0.01] gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex items-center space-x-1.5 px-3 py-2.5 text-xs font-medium border-b-2 -mb-[1px] transition cursor-pointer ${
              activeTab === 'overview'
                ? 'border-emerald-400 text-emerald-400 font-semibold bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.01]'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
            <span>{t('modals:about.tabs.overview')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('changelog');
              if (!changelogContent && !isChangelogLoading) {
                fetchChangelog();
              }
            }}
            className={`flex items-center space-x-1.5 px-3 py-2.5 text-xs font-medium border-b-2 -mb-[1px] transition cursor-pointer ${
              activeTab === 'changelog'
                ? 'border-emerald-400 text-emerald-400 font-semibold bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.01]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{t('modals:about.tabs.changelog')}</span>
          </button>
        </div>

        {/* ── Modal Body ──────────────────────────────────────── */}
        {activeTab === 'overview' ? (
          <div className="p-5 space-y-4 text-xs overflow-y-auto max-h-[60vh] custom-scrollbar">
            {/* Overview */}
            <p className="text-slate-300 leading-relaxed text-xs">
              {t('modals:about.overviewPrefix')}{' '}
              <strong className="text-slate-100 font-semibold">Voltronic Power</strong>{' '}
              {t('modals:about.overviewSuffix')}
            </p>

            {/* Architecture Highlights Card */}
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 space-y-1.5">
              <div className="flex items-center space-x-2 text-slate-200 font-medium">
                <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('modals:about.architectureTitle')}</span>
              </div>
              <p className="text-slate-400 text-[11px] leading-relaxed">
                {t('modals:about.architectureDesc')}
              </p>
            </div>

            {/* Technical Specifications */}
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 space-y-2">
              <div className="flex justify-between items-center py-1 border-b border-white/[0.05]">
                <span className="text-slate-400">{t('modals:about.specs.protocols')}</span>
                <span className="font-mono text-slate-200 text-[11px]">
                  Megatec, P00, P01, P02, P03, P04
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-white/[0.05]">
                <span className="text-slate-400">{t('modals:about.specs.transports')}</span>
                <span className="font-mono text-slate-200 text-[11px]">
                  {t('modals:about.specs.transportsValue')}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-white/[0.05]">
                <span className="text-slate-400">{t('modals:about.specs.database')}</span>
                <span className="font-mono text-slate-200 text-[11px]">
                  {t('modals:about.specs.databaseValue')}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-400">{t('modals:about.specs.safetyGate')}</span>
                <span className="font-mono text-emerald-400 text-[11px]">{t('modals:about.specs.safetyGateValue')}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4 overflow-y-auto max-h-[60vh] custom-scrollbar flex-1">
            {isChangelogLoading ? (
              <div className="py-20 flex flex-col items-center justify-center space-y-3 text-slate-400">
                <RefreshCw className="w-7 h-7 animate-spin text-emerald-400" />
                <span className="text-xs">{t('modals:about.loadingChangelog')}</span>
              </div>
            ) : changelogError ? (
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 space-y-3">
                <div className="flex items-center space-x-2.5 text-red-400">
                  <AlertCircle className="w-5 h-5 flex-shrink-0" />
                  <span className="text-xs font-semibold">{t('modals:about.changelogErrorTitle')}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{changelogError}</p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => fetchChangelog()}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 transition cursor-pointer"
                  >
                    {t('modals:about.retryConnection')}
                  </button>
                </div>
              </div>
            ) : changelogContent ? (
              <div
                className="changelog-markdown text-xs text-slate-300 leading-relaxed"
                dangerouslySetInnerHTML={{
                  __html: marked.parse(changelogContent, { gfm: true, breaks: true }) as string,
                }}
              />
            ) : null}
          </div>
        )}

        {/* ── Footer Actions ──────────────────────────────────── */}
        <div className="p-4 bg-black/30 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <a
              href={activeTab === 'changelog' ? APP_CHANGELOG_BLOB_URL : REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center space-x-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-xl border border-white/[0.08] transition cursor-pointer"
            >
              <span>{activeTab === 'changelog' ? t('modals:about.viewOnGithub') : t('modals:about.githubRepo')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </a>

            {updater && (
              updater.update ? (
                updater.status === 'ready' || updater.status === 'installing' ? (
                  <button
                    type="button"
                    onClick={() => void updater.installUpdate()}
                    disabled={updater.status === 'installing'}
                    className="flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl border border-emerald-400/30 transition cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {updater.status === 'installing'
                        ? t('modals:about.installing')
                        : t('modals:about.installAndRestart')}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void updater.downloadUpdate()}
                    disabled={updater.status === 'downloading'}
                    className="flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-xl border border-emerald-500/30 transition cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {updater.status === 'downloading'
                        ? t('modals:about.downloading', { percent: updater.progress.percent })
                        : t('modals:about.downloadUpdate', { version: updater.update.version })}
                    </span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => void updater.checkForUpdates(true)}
                  disabled={updater.status === 'checking'}
                  className="flex items-center space-x-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-xl border border-white/[0.08] transition cursor-pointer disabled:opacity-60"
                  title={updater.error ?? undefined}
                >
                  {updater.status === 'checking' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  ) : updater.status === 'up-to-date' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>
                    {updater.status === 'checking'
                      ? t('modals:about.checking')
                      : updater.status === 'up-to-date'
                      ? t('modals:about.upToDate')
                      : updater.status === 'error'
                      ? t('modals:about.checkFailed')
                      : t('modals:about.checkForUpdates')}
                  </span>
                </button>
              )
            )}
          </div>

          <PrimaryButton onClick={onClose} size="md">
            {t('common:buttons.close')}
          </PrimaryButton>
          {updater?.status === 'error' && updater.error && (
            <p className="w-full text-[11px] text-rose-400 pt-1 break-words">
              {updater.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AboutModal;
