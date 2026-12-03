import React from 'react';
import { useTranslation } from 'react-i18next';
import { Activity } from 'lucide-react';

export interface GraphDownsamplingCardProps {
  downsamplingVal: number;
  onDownsamplingChange: (val: number) => void;
}

export const GraphDownsamplingCard: React.FC<GraphDownsamplingCardProps> = ({
  downsamplingVal,
  onDownsamplingChange,
}) => {
  const { t } = useTranslation(['settings', 'common']);

  return (
    <div
      className="rounded-2xl p-5 shadow-sm border transition space-y-3"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-center space-x-2.5 text-slate-200">
        <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
          <Activity className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-slate-100">
            {t('settings:downsamplingSection.title')}
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('settings:downsamplingSection.desc')}
          </p>
        </div>
      </div>

      <div className="pt-2 max-w-md">
        <label className="block text-xs font-medium text-slate-300 mb-1.5">
          {t('settings:downsamplingSection.selectLabel')}
        </label>
        <select
          value={downsamplingVal}
          onChange={(e) => onDownsamplingChange(Number(e.target.value))}
          className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-purple-500/60 transition cursor-pointer"
        >
          <option value={1500} className="bg-slate-900 text-slate-200">
            {t('settings:downsamplingSection.points1500')}
          </option>
          <option value={3000} className="bg-slate-900 text-slate-200">
            {t('settings:downsamplingSection.points3000')}
          </option>
          <option value={5000} className="bg-slate-900 text-slate-200">
            {t('settings:downsamplingSection.points5000')}
          </option>
          <option value={10000} className="bg-slate-900 text-slate-200">
            {t('settings:downsamplingSection.points10000')}
          </option>
          <option value={0} className="bg-slate-900 text-slate-200">
            {t('settings:downsamplingSection.pointsRaw')}
          </option>
        </select>
      </div>
    </div>
  );
};
