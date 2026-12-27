import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, AlertOctagon, OctagonX } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/tauri';
import type {
  DiagnosticAnalysis,
  ManualStageTestEntry,
  PhysicalObservation,
  UnlockStage,
  VoltronicCommand,
} from '../../lib/types';
import { ConfirmModal } from '../ConfirmModal';
import { TypedConfirmModal } from '../TypedConfirmModal';
import {
  COMMAND_TEST_CATALOG,
  isPSeriesProtocol,
  type CommandTestDefinition,
} from './commandCatalog';
import { TestBenchCommandRow } from './TestBenchCommandRow';
import { ManualTestLogList } from './ManualTestLogList';

export interface CommandTestBenchProps {
  analysis: DiagnosticAnalysis;
  manualTests: ManualStageTestEntry[];
  sessionId?: number;
  bridgeDiagToken?: string | null;
  onReenterBridgeDiagnostics?: () => void;
  isReenteringBridgeDiag?: boolean;
  restoreBaselines?: Record<string, number | boolean>;
  onSaveBaseline?: (commandId: string, baseline: number | boolean, sessionId: number) => void;
  onAddTestResult: (entry: ManualStageTestEntry, sessionId: number) => void;
  onUpdateObservation: (
    id: string,
    obs: PhysicalObservation,
    note: string,
    sessionId: number
  ) => void;
}

type BenchStage = Exclude<UnlockStage, 'T1ReadOnly'>;

export const CommandTestBench: React.FC<CommandTestBenchProps> = ({
  analysis,
  manualTests,
  sessionId = 0,
  bridgeDiagToken,
  onReenterBridgeDiagnostics,
  isReenteringBridgeDiag = false,
  restoreBaselines: externalBaselines,
  onSaveBaseline,
  onAddTestResult,
  onUpdateObservation,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const auth = useAuth();
  const [activeStage, setActiveStage] = useState<BenchStage>('T2NonDestructive');
  const [allowOutsideProtocol, setAllowOutsideProtocol] = useState(false);
  const [t4Enabled, setT4Enabled] = useState(false);
  const [t4ChecklistConfirmed, setT4ChecklistConfirmed] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localRestoreBaselines, setLocalRestoreBaselines] = useState<
    Record<string, number | boolean>
  >({});
  const [restoreDelayMins, setRestoreDelayMins] = useState<number>(2);

  const bridgeLeaseMissing =
    analysis.candidate.transport === 'Esp32Bridge' && !bridgeDiagToken;

  const restoreBaselines = externalBaselines ?? localRestoreBaselines;

  const [pendingConfirm, setPendingConfirm] = useState<{
    def: CommandTestDefinition;
    command: VoltronicCommand;
    previousValue?: number | boolean;
  } | null>(null);

  const initialValues = useMemo(() => {
    const map: Record<string, number | boolean> = {};
    for (const def of COMMAND_TEST_CATALOG) {
      if (def.readbackKey && analysis.readback_values[def.readbackKey] != null) {
        map[def.id] = analysis.readback_values[def.readbackKey] as number | boolean;
      } else if (def.defaultValue !== undefined) {
        map[def.id] = def.defaultValue;
      }
    }
    return map;
  }, [analysis.readback_values]);

  const [paramValues, setParamValues] = useState<Record<string, number | boolean>>(initialValues);

  if (analysis.identification_status === 'Unidentified') {
    return null;
  }

  const isPSeries = isPSeriesProtocol(analysis.confirmed_protocol_id);
  const isAmbiguous = analysis.identification_status === 'Ambiguous';
  const stageCommands = COMMAND_TEST_CATALOG.filter((c) => c.stage === activeStage);

  const executeCommand = async (
    def: CommandTestDefinition,
    command: VoltronicCommand,
    t4Confirmed: boolean,
    saveBaseline?: number | boolean
  ) => {
    const dispatchSessionId = sessionId;
    setErrorMsg(null);
    setIsRunning(true);
    try {
      const entry = await api.runDiagnosticStageCommand({
        candidate_id: analysis.candidate.candidate_id,
        port_name: analysis.candidate.port_name,
        transport: analysis.candidate.transport,
        hid_path: analysis.candidate.hid_path ?? null,
        identification_status: analysis.identification_status,
        detected_protocol_id: analysis.confirmed_protocol_id ?? null,
        baud_rate: analysis.baud_rate_used ?? null,
        command,
        allow_outside_protocol_family: allowOutsideProtocol,
        t4_confirmed: t4Confirmed,
        diag_token: bridgeDiagToken ?? null,
      });
      if (saveBaseline !== undefined && entry.outcome === 'Supported') {
        if (onSaveBaseline) {
          onSaveBaseline(def.id, saveBaseline, dispatchSessionId);
        } else {
          setLocalRestoreBaselines((prev) => ({ ...prev, [def.id]: saveBaseline }));
        }
      }
      onAddTestResult(entry, dispatchSessionId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
    }
  };

  const requestCommandRun = (def: CommandTestDefinition, overrideCmd?: VoltronicCommand) => {
    setErrorMsg(null);
    const val = paramValues[def.id] ?? def.defaultValue ?? 0;

    if (
      !overrideCmd &&
      (def.paramKind === 'shutdownDelay' || def.paramKind === 'shutdownRestore')
    ) {
      const minutes = Number(val);
      if (
        !Number.isFinite(minutes) ||
        minutes < 0.1 ||
        minutes > 99 ||
        (minutes >= 1.0 && !Number.isInteger(minutes))
      ) {
        setErrorMsg(
          'Shutdown delay must be between 0.1 and 99 minutes (whole integer required when 1.0 or higher).'
        );
        return;
      }
    }

    const cmd = overrideCmd ?? def.buildCommand(val, restoreDelayMins);
    const prevReadback =
      def.stage === 'T3ConfigWrite' && def.readbackKey
        ? (analysis.readback_values[def.readbackKey] ?? undefined)
        : undefined;

    if (def.stage === 'T4PowerControl') {
      if (!t4Enabled || !t4ChecklistConfirmed) {
        setErrorMsg(t('diagnostics:bench.t4ChecklistRequired'));
        return;
      }
      setPendingConfirm({ def, command: cmd });
      return;
    }

    setPendingConfirm({
      def,
      command: cmd,
      previousValue: prevReadback !== null ? prevReadback : undefined,
    });
  };

  const handleConfirmApproved = async () => {
    if (!pendingConfirm) return;
    const { def, command, previousValue } = pendingConfirm;
    setPendingConfirm(null);

    if (def.stage === 'T4PowerControl') {
      await auth.requireFreshAuth(
        async () => executeCommand(def, command, true),
        `Verify identity to run Stage T4 diagnostic command ${def.asciiCode}`
      );
    } else {
      await auth.requireAuth(
        async () => executeCommand(def, command, false, previousValue),
        `Unlock to run Stage ${def.stage === 'T2NonDestructive' ? 'T2' : 'T3'} diagnostic command ${def.asciiCode}`
      );
    }
  };

  const cancelTestDef = COMMAND_TEST_CATALOG.find((c) => c.id === 'CancelTest')!;
  const cancelShutdownDef = COMMAND_TEST_CATALOG.find((c) => c.id === 'CancelShutdown')!;

  return (
    <div
      className="rounded-2xl border border-indigo-500/30 bg-indigo-950/15 p-4 space-y-4"
      data-testid="command-test-bench"
    >
      <div className="space-y-1">
        <h4 className="text-sm font-semibold text-indigo-100">{t('diagnostics:bench.title')}</h4>
        <p className="text-[11px] text-slate-400">{t('diagnostics:bench.subtitle')}</p>
      </div>

      {isAmbiguous && (
        <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-950/25 flex items-start gap-2 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <span>{t('diagnostics:bench.ambiguousWarning')}</span>
        </div>
      )}

      {bridgeLeaseMissing && (
        <div
          className="p-3 rounded-xl border border-cyan-500/40 bg-cyan-950/25 flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-100"
          data-testid="bridge-lease-required-banner"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-cyan-300 mt-0.5" />
            <span>{t('diagnostics:bench.bridgeLeaseRequired')}</span>
          </div>
          {onReenterBridgeDiagnostics && (
            <button
              type="button"
              disabled={isReenteringBridgeDiag}
              onClick={onReenterBridgeDiagnostics}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white cursor-pointer"
            >
              {t('diagnostics:bench.reenterBridgeDiagBtn')}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl p-1 bg-black/30 border border-white/[0.08] gap-1">
          {(['T2NonDestructive', 'T3ConfigWrite', 'T4PowerControl'] as BenchStage[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setActiveStage(st)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                activeStage === st
                  ? st === 'T4PowerControl'
                    ? 'bg-rose-600/30 text-rose-200 border border-rose-500/40'
                    : 'bg-indigo-600/30 text-indigo-100 border border-indigo-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st === 'T2NonDestructive' ? 'Stage T2' : st === 'T3ConfigWrite' ? 'Stage T3' : 'Stage T4'}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={allowOutsideProtocol}
            onChange={(e) => setAllowOutsideProtocol(e.target.checked)}
            className="accent-amber-500"
          />
          <span>{t('diagnostics:bench.allowOutsideProtocol')}</span>
        </label>
      </div>

      {activeStage === 'T2NonDestructive' && (
        <div className="flex items-center justify-between p-2.5 rounded-xl border border-amber-500/30 bg-amber-950/15">
          <span className="text-[11px] text-amber-200">{t('diagnostics:bench.abortT2Hint')}</span>
          <button
            type="button"
            disabled={isRunning || bridgeLeaseMissing}
            onClick={() => requestCommandRun(cancelTestDef)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white cursor-pointer"
          >
            <OctagonX className="w-3.5 h-3.5" />
            <span>Cancel Test (CT)</span>
          </button>
        </div>
      )}

      {activeStage === 'T4PowerControl' && (
        <div className="space-y-3 p-3.5 rounded-xl border border-rose-500/40 bg-rose-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-200 cursor-pointer">
              <input
                type="checkbox"
                checked={t4Enabled}
                onChange={(e) => {
                  setT4Enabled(e.target.checked);
                  if (!e.target.checked) setT4ChecklistConfirmed(false);
                }}
                className="accent-rose-500"
              />
              <span>{t('diagnostics:bench.enableT4Toggle')}</span>
            </label>
            <button
              type="button"
              disabled={isRunning || bridgeLeaseMissing || !t4Enabled || !t4ChecklistConfirmed}
              onClick={() => requestCommandRun(cancelShutdownDef)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white cursor-pointer"
            >
              <OctagonX className="w-3.5 h-3.5" />
              <span>Emergency Cancel Shutdown (CS)</span>
            </button>
          </div>
          {t4Enabled && (
            <label className="flex items-start gap-2 text-[11px] text-rose-100 cursor-pointer">
              <input
                type="checkbox"
                checked={t4ChecklistConfirmed}
                onChange={(e) => setT4ChecklistConfirmed(e.target.checked)}
                className="mt-0.5 accent-rose-500"
              />
              <span>{t('diagnostics:bench.t4ChecklistText')}</span>
            </label>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/30 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {(activeStage !== 'T4PowerControl' || t4Enabled) && (
        <div className="space-y-2">
          {stageCommands.map((def) => {
            const outOfFamily = def.isPSeriesOnly && !isPSeries;
            const disabled =
              isRunning ||
              bridgeLeaseMissing ||
              (outOfFamily && !allowOutsideProtocol) ||
              (def.stage === 'T4PowerControl' && !t4ChecklistConfirmed);
            return (
              <TestBenchCommandRow
                key={def.id}
                def={def}
                value={paramValues[def.id] ?? def.defaultValue ?? 0}
                restoreDelayMins={restoreDelayMins}
                outOfFamily={outOfFamily}
                disabled={disabled}
                isRunning={isRunning}
                baseline={restoreBaselines[def.id]}
                onValueChange={(nextVal) =>
                  setParamValues((prev) => ({ ...prev, [def.id]: nextVal }))
                }
                onRestoreDelayChange={setRestoreDelayMins}
                onRun={(overrideCmd) => requestCommandRun(def, overrideCmd)}
              />
            );
          })}
        </div>
      )}

      <ManualTestLogList
        entries={manualTests}
        onUpdateObservation={(id, obs, note) => onUpdateObservation(id, obs, note, sessionId)}
      />

      <ConfirmModal
        isOpen={Boolean(pendingConfirm && pendingConfirm.def.stage !== 'T4PowerControl')}
        onClose={() => setPendingConfirm(null)}
        onConfirm={handleConfirmApproved}
        variant="warning"
        title={pendingConfirm ? `Run ${pendingConfirm.def.label}?` : ''}
        description={
          pendingConfirm ? (
            <div className="space-y-1.5 text-xs">
              <p>{pendingConfirm.def.physicalImpact}</p>
              <p className="text-amber-300">{pendingConfirm.def.warning}</p>
              <p className="text-slate-400">Recovery: {pendingConfirm.def.recoveryHint}</p>
            </div>
          ) : null
        }
        confirmLabel={t('diagnostics:bench.confirmRunBtn')}
        cancelLabel={t('common:buttons.cancel')}
      />

      <TypedConfirmModal
        isOpen={Boolean(pendingConfirm && pendingConfirm.def.stage === 'T4PowerControl')}
        onClose={() => setPendingConfirm(null)}
        onConfirm={handleConfirmApproved}
        variant="danger"
        title={pendingConfirm ? `Stage T4: ${pendingConfirm.def.label}` : ''}
        expectedConfirmationText="TEST POWER CONTROL"
        description={
          pendingConfirm ? (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-rose-400 font-semibold">
                <AlertOctagon className="w-4 h-4" />
                <span>{pendingConfirm.def.warning}</span>
              </div>
              <p>{pendingConfirm.def.physicalImpact}</p>
              <p className="text-slate-400">Recovery: {pendingConfirm.def.recoveryHint}</p>
            </div>
          ) : null
        }
        confirmLabel={t('diagnostics:bench.confirmT4Btn')}
        cancelLabel={t('common:buttons.cancel')}
      />
    </div>
  );
};
