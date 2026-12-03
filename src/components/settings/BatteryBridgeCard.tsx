import React from 'react';
import { useTranslation } from 'react-i18next';
import { Battery } from 'lucide-react';

export interface BatteryBridgeCardProps {
  bridgeVal: boolean;
  onToggleBridge: (val: boolean) => void;
}

export const BatteryBridgeCard: React.FC<BatteryBridgeCardProps> = ({
  bridgeVal,
  onToggleBridge,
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
            <Battery className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:bridgeSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:bridgeSection.desc')}
            </p>
          </div>
        </div>
        <span className="text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          Active by Default
        </span>
      </div>

      <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <div>
          <p className="text-xs font-semibold text-slate-200">
            {t('settings:bridgeSection.bridgeToggle')}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {t('settings:bridgeSection.optInNotice')}
          </p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={bridgeVal}
            onChange={(e) => onToggleBridge(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
        </label>
      </div>
    </div>
  );
};
