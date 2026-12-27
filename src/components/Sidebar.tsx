import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Sliders,
  Wrench,
  History,
  Settings,
  Bell,
  Info,
  Cpu,
  ShieldCheck,
  Lock,
  Stethoscope,
  HelpCircle,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { UnlockStage } from '../lib/types';
import { UpsedLogo } from './UpsedLogo';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  safetyStage: UnlockStage;
  criticalCount: number;
  warningCount: number;
  onOpenAbout?: () => void;
  onOpenDiagnosticsHelp?: () => void;
}

const NAV_GROUPS = [
  {
    id: 'monitoring',
    label: 'MONITORING',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: Activity },
      { id: 'control',   label: 'Hardware Control', icon: Sliders },
    ],
  },
  {
    id: 'control',
    label: 'CONTROL',
    items: [
      { id: 'config',   label: 'Configuration',   icon: Wrench  },
      { id: 'history',  label: 'History & Graphs', icon: History },
      { id: 'iot',      label: 'IoT Bridge',       icon: Cpu     },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onTabChange,
  safetyStage: _safetyStage,
  criticalCount,
  warningCount,
  onOpenAbout,
  onOpenDiagnosticsHelp,
}) => {
  const { t } = useTranslation(['nav', 'common', 'diagnostics']);
  const auth = useAuth();

  // Badge: red for critical, amber for warning-only
  const badgeCount = criticalCount > 0 ? criticalCount : warningCount;
  const badgeColor = criticalCount > 0
    ? 'bg-rose-500 text-white'
    : 'bg-amber-500 text-black';

  const navItemStyle = (isActive: boolean) =>
    isActive
      ? {
          backgroundColor: 'var(--surface-active)',
          border: '1px solid var(--border-active)',
        }
      : {
          border: '1px solid transparent',
        };

  return (
    <aside
      className="w-64 flex flex-col h-screen select-none shrink-0"
      style={{ backgroundColor: 'var(--sidebar-bg)' }}
    >
      {/* ── Brand ───────────────────────────────────────────── */}
      <div className="px-4 pt-5 pb-3 flex items-center">
        <UpsedLogo size="lg" className="text-slate-100" />
      </div>

      {/* ── Main Navigation ──────────────────────────────────── */}
      <nav className="flex-1 px-3 py-2 space-y-5 overflow-y-auto sidebar-nav">
        {NAV_GROUPS.map((group) => (
          <div key={group.id}>
            <p className="text-[10px] uppercase tracking-widest text-slate-400 font-semibold px-3 mb-1.5 select-none">
              {t(`nav:groups.${group.id}` as any)}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onTabChange(item.id)}
                    className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'text-white'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                    }`}
                    style={navItemStyle(isActive)}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
                    />
                    <span>{t(`nav:items.${item.id}` as any)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* ── Divider ─────────────────────────────────────────── */}
      <div style={{ height: '1px', backgroundColor: 'var(--border-subtle)', margin: '0 12px' }} />

      {/* ── Footer Nav: Events + Settings ───────────────────── */}
      <div className="px-3 py-3 space-y-1">
        {/* Events */}
        {(() => {
          const isActive = currentTab === 'events';
          return (
            <button
              onClick={() => onTabChange('events')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                isActive
                  ? 'text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
              }`}
              style={navItemStyle(isActive)}
            >
              <div className="flex items-center space-x-3">
                <Bell
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
                />
                <span>{t('nav:items.events')}</span>
              </div>
              {badgeCount > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-none ${badgeColor}`}
                >
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              )}
            </button>
          );
        })()}

        {/* Diagnostics */}
        {(() => {
          const isActive = currentTab === 'diagnostics';
          return (
            <div
              className={`w-full flex items-center gap-1 rounded-xl pr-1.5 transition-all ${
                isActive
                  ? 'text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
              }`}
              style={navItemStyle(isActive)}
            >
              <button
                type="button"
                onClick={() => onTabChange('diagnostics')}
                className="flex-1 min-w-0 flex items-center space-x-3 px-3 py-2 text-sm font-medium text-left cursor-pointer"
              >
                <Stethoscope
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
                />
                <span className="truncate">{t('nav:items.diagnostics')}</span>
              </button>
              {onOpenDiagnosticsHelp && (
                <button
                  type="button"
                  onClick={onOpenDiagnosticsHelp}
                  aria-label={t('diagnostics:helpModal.triggerAriaLabel')}
                  title={t('diagnostics:helpModal.triggerTooltip')}
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-slate-400 hover:text-emerald-300 hover:bg-white/[0.08] border border-transparent hover:border-white/[0.12] transition cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })()}

        {/* Settings */}
        {(() => {
          const isActive = currentTab === 'settings';
          return (
            <button
              onClick={() => onTabChange('settings')}
              className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                isActive
                  ? 'text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
              }`}
              style={navItemStyle(isActive)}
            >
              <Settings
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}
              />
              <span>{t('nav:items.settings')}</span>
            </button>
          );
        })()}

        {/* About Modal Trigger */}
        {onOpenAbout && (
          <button
            type="button"
            onClick={onOpenAbout}
            className="w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer text-slate-300 hover:text-white hover:bg-white/[0.04]"
            style={navItemStyle(false)}
          >
            <Info className="w-4 h-4 shrink-0 text-slate-400" />
            <span>{t('nav:items.about')}</span>
          </button>
        )}
      </div>

      {/* ── Safety Gate / Auth Barrier ───────────────────────── */}
      <div
        className="px-3 py-2"
        style={{ borderTop: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold">
            {t('nav:safetyGate.title')}
          </span>
          {auth.status?.authenticated ? (
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
          ) : (
            <Lock className="w-3.5 h-3.5 text-slate-500" />
          )}
        </div>
        {auth.status?.authenticated ? (
          <div className="flex items-center justify-between px-2 py-1 rounded-md border border-indigo-700/40 bg-indigo-950/60 text-[10.5px]">
            <span className="font-medium text-indigo-300 truncate max-w-[120px] font-mono">
              {auth.status.username}
            </span>
            <button
              onClick={() => auth.logout()}
              className="text-[10px] text-indigo-400 hover:text-indigo-200 transition cursor-pointer"
              title={t('nav:safetyGate.logOutTitle')}
            >
              {t('nav:safetyGate.logOut')}
            </button>
          </div>
        ) : !auth.status?.configured && !auth.status?.os_auth_available ? (
          <button
            onClick={() => auth.openLoginModal()}
            className="w-full text-center px-2 py-1 rounded-md border border-amber-700/40 bg-amber-950/60 text-[10.5px] font-medium text-amber-300 hover:bg-amber-900/60 transition cursor-pointer"
          >
            {t('nav:safetyGate.setupRequired')}
          </button>
        ) : (
          <button
            onClick={() => auth.requireAuth(() => {}, t('nav:safetyGate.unlockPrompt'))}
            className="w-full text-center px-2 py-1 rounded-md border border-white/[0.08] bg-white/[0.04] text-[10.5px] font-medium text-slate-300 hover:bg-white/[0.08] transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Lock className="w-3 h-3 text-slate-400" />
            <span>{t('nav:safetyGate.protectedUnlock')}</span>
          </button>
        )}
      </div>
    </aside>
  );
};
