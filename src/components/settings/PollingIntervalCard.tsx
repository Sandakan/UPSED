import React from 'react';
import { useTranslation } from 'react-i18next';
import { Clock } from 'lucide-react';
import { api } from '../../lib/tauri';

export interface PollingIntervalCardProps {
  intervalVal: number;
  onIntervalChange: (sec: number) => void;
  urgentFastPollVal: boolean;
  onToggleUrgentFastPoll: (val: boolean) => void;
}

const POLLING_OPTIONS = [2, 5, 10, 30, 60] as const;

export const PollingIntervalCard: React.FC<PollingIntervalCardProps> = ({
  intervalVal,
  onIntervalChange,
  urgentFastPollVal,
  onToggleUrgentFastPoll,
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
        <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
          <Clock className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-slate-100">
            {t('settings:pollingSection.title')}
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('settings:pollingSection.desc')}
          </p>
        </div>
      </div>

      <div className="flex items-center space-x-2.5 pt-2">
        {POLLING_OPTIONS.map((sec) => (
          <button
            key={sec}
            type="button"
            onClick={() => onIntervalChange(sec)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              intervalVal === sec
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                : 'bg-white/[0.03] border border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
            }`}
          >
            {t('settings:pollingSection.pollSeconds', { count: sec })} {sec === 10 ? '(Default)' : ''}
          </button>
        ))}
      </div>

      {/* Adaptive Urgent Event Fast-Polling Toggle */}
      <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
        <div className="pr-4">
          <h5 className="text-xs font-semibold text-slate-200">
            Adaptive Urgent Event Fast-Polling (2s Turbo)
          </h5>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
            Automatically steps up hardware polling to 2 seconds during active battery self-tests, shutdown sequences, and utility outages. Idles at your configured cadence during normal line operation. Supported on both ESP32 Bridge and Direct Serial connections.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={urgentFastPollVal}
          onClick={() => {
            const next = !urgentFastPollVal;
            onToggleUrgentFastPoll(next);
            api.setUrgentFastPoll(next).catch(console.error);
          }}
          className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
            urgentFastPollVal ? 'bg-emerald-600' : 'bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
              urgentFastPollVal ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>
    </div>
  );
};
