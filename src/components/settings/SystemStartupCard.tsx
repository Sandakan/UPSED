import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Monitor } from 'lucide-react';

export interface SystemStartupCardProps {
  isDev: boolean;
  autostartVal: boolean;
  onToggleAutostart: (val: boolean) => void;
  startMinimizedVal: boolean;
  onToggleStartMinimized: (val: boolean) => void;
  closeToMinimizeVal: boolean;
  onToggleCloseToMinimize: (val: boolean) => void;
  onDisableDevAutostart: () => Promise<void>;
}

export const SystemStartupCard: React.FC<SystemStartupCardProps> = ({
  isDev,
  autostartVal,
  onToggleAutostart,
  startMinimizedVal,
  onToggleStartMinimized,
  closeToMinimizeVal,
  onToggleCloseToMinimize,
  onDisableDevAutostart,
}) => {
  const { t } = useTranslation(['settings', 'common']);

  return (
    <div
      className="rounded-2xl p-5 shadow-sm border transition space-y-3.5"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Monitor className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:systemSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:systemSection.desc')}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5 pt-1">
        {/* Dev Mode Autostart Warning Banner */}
        {isDev && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start space-x-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-300">Development Mode Active</p>
              <p className="text-[11px] text-amber-200/80 leading-relaxed">
                {t('settings:systemSection.autostartDevNotice')}
              </p>
              {autostartVal && (
                <button
                  type="button"
                  onClick={() => void onDisableDevAutostart()}
                  className="mt-1 px-2.5 py-1 text-[11px] font-medium bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 rounded-lg text-amber-200 transition cursor-pointer"
                >
                  Clean Up Stale Autostart Entry
                </button>
              )}
            </div>
          </div>
        )}

        {/* Autostart Toggle */}
        <div
          className={`flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] ${
            isDev ? 'bg-white/[0.01] opacity-75' : 'bg-white/[0.02]'
          }`}
        >
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:systemSection.autostartTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {isDev
                ? 'Disabled in Dev Mode. Available in production release build.'
                : t('settings:systemSection.autostartDesc')}
            </p>
          </div>
          <label
            className={`relative inline-flex items-center ${
              isDev ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <input
              type="checkbox"
              checked={autostartVal}
              disabled={isDev}
              onChange={(e) => onToggleAutostart(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
          </label>
        </div>

        {/* Start Minimized Sub-option */}
        {autostartVal && (
          <div className="flex items-center justify-between p-3.5 ml-4 rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <div>
              <p className="text-xs font-semibold text-slate-200">
                {t('settings:systemSection.startMinimizedTitle')}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:systemSection.startMinimizedDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={startMinimizedVal}
                onChange={(e) => onToggleStartMinimized(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
            </label>
          </div>
        )}

        {/* Close to Minimize Toggle */}
        <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:systemSection.minimizeTrayTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:systemSection.minimizeTrayDesc')}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={closeToMinimizeVal}
              onChange={(e) => onToggleCloseToMinimize(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
          </label>
        </div>
      </div>
    </div>
  );
};
