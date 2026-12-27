import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Stethoscope, HelpCircle } from 'lucide-react';
import { api } from '../lib/tauri';
import { useAuth } from '../lib/auth';
import type {
  DeviceCandidate,
  DiagnosticAnalysis,
  ManualStageTestEntry,
  PhysicalObservation,
} from '../lib/types';
import {
  CandidateInventoryStep,
  type ChangeStatus,
} from '../components/diagnostics/CandidateInventoryStep';
import { AnalysisResultsStep } from '../components/diagnostics/AnalysisResultsStep';
import { CommandTestBench } from '../components/diagnostics/CommandTestBench';
import { ReportPreviewStep } from '../components/diagnostics/ReportPreviewStep';
import { hasSeenDiagnosticsIntro } from '../components/diagnostics/DiagnosticsHelpModal';

type WizardStep = 'inventory' | 'analysis' | 'report';

interface ActiveBridgeLease {
  portName: string;
  diagToken: string;
}

export interface DiagnosticsProps {
  onOpenHelp?: () => void;
}

export const Diagnostics: React.FC<DiagnosticsProps> = ({ onOpenHelp }) => {
  const { t } = useTranslation(['diagnostics']);
  const auth = useAuth();
  const [step, setStep] = useState<WizardStep>('inventory');
  const [candidates, setCandidates] = useState<DeviceCandidate[]>([]);
  const [probedBridges, setProbedBridges] = useState<DeviceCandidate[]>([]);
  const [removedCandidates, setRemovedCandidates] = useState<DeviceCandidate[]>([]);
  const [changeMap, setChangeMap] = useState<Record<string, ChangeStatus>>({});
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DiagnosticAnalysis | null>(null);
  const [manualTests, setManualTests] = useState<ManualStageTestEntry[]>([]);
  const [restoreBaselines, setRestoreBaselines] = useState<Record<string, number | boolean>>({});
  const [showTestBench, setShowTestBench] = useState(false);
  const [bridgeLease, setBridgeLease] = useState<ActiveBridgeLease | null>(null);
  const [isSavingBaud, setIsSavingBaud] = useState(false);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prevCandidatesRef = useRef<DeviceCandidate[] | null>(null);
  const everRemovedRef = useRef<Set<string>>(new Set());
  const didAutoOpenHelpRef = useRef(false);
  const analysisRunIdRef = useRef(0);
  const sessionIdRef = useRef(0);
  const bridgeLeaseRef = useRef<ActiveBridgeLease | null>(null);
  const [activeSessionId, setActiveSessionId] = useState(0);

  bridgeLeaseRef.current = bridgeLease;

  const mergedCandidates = React.useMemo(() => {
    const map = new Map<string, DeviceCandidate>();
    for (const c of candidates) map.set(c.candidate_id, c);
    for (const b of probedBridges) {
      if (!map.has(b.candidate_id)) {
        map.set(b.candidate_id, b);
      }
    }
    return Array.from(map.values());
  }, [candidates, probedBridges]);

  const selectedCandidate =
    mergedCandidates.find((c) => c.candidate_id === selectedCandidateId) ?? null;

  const releaseBridgeLease = useCallback(async () => {
    const active = bridgeLeaseRef.current;
    if (!active) return;
    bridgeLeaseRef.current = null;
    setBridgeLease(null);
    try {
      await api.exitBridgeDiagnostics(active.portName, active.diagToken);
    } catch {
      // Bridge lease also auto-expires on firmware side.
    }
  }, []);

  // Auto-release any active bridge diagnostics lease on unmount and invalidate in-flight acquisitions.
  useEffect(() => {
    return () => {
      analysisRunIdRef.current += 1;
      const active = bridgeLeaseRef.current;
      if (active) {
        bridgeLeaseRef.current = null;
        void api.exitBridgeDiagnostics(active.portName, active.diagToken).catch(() => {});
      }
    };
  }, []);

  // Periodically renew active bridge diagnostics lease while on Step 2.
  useEffect(() => {
    if (step !== 'analysis' || !bridgeLease) return;
    const interval = setInterval(() => {
      void api
        .renewBridgeDiagnostics(bridgeLease.portName, bridgeLease.diagToken, 120000)
        .catch(() => {
          setBridgeLease(null);
        });
    }, 45000);
    return () => clearInterval(interval);
  }, [step, bridgeLease]);

  useEffect(() => {
    if (didAutoOpenHelpRef.current) return;
    didAutoOpenHelpRef.current = true;
    if (onOpenHelp && !hasSeenDiagnosticsIntro()) {
      onOpenHelp();
    }
  }, [onOpenHelp]);

  const refreshInventory = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const next = await api.listDiagnosticCandidates();
      const prev = prevCandidatesRef.current;

      if (prev !== null) {
        const prevMap = new Map(prev.map((c) => [c.candidate_id, c]));
        const nextIds = new Set(next.map((c) => c.candidate_id));
        const removedNow = prev.filter((c) => !nextIds.has(c.candidate_id));
        const addedNow = next.filter((c) => !prevMap.has(c.candidate_id));

        if (removedNow.length > 0) {
          for (const r of removedNow) {
            everRemovedRef.current.add(r.candidate_id);
          }
          setRemovedCandidates(removedNow.slice(0, 5));
        }

        if (addedNow.length > 0) {
          setChangeMap((prevChanges) => {
            const updated = { ...prevChanges };
            for (const a of addedNow) {
              updated[a.candidate_id] = everRemovedRef.current.has(a.candidate_id)
                ? 'replugged'
                : 'added';
            }
            return updated;
          });
        }
      }

      prevCandidatesRef.current = next;
      setCandidates(next);
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (!silent) setIsRefreshing(false);
    }
  }, []);

  // Initial load + passive ~1.2s live plug/unplug polling while on Step 1.
  useEffect(() => {
    if (step !== 'inventory' || isAnalyzing) return;
    void refreshInventory(false);
    const interval = setInterval(() => {
      void refreshInventory(true);
    }, 1200);
    return () => clearInterval(interval);
  }, [step, isAnalyzing, refreshInventory]);

  const handleAnalyze = async (cand: DeviceCandidate, manualBaud?: number) => {
    const runId = ++analysisRunIdRef.current;
    setError(null);
    setIsAnalyzing(true);

    let diagTokenToUse: string | null = null;
    try {
      if (cand.transport === 'Esp32Bridge') {
        if (bridgeLeaseRef.current && bridgeLeaseRef.current.portName === cand.port_name) {
          diagTokenToUse = bridgeLeaseRef.current.diagToken;
        } else {
          if (bridgeLeaseRef.current) {
            await releaseBridgeLease();
          }
          const lease = await api.enterBridgeDiagnostics(cand.port_name, 120000);
          if (runId !== analysisRunIdRef.current) {
            void api.exitBridgeDiagnostics(cand.port_name, lease.diag_token).catch(() => {});
            return;
          }
          const nextLease: ActiveBridgeLease = {
            portName: cand.port_name,
            diagToken: lease.diag_token,
          };
          bridgeLeaseRef.current = nextLease;
          setBridgeLease(nextLease);
          diagTokenToUse = lease.diag_token;
        }
      } else if (bridgeLeaseRef.current) {
        await releaseBridgeLease();
      }

      const result = await api.runCandidateDiagnostics(
        cand,
        manualBaud ?? null,
        diagTokenToUse
      );
      if (runId !== analysisRunIdRef.current) return;
      setAnalysis(result);
      if (manualBaud === undefined) {
        const nextSession = ++sessionIdRef.current;
        setActiveSessionId(nextSession);
        setManualTests([]);
        setRestoreBaselines({});
        setShowTestBench(false);
      }
      setStep('analysis');
    } catch (err) {
      if (runId !== analysisRunIdRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (runId === analysisRunIdRef.current) {
        setIsAnalyzing(false);
      }
    }
  };

  const handleSaveBridgeBaud = (baud: number) => {
    if (!analysis || analysis.candidate.transport !== 'Esp32Bridge') return;
    const savedSessionId = sessionIdRef.current;
    const savedCandidateId = analysis.candidate.candidate_id;
    const portName = analysis.candidate.port_name;
    const token = bridgeLeaseRef.current?.diagToken ?? null;
    void auth.requireAuth(async () => {
      if (sessionIdRef.current !== savedSessionId) return;
      setIsSavingBaud(true);
      setError(null);
      try {
        const updatedStatus = await api.saveBridgeUpsBaud(baud, portName, token);
        if (sessionIdRef.current !== savedSessionId) return;
        setAnalysis((prev) =>
          prev &&
          prev.bridge_context &&
          prev.candidate.candidate_id === savedCandidateId
            ? {
                ...prev,
                bridge_context: {
                  ...prev.bridge_context,
                  ups_baud: updatedStatus.ups_baud ?? baud,
                  saved_ups_baud: updatedStatus.saved_ups_baud ?? baud,
                },
              }
            : prev
        );
      } catch (err) {
        if (sessionIdRef.current !== savedSessionId) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (sessionIdRef.current === savedSessionId) {
          setIsSavingBaud(false);
        }
      }
    }, `Authorize saving ${baud} baud to ESP32 Bridge NVS flash`);
  };

  const handleCancelAndReset = () => {
    void releaseBridgeLease();
    analysisRunIdRef.current += 1;
    const nextSession = ++sessionIdRef.current;
    setActiveSessionId(nextSession);
    setIsAnalyzing(false);
    setAnalysis(null);
    setManualTests([]);
    setRestoreBaselines({});
    setShowTestBench(false);
    setSelectedCandidateId(null);
    setStep('inventory');
  };

  const handleAddTestResult = (entry: ManualStageTestEntry, sourceSessionId: number) => {
    if (sourceSessionId !== sessionIdRef.current) return;
    setManualTests((prev) => [entry, ...prev]);
  };

  const handleSaveBaseline = (
    commandId: string,
    baseline: number | boolean,
    sourceSessionId: number
  ) => {
    if (sourceSessionId !== sessionIdRef.current) return;
    setRestoreBaselines((prev) => ({ ...prev, [commandId]: baseline }));
  };

  const handleUpdateObservation = (
    id: string,
    obs: PhysicalObservation,
    note: string,
    sourceSessionId: number
  ) => {
    if (sourceSessionId !== sessionIdRef.current) return;
    setManualTests((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, observation: obs, observation_note: note } : item
      )
    );
  };

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: 'inventory', label: t('diagnostics:steps.inventory') },
    { id: 'analysis', label: t('diagnostics:steps.analysis') },
    { id: 'report', label: t('diagnostics:steps.report') },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl w-full mx-auto">
      {/* Page Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-emerald-950/70 border border-emerald-700/50 text-emerald-400">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">{t('diagnostics:pageTitle')}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{t('diagnostics:pageSubtitle')}</p>
          </div>
        </div>
        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            aria-label={t('diagnostics:helpModal.triggerAriaLabel')}
            title={t('diagnostics:helpModal.triggerTooltip')}
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 border border-white/[0.1] bg-white/[0.04] text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40 hover:bg-emerald-950/30 transition cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Step Indicator */}
      <div className="grid grid-cols-3 gap-2">
        {steps.map((s, idx) => {
          const active = step === s.id;
          const completed =
            (s.id === 'inventory' && step !== 'inventory') ||
            (s.id === 'analysis' && step === 'report');
          return (
            <div
              key={s.id}
              className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                active
                  ? 'border-emerald-500/50 bg-emerald-950/25 text-emerald-200'
                  : completed
                    ? 'border-emerald-800/40 bg-emerald-950/10 text-emerald-400/90'
                    : 'border-white/[0.06] bg-white/[0.02] text-slate-500'
              }`}
            >
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-black/30">
                {idx + 1}
              </span>
              <span className="truncate">{s.label}</span>
            </div>
          );
        })}
      </div>

      {/* Active Step Card */}
      <div
        className="rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--card-border)' }}
      >
        {step === 'inventory' && (
          <CandidateInventoryStep
            candidates={mergedCandidates}
            removedCandidates={removedCandidates}
            changeMap={changeMap}
            selectedCandidate={selectedCandidate}
            isRefreshing={isRefreshing}
            isAnalyzing={isAnalyzing}
            error={error}
            onRefresh={() => void refreshInventory(false)}
            onSelect={(cand) => setSelectedCandidateId(cand?.candidate_id ?? null)}
            onAnalyze={(cand) => void handleAnalyze(cand)}
            onBridgeFound={(cand) =>
              setProbedBridges((prev) => [
                cand,
                ...prev.filter((b) => b.candidate_id !== cand.candidate_id),
              ])
            }
          />
        )}

        {step === 'analysis' && analysis && (
          <AnalysisResultsStep
            analysis={analysis}
            isReanalyzing={isAnalyzing}
            bridgeLeaseActive={Boolean(
              bridgeLease && bridgeLease.portName === analysis.candidate.port_name
            )}
            isSavingBaud={isSavingBaud}
            onExitBridgeDiagnostics={() => void releaseBridgeLease()}
            onSaveBridgeBaud={handleSaveBridgeBaud}
            onRerunWithBaud={(baud) => void handleAnalyze(analysis.candidate, baud)}
            onOpenTestBench={() => setShowTestBench((v) => !v)}
            onContinueToReport={() => {
              void releaseBridgeLease();
              setStep('report');
            }}
            onBack={() => {
              void releaseBridgeLease();
              setStep('inventory');
            }}
            showTestBench={showTestBench}
          >
            {showTestBench && (
              <CommandTestBench
                analysis={analysis}
                manualTests={manualTests}
                sessionId={activeSessionId}
                bridgeDiagToken={
                  bridgeLease && bridgeLease.portName === analysis.candidate.port_name
                    ? bridgeLease.diagToken
                    : null
                }
                onReenterBridgeDiagnostics={() =>
                  void handleAnalyze(
                    analysis.candidate,
                    analysis.bridge_context?.ups_baud ?? analysis.baud_rate_used ?? undefined
                  )
                }
                isReenteringBridgeDiag={isAnalyzing}
                restoreBaselines={restoreBaselines}
                onSaveBaseline={handleSaveBaseline}
                onAddTestResult={handleAddTestResult}
                onUpdateObservation={handleUpdateObservation}
              />
            )}
          </AnalysisResultsStep>
        )}

        {step === 'report' && analysis && (
          <ReportPreviewStep
            analysis={analysis}
            manualTests={manualTests}
            onBack={() => setStep('analysis')}
            onCancel={handleCancelAndReset}
          />
        )}
      </div>
    </div>
  );
};

export default Diagnostics;
