import React from 'react';
import { useTranslation } from 'react-i18next';
import { HelpCircle, ZoomIn } from 'lucide-react';
import { SeriesStats, formatStatValue } from '../lib/chartStats';
import { formatChartTooltipTimestamp } from '../lib/time';

export interface HistorySeriesStatConfig {
  id: string;
  label: string;
  unit: string;
  color: string;
  stats: SeriesStats | null;
}

type MetricKey = 'min' | 'avg' | 'max' | 'latest' | 'spread' | 'median' | 'p95';

const CORE_METRICS: MetricKey[] = ['min', 'avg', 'max', 'latest'];
const SECONDARY_METRICS: MetricKey[] = ['spread', 'median', 'p95'];

interface HistoryChartStatsStripProps {
  series: HistorySeriesStatConfig[];
  isZoomed?: boolean;
  section?: 'core' | 'secondary';
}

function getTooltipAlignClass(
  index: number,
  total: number,
  isRightSide: boolean
): string {
  if (isRightSide && index >= total - 2) return 'right-0';
  if (!isRightSide && index === 0) return 'left-0';
  if (index >= total - 1) return 'right-0';
  return 'left-1/2 -translate-x-1/2';
}

export const HistoryChartStatsStrip: React.FC<HistoryChartStatsStripProps> = ({
  series,
  isZoomed = false,
  section = 'core',
}) => {
  const { t } = useTranslation(['history']);

  const hasAnyStats = series.some((s) => s.stats !== null);
  if (!hasAnyStats) return null;

  const metricKeys = section === 'core' ? CORE_METRICS : SECONDARY_METRICS;
  const openUpward = section === 'secondary';

  return (
    <div className="space-y-1 px-1">
      {section === 'core' && isZoomed && (
        <div className="flex items-center pb-0.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-950/70 border border-cyan-500/40 text-cyan-300 font-medium text-[10px]">
            <ZoomIn className="w-3 h-3" />
            <span>{t('history:stats.zoomedWindow')}</span>
          </span>
        </div>
      )}

      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-x-6 gap-y-1.5">
        {series.map((item, seriesIdx) => {
          if (!item.stats) return null;
          const { stats } = item;
          const isRightSide = series.length > 1 && seriesIdx === series.length - 1;

          return (
            <div
              key={`${section}-${item.id}`}
              className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-tight ${
                isRightSide ? 'xl:justify-end' : ''
              }`}
            >
              <span className="inline-flex items-center gap-1.5 mr-1 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                <span
                  className={`font-semibold truncate ${
                    section === 'secondary' ? 'text-slate-400 text-[11px]' : 'text-slate-200 text-xs'
                  }`}
                >
                  {item.label}
                </span>
              </span>

              {metricKeys.map((metricKey, idx) => {
                const value = stats[metricKey];
                const rawTimestamp =
                  metricKey === 'min'
                    ? stats.minTimestamp
                    : metricKey === 'max'
                    ? stats.maxTimestamp
                    : null;
                const formattedTimestamp = rawTimestamp
                  ? formatChartTooltipTimestamp(rawTimestamp)
                  : null;
                const label = t(`history:stats.${metricKey}`);
                const helpText = t(`history:stats.help.${metricKey}`);
                const ariaLabel = formattedTimestamp
                  ? `${label}: ${helpText} (${formattedTimestamp})`
                  : `${label}: ${helpText}`;

                return (
                  <React.Fragment key={metricKey}>
                    {idx > 0 && (
                      <span className="text-slate-600 select-none" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="text-[11px] text-slate-400">{label}</span>
                      <span
                        className={`font-mono font-semibold ${
                          section === 'secondary'
                            ? 'text-slate-300 text-[11px]'
                            : 'text-slate-100 text-xs'
                        }`}
                      >
                        {formatStatValue(value)}
                        <span className="text-slate-500 font-normal ml-0.5 text-[10.5px]">
                          {item.unit}
                        </span>
                      </span>
                      <span className="relative group inline-flex items-center">
                        <button
                          type="button"
                          aria-label={ariaLabel}
                          className="text-slate-500 hover:text-slate-200 focus:text-slate-200 focus:outline-none transition p-0.5 -m-0.5 rounded"
                        >
                          <HelpCircle className="w-3 h-3" />
                        </button>
                        <span
                          role="tooltip"
                          className={`pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute z-30 w-56 whitespace-normal rounded-lg bg-slate-900 border border-slate-700/90 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200 shadow-xl ${
                            openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                          } ${getTooltipAlignClass(idx, metricKeys.length, isRightSide)}`}
                        >
                          <span className="block font-semibold text-slate-100 mb-0.5">
                            {label}
                          </span>
                          <span className="block text-slate-300 font-normal">{helpText}</span>
                          {formattedTimestamp && (
                            <span className="block mt-1 pt-1 border-t border-slate-800 font-mono text-[10px] text-slate-400">
                              {formattedTimestamp}
                            </span>
                          )}
                        </span>
                      </span>
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
