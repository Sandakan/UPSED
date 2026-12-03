import React from 'react';
import { useTranslation } from 'react-i18next';
import { Languages, Monitor } from 'lucide-react';
import { AppLanguageMode } from '../../lib/i18n';

export interface LanguageCardProps {
  currentLangMode: AppLanguageMode;
  onSelectLanguage: (mode: AppLanguageMode) => void;
}

export const LanguageCard: React.FC<LanguageCardProps> = ({
  currentLangMode,
  onSelectLanguage,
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
          <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
            <Languages className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:languageSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:languageSection.desc')}
            </p>
          </div>
        </div>
        <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
          {currentLangMode === 'system' ? 'System' : currentLangMode.toUpperCase()}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        {/* System Default Option */}
        <button
          type="button"
          onClick={() => onSelectLanguage('system')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentLangMode === 'system'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
              <Monitor className="w-4 h-4" />
            </div>
            {currentLangMode === 'system' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:themeSection.systemTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:languageSection.systemDesc')}
            </p>
          </div>
        </button>

        {/* English Option */}
        <button
          type="button"
          onClick={() => onSelectLanguage('en')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentLangMode === 'en'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300 font-bold text-xs">
              EN
            </div>
            {currentLangMode === 'en' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">English</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:languageSection.enDesc')}
            </p>
          </div>
        </button>

        {/* Français Option */}
        <button
          type="button"
          onClick={() => onSelectLanguage('fr')}
          className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
            currentLangMode === 'fr'
              ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300 font-bold text-xs">
              FR
            </div>
            {currentLangMode === 'fr' && (
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">Français</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:languageSection.frDesc')}
            </p>
          </div>
        </button>
      </div>
    </div>
  );
};
