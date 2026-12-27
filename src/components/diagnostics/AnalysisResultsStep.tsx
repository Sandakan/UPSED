import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Terminal,
  Loader2,
  Radio,
  Save,
} from 'lucide-react';
import type { DiagnosticAnalysis, QueryOutcome } from '../../lib/types';

export interface AnalysisResultsStepProps {
  analysis: DiagnosticAnalysis;
  isReanalyzing: boolean;
  bridgeLeaseActive?: boolean;
  isSavingBaud?: boolean;
  onExitBridgeDiagnostics?: () => void;
  onSaveBridgeBaud?: (baudRate: number) => void;
  onRerunWithBaud: (baudRate: number) => void;
  onOpenTestBench: () => void;
  onContinueToReport: () => void;
  onBack: () => void;
  showTestBench: boolean;
  children?: React.ReactNode;
}

const BAUD_OPTIONS = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

function outcomeBadgeClass(outcome: QueryOutcome): string {
  switch (outcome) {
    case 'Supported':
      return 'bg-emerald-950 text-emerald-300 border-emerald-700/60';
    case 'UnsupportedNak':
      return 'bg-amber-950 text-amber-300 border-amber-700/60';
    case 'SkippedByProtocol':
      return 'bg-slate-800/70 text-slate-400 border-slate-700/60';
    case 'Timeout':
      return 'bg-slate-800/80 text-slate-300 border-slate-600/60';
    default:
      return 'bg-rose-950 text-rose-300 border-rose-700/60';
  }
}

export const AnalysisResultsStep: React.FC<AnalysisResultsStepProps> = ({
  analysis,
  isReanalyzing,
  bridgeLeaseActive = false,
  isSavingBaud = false,
  onExitBridgeDiagnostics,
  onSaveBridgeBaud,
  onRerunWithBaud,
  onOpenTestBench,
  onContinueToReport,
  onBack,
  showTestBench,
  children,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [selectedBaud, setSelectedBaud] = useState<number>(analysis.baud_rate_used ?? 2400);
  const [queriesExpanded, setQueriesExpanded] = useState(true);

  const isConfirmed = analysis.identification_status === 'Confirmed';
  const isAmbiguous = analysis.identification_status === 'Ambiguous';
  const isSerial = analysis.candidate.transport === 'Serial';
  const isBridge = analysis.candidate.transport === 'Esp32Bridge';
  const showBaudControls = isSerial || isBridge;
  const baudLocked = isSerial && analysis.candidate.is_actively_connected;
  const canSaveBridgeBaud =
    isBridge &&
    analysis.baud_rate_used != null &&
    analysis.identification_status !== 'Unidentified' &&
    analysis.bridge_context != null &&
    analysis.baud_rate_used !== analysis.bridge_context.saved_ups_baud &&
    Boolean(onSaveBridgeBaud);

  const statusCardClass = isConfirmed
    ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
    : isAmbiguous
      ? 'border-amber-500/40 bg-amber-950/20 text-amber-200'
      : 'border-slate-600/50 bg-slate-900/40 text-slate-200';

  const StatusIcon = isConfirmed ? CheckCircle2 : isAmbiguous ? AlertTriangle : HelpCircle;

  return (
    <div className="space-y-4">
      {isBridge && bridgeLeaseActive && (
        <div
          className="p-3 rounded-xl border border-cyan-500/40 bg-cyan-950/25 flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-100"
          data-testid="bridge-diagnostics-banner"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="w-4 h-4 text-cyan-400 animate-pulse shrink-0" />
            <span>
              {t('diagnostics:analysis.bridgeLeaseBanner', {
                fw: analysis.bridge_context?.firmware_version ?? analysis.candidate.bridge_fw ?? '1.9+',
                baud: analysis.baud_rate_used ?? analysis.bridge_context?.ups_baud ?? 2400,
              })}
            </span>
          </div>
          {onExitBridgeDiagnostics && (
            <button
              type="button"
              onClick={onExitBridgeDiagnostics}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-cyan-400/40 bg-cyan-900/40 hover:bg-cyan-800/50 text-cyan-100 cursor-pointer"
            >
              {t('diagnostics:analysis.exitBridgeDiagBtn')}
            </button>
          )}
        </div>
      )}

      <div className={`p-4 rounded-2xl border flex items-start gap-3 ${statusCardClass}`}>
        <StatusIcon className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <div className="flex items-center flex-wrap gap-2">
            <span className="text-sm font-semibold">
              {t(`diagnostics:confidence.${analysis.identification_status}`)}
            </span>
            {analysis.confirmed_protocol_id && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/30 border border-white/15">
                P{analysis.confirmed_protocol_id}
              </span>
            )}
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/30 border border-white/15">
              {t('diagnostics:analysis.stageT1Only')}
            </span>
          </div>
          <p className="text-xs opacity-90">{analysis.status_explanation}</p>
        </div>
      </div>

      {/* Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">
            {t('diagnostics:analysis.protocol')}
          </div>
          <div className="text-sm font-mono font-semibold text-slate-100 mt-1">
            {analysis.confirmed_protocol_id ? `P${analysis.confirmed_protocol_id}` : '—'}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">
            {t('diagnostics:analysis.model')}
          </div>
          <div className="text-sm font-semibold text-slate-100 mt-1 truncate">
            {analysis.model_name || '—'}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">
            {t('diagnostics:analysis.firmware')}
          </div>
          <div className="text-sm font-mono font-semibold text-slate-100 mt-1 truncate">
            {analysis.firmware_version || '—'}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">
            {t('diagnostics:analysis.serialDetected')}
          </div>
          <div className="text-sm font-semibold text-slate-100 mt-1">
            {analysis.serial_number_detected
              ? t('diagnostics:analysis.yesRedacted')
              : t('diagnostics:analysis.no')}
          </div>
        </div>
      </div>

      {/* Capabilities */}
      {analysis.capabilities && (
        <div className="p-3.5 rounded-xl border border-white/[0.08] bg-white/[0.02] space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t('diagnostics:analysis.capabilities')}
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {[
              ['QPIGS', analysis.capabilities.supports_qpigs],
              ['QPIWS', analysis.capabilities.supports_qpiws],
              ['Outlets', analysis.capabilities.supports_outlets],
              ['Bypass Ctrl', analysis.capabilities.supports_bypass_control],
              ['Deep Test', analysis.capabilities.supports_deep_battery_test],
              ['Modbus', analysis.capabilities.supports_modbus],
            ].map(([name, ok]) => (
              <span
                key={String(name)}
                className={`px-2 py-0.5 rounded-full border font-mono ${
                  ok
                    ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                    : 'bg-slate-900/50 border-slate-700/60 text-slate-500'
                }`}
              >
                {ok ? '✓' : '×'} {name}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Manual Baud Retry for Serial & ESP32 Bridge */}
      {showBaudControls && (
        <div className="p-3.5 rounded-xl border border-white/[0.08] bg-black/20 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-300 space-y-0.5">
            <div>
              {t('diagnostics:analysis.baudTried', {
                rates: analysis.baud_rates_tried.length
                  ? analysis.baud_rates_tried.join(', ')
                  : 'active connection',
              })}
            </div>
            {baudLocked && (
              <div className="text-[11px] text-amber-300">
                {t('diagnostics:analysis.activeBaudNotice')}
              </div>
            )}
            {canSaveBridgeBaud && (
              <div className="text-[11px] text-emerald-300">
                {t('diagnostics:analysis.bridgeBaudUnsavedHint', {
                  used: analysis.baud_rate_used,
                  saved: analysis.bridge_context?.saved_ups_baud,
                })}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedBaud}
              disabled={baudLocked || isReanalyzing}
              onChange={(e) => setSelectedBaud(Number(e.target.value))}
              aria-label={t('diagnostics:analysis.baudRateLabel')}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/[0.12] text-xs font-mono text-slate-100 disabled:opacity-50"
            >
              {BAUD_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b} baud
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isReanalyzing || baudLocked}
              onClick={() => onRerunWithBaud(selectedBaud)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isReanalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>{t('diagnostics:analysis.retryBaud')}</span>
            </button>
            {canSaveBridgeBaud && (
              <button
                type="button"
                disabled={isSavingBaud || isReanalyzing}
                onClick={() => onSaveBridgeBaud?.(analysis.baud_rate_used!)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {isSavingBaud ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>
                  {t('diagnostics:analysis.saveBridgeBaudBtn', {
                    baud: analysis.baud_rate_used,
                  })}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Stage T1 Query Table */}
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] overflow-hidden">
        <button
          type="button"
          onClick={() => setQueriesExpanded((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-white/[0.04] cursor-pointer"
        >
          <span className="flex items-center gap-2">
            {queriesExpanded ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
            <span>
              {t('diagnostics:analysis.queryMatrixTitle', { count: analysis.queries.length })}
            </span>
          </span>
        </button>

        {queriesExpanded && (
          <div className="overflow-x-auto border-t border-white/[0.07]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-black/25 text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('diagnostics:analysis.colCmd')}</th>
                  <th className="px-3 py-2 font-medium">{t('diagnostics:analysis.colOutcome')}</th>
                  <th className="px-3 py-2 font-medium">{t('diagnostics:analysis.colSummary')}</th>
                  <th className="px-3 py-2 font-medium text-right">{t('diagnostics:analysis.colTime')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {analysis.queries.map((q, idx) => (
                  <tr key={`${q.command_code}-${idx}`} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2 font-mono text-slate-200">
                      {q.command_code}{' '}
                      <span className="font-sans text-slate-500">({q.command_name})</span>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-semibold ${outcomeBadgeClass(
                          q.outcome
                        )}`}
                      >
                        {q.outcome}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-300">
                      {q.parsed_summary || q.error_detail || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">
                      {q.duration_ms}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Optional Manual Stage T2–T4 Test Bench Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          onClick={onOpenTestBench}
          disabled={!isConfirmed && !isAmbiguous}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-indigo-500/40 bg-indigo-950/30 text-indigo-200 hover:bg-indigo-900/40 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>
            {showTestBench
              ? t('diagnostics:bench.hideBenchBtn')
              : t('diagnostics:bench.openBenchBtn')}
          </span>
        </button>
        {!isConfirmed && !isAmbiguous && (
          <span className="text-[11px] text-slate-400">
            {t('diagnostics:bench.disabledUnidentified')}
          </span>
        )}
      </div>

      {children}

      {/* Navigation Footer */}
      <div className="flex items-center justify-between pt-3 border-t border-white/[0.07]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t('diagnostics:nav.backToInventory')}</span>
        </button>
        <button
          type="button"
          onClick={onContinueToReport}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
        >
          <span>{t('diagnostics:nav.continueToReport')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
