import React from 'react';
import { useTranslation } from 'react-i18next';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ThemeMode } from '../../lib/types';

export interface AppearanceCardProps {
  currentTheme: ThemeMode;
  onSelectTheme: (mode: ThemeMode) => void;
  outageHighlightsVal: boolean;
  onToggleOutageHighlights: (val: boolean) => void;
}

export const AppearanceCard: React.FC<AppearanceCardProps> = ({
  currentTheme,
  onSelectTheme,
  outageHighlightsVal,
  onToggleOutageHighlights,
}) => {
  const { t } = useTranslation(['settings', 'common']);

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
          <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Sun className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:themeSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:themeSection.desc')}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
          {currentTheme === 'system'
            ? t('settings:themeSection.syncingOs')
            : t('settings:themeSection.modeLabel', { mode: currentTheme })}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        {/* System Option */}
        <button
          type="button"
          onClick={() => onSelectTheme('system')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentTheme === 'system'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
              <Monitor className="w-4 h-4" />
            </div>
            {currentTheme === 'system' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:themeSection.systemTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:themeSection.systemDesc')}
            </p>
          </div>
        </button>

        {/* Dark Option */}
        <button
          type="button"
          onClick={() => onSelectTheme('dark')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentTheme === 'dark'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
              <Moon className="w-4 h-4" />
            </div>
            {currentTheme === 'dark' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:themeSection.darkTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:themeSection.darkDesc')}
            </p>
          </div>
        </button>

        {/* Light Option */}
        <button
          type="button"
          onClick={() => onSelectTheme('light')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentTheme === 'light'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
              <Sun className="w-4 h-4" />
            </div>
            {currentTheme === 'light' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:themeSection.lightTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:themeSection.lightDesc')}
            </p>
          </div>
        </button>
      </div>

      {/* Outage Highlights on Graphs Toggle */}
      <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <div>
          <p className="text-xs font-semibold text-slate-200">
            {t('settings:themeSection.outageHighlightsTitle')}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {t('settings:themeSection.outageHighlightsDesc')}
          </p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={outageHighlightsVal}
            onChange={(e) => onToggleOutageHighlights(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
        </label>
      </div>
    </div>
  );
};
