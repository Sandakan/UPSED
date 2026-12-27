import React from 'react';
import { useTranslation } from 'react-i18next';

export interface VisibleRefLines {
  min: boolean;
  avg: boolean;
  max: boolean;
}

export type RefLineSeriesSelection = 'primary' | 'secondary' | 'both';

interface HistoryRefLineControlsProps {
  visibleRefLines: VisibleRefLines;
  onToggleRefLine: (key: keyof VisibleRefLines) => void;
  seriesSelection: RefLineSeriesSelection;
  onChangeSeriesSelection: (selection: RefLineSeriesSelection) => void;
  primaryLabel: string;
  secondaryLabel?: string;
  allowBothSeries: boolean;
}

export const HistoryRefLineControls: React.FC<HistoryRefLineControlsProps> = ({
  visibleRefLines,
  onToggleRefLine,
  seriesSelection,
  onChangeSeriesSelection,
  primaryLabel,
  secondaryLabel,
  allowBothSeries,
}) => {
  const { t } = useTranslation(['history']);
  const anyLineEnabled = visibleRefLines.min || visibleRefLines.avg || visibleRefLines.max;
  const hasSecondary = Boolean(secondaryLabel);

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
        {t('history:stats.refLines')}:
      </span>
      <div className="flex items-center bg-slate-950/70 border border-white/[0.08] rounded-lg p-0.5">
        {(['min', 'avg', 'max'] as const).map((key) => {
          const active = visibleRefLines[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => onToggleRefLine(key)}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                active
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {t(`history:stats.${key}`)}
            </button>
          );
        })}
      </div>

      {anyLineEnabled && hasSecondary && (
        <div className="flex items-center bg-slate-950/70 border border-white/[0.08] rounded-lg p-0.5">
          <button
            type="button"
            aria-pressed={seriesSelection === 'primary'}
            onClick={() => onChangeSeriesSelection('primary')}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition max-w-[110px] truncate ${
              seriesSelection === 'primary'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title={primaryLabel}
          >
            {primaryLabel}
          </button>
          <button
            type="button"
            aria-pressed={seriesSelection === 'secondary'}
            onClick={() => onChangeSeriesSelection('secondary')}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition max-w-[110px] truncate ${
              seriesSelection === 'secondary'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title={secondaryLabel}
          >
            {secondaryLabel}
          </button>
          {allowBothSeries && (
            <button
              type="button"
              aria-pressed={seriesSelection === 'both'}
              onClick={() => onChangeSeriesSelection('both')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition ${
                seriesSelection === 'both'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t('history:stats.both')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
