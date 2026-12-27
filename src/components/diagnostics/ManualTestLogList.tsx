import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ManualStageTestEntry, PhysicalObservation } from '../../lib/types';

export interface ManualTestLogListProps {
  entries: ManualStageTestEntry[];
  onUpdateObservation: (id: string, obs: PhysicalObservation, note: string) => void;
}

const OBSERVATION_CHOICES = ['Expected', 'NoEffect', 'Unexpected'] as const;

export const ManualTestLogList: React.FC<ManualTestLogListProps> = ({
  entries,
  onUpdateObservation,
}) => {
  const { t } = useTranslation(['diagnostics']);

  if (entries.length === 0) return null;

  return (
    <div className="space-y-2 pt-2 border-t border-white/[0.08]">
      <div className="text-xs font-semibold text-slate-200">
        {t('diagnostics:bench.resultsTitle', { count: entries.length })}
      </div>
      {entries.map((entry) => (
        <div
          key={entry.id}
          className="p-3 rounded-xl border border-white/[0.08] bg-black/25 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono">
              <span className="px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50 text-[10px]">
                {entry.stage}
              </span>
              <span className="font-semibold text-slate-100">{entry.command_code}</span>
              <span className="font-sans text-slate-400">{entry.parameter_summary}</span>
            </div>
            <span className="text-[10.5px] font-semibold text-emerald-300">{entry.outcome}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {OBSERVATION_CHOICES.map((obs) => (
              <button
                key={obs}
                type="button"
                onClick={() => onUpdateObservation(entry.id, obs, entry.observation_note ?? '')}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-medium border cursor-pointer ${
                  entry.observation === obs
                    ? 'border-emerald-500 bg-emerald-950/50 text-emerald-200'
                    : 'border-white/[0.08] text-slate-400 hover:text-slate-200'
                }`}
              >
                {t(`diagnostics:bench.obs.${obs}`)}
              </button>
            ))}
            <input
              type="text"
              value={entry.observation_note ?? ''}
              onChange={(e) => onUpdateObservation(entry.id, entry.observation, e.target.value)}
              placeholder={t('diagnostics:bench.obsNotePlaceholder')}
              className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg bg-slate-900 border border-white/[0.1] text-[11px] text-slate-200"
            />
          </div>
        </div>
      ))}
    </div>
  );
};
