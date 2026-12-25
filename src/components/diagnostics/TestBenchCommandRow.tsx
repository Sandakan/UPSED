import React from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldAlert, Play, RotateCcw } from 'lucide-react';
import type { VoltronicCommand } from '../../lib/types';
import type { CommandTestDefinition } from './commandCatalog';

export interface TestBenchCommandRowProps {
  def: CommandTestDefinition;
  value: number | boolean;
  restoreDelayMins: number;
  outOfFamily: boolean;
  disabled: boolean;
  isRunning: boolean;
  baseline?: number | boolean;
  onValueChange: (val: number | boolean) => void;
  onRestoreDelayChange: (mins: number) => void;
  onRun: (overrideCmd?: VoltronicCommand) => void;
}

export const TestBenchCommandRow: React.FC<TestBenchCommandRowProps> = ({
  def,
  value,
  restoreDelayMins,
  outOfFamily,
  disabled,
  isRunning,
  baseline,
  onValueChange,
  onRestoreDelayChange,
  onRun,
}) => {
  const { t } = useTranslation(['diagnostics']);

  return (
    <div className="p-3 rounded-xl border border-white/[0.08] bg-black/20 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="flex items-center flex-wrap gap-2">
            <span className="text-xs font-semibold text-slate-100">{def.label}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
              {def.asciiCode}
            </span>
            {outOfFamily && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-700/50 text-amber-300">
                {t('diagnostics:bench.pSeriesOnlyBadge')}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">{def.physicalImpact}</p>
          <p className="text-[10.5px] text-amber-300/90 flex items-center gap-1">
            <ShieldAlert className="w-3 h-3 shrink-0" />
            <span>{def.warning}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(def.paramKind === 'number' || def.paramKind === 'shutdownDelay') && (
            <input
              type="number"
              value={Number(value)}
              min={def.min}
              max={def.max}
              step={def.step}
              onChange={(e) => onValueChange(Number(e.target.value))}
              aria-label={def.label}
              className="w-20 px-2 py-1 rounded-lg bg-slate-900 border border-white/[0.12] text-xs font-mono text-slate-100"
            />
          )}
          {def.paramKind === 'shutdownRestore' && (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                value={Number(value)}
                min={def.min}
                max={def.max}
                step={def.step}
                onChange={(e) => onValueChange(Number(e.target.value))}
                aria-label="Shutdown minutes"
                className="w-16 px-2 py-1 rounded-lg bg-slate-900 border border-white/[0.12] text-xs font-mono text-slate-100"
              />
              <input
                type="number"
                value={restoreDelayMins}
                min={1}
                max={9999}
                onChange={(e) => onRestoreDelayChange(Number(e.target.value))}
                aria-label="Restore minutes"
                className="w-16 px-2 py-1 rounded-lg bg-slate-900 border border-white/[0.12] text-xs font-mono text-slate-100"
              />
            </div>
          )}
          {def.paramKind === 'boolean' && (
            <select
              value={value ? 'true' : 'false'}
              onChange={(e) => onValueChange(e.target.value === 'true')}
              aria-label={def.label}
              className="px-2 py-1 rounded-lg bg-slate-900 border border-white/[0.12] text-xs text-slate-100"
            >
              <option value="true">Enabled</option>
              <option value="false">Disabled</option>
            </select>
          )}
          {def.paramKind === 'outletGroup' && (
            <select
              value={Number(value) === 2 ? '2' : '1'}
              onChange={(e) => onValueChange(Number(e.target.value))}
              aria-label={def.label}
              className="px-2 py-1 rounded-lg bg-slate-900 border border-white/[0.12] text-xs text-slate-100"
            >
              <option value="1">Group 1</option>
              <option value="2">Group 2</option>
            </select>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRun()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>{t('diagnostics:bench.runBtn')}</span>
          </button>
        </div>
      </div>

      {def.stage === 'T3ConfigWrite' && baseline !== undefined && (
        <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06]">
          <span className="text-[10.5px] text-slate-400">
            Previous read-back value: <code className="text-slate-200">{String(baseline)}</code>
          </span>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onRun(def.buildCommand(baseline))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold border border-emerald-500/40 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-900/40 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t('diagnostics:bench.restorePreviousBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
