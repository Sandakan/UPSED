import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Unplug,
  Cpu,
  ArrowRight,
  Loader2,
  Radio,
} from 'lucide-react';
import type { DeviceCandidate, IdentificationConfidence } from '../../lib/types';
import { PlugUnplugAssistant } from './PlugUnplugAssistant';
import { BridgeProbePanel } from './BridgeProbePanel';

export type ChangeStatus = 'added' | 'removed' | 'replugged';

export interface CandidateInventoryStepProps {
  candidates: DeviceCandidate[];
  removedCandidates: DeviceCandidate[];
  changeMap: Record<string, ChangeStatus>;
  selectedCandidate: DeviceCandidate | null;
  isRefreshing: boolean;
  isAnalyzing: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelect: (candidate: DeviceCandidate) => void;
  onAnalyze: (candidate: DeviceCandidate) => void;
  onBridgeFound?: (candidate: DeviceCandidate) => void;
}

function formatHex(val?: number | null): string {
  return val != null ? `0x${val.toString(16).toUpperCase().padStart(4, '0')}` : '—';
}

function confidenceBadgeStyle(c: IdentificationConfidence): string {
  switch (c) {
    case 'Confirmed':
      return 'bg-emerald-950 text-emerald-300 border-emerald-700/60';
    case 'Likely':
      return 'bg-cyan-950 text-cyan-300 border-cyan-700/60';
    case 'Ambiguous':
      return 'bg-amber-950 text-amber-300 border-amber-700/60';
    default:
      return 'bg-slate-800/80 text-slate-300 border-slate-600/60';
  }
}

export const CandidateInventoryStep: React.FC<CandidateInventoryStepProps> = ({
  candidates,
  removedCandidates,
  changeMap,
  selectedCandidate,
  isRefreshing,
  isAnalyzing,
  error,
  onRefresh,
  onSelect,
  onAnalyze,
  onBridgeFound,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [showOther, setShowOther] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [showBridgeProbe, setShowBridgeProbe] = useState(false);

  const likely = candidates.filter((c) => c.is_likely_ups);
  const others = candidates.filter((c) => !c.is_likely_ups);

  const renderCandidateRow = (cand: DeviceCandidate) => {
    const isSelected = selectedCandidate?.candidate_id === cand.candidate_id;
    const change = changeMap[cand.candidate_id];

    return (
      <button
        key={cand.candidate_id}
        type="button"
        onClick={() => onSelect(cand)}
        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
          isSelected
            ? 'border-emerald-500 bg-emerald-950/20'
            : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05] hover:border-white/[0.14]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                isSelected
                  ? 'border-emerald-400 bg-emerald-500 text-white'
                  : 'border-slate-600'
              }`}
            >
              {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center flex-wrap gap-1.5">
                <span className="text-sm font-semibold text-slate-100 truncate">
                  {cand.display_label}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${confidenceBadgeStyle(
                    cand.confidence
                  )}`}
                >
                  {t(`diagnostics:confidence.${cand.confidence}`)}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300 border border-white/[0.08]">
                  {cand.transport === 'UsbHid'
                    ? 'USB HID'
                    : cand.transport === 'Esp32Bridge'
                      ? 'ESP32 Bridge'
                      : `Serial (${cand.serial_port_kind ?? 'COM'})`}
                </span>
                {cand.bridge_fw && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950/70 text-indigo-300 border border-indigo-700/50">
                    v{cand.bridge_fw}
                  </span>
                )}
                {change === 'added' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    + {t('diagnostics:inventory.pluggedIn')}
                  </span>
                )}
                {change === 'replugged' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                    ↻ {t('diagnostics:inventory.replugged')}
                  </span>
                )}
              </div>

              <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
                <span>{cand.port_name}</span>
                {(cand.vid != null || cand.pid != null) && (
                  <span>
                    VID:PID {formatHex(cand.vid)}:{formatHex(cand.pid)}
                  </span>
                )}
                {cand.hid_usage_page != null && (
                  <span>Usage Page {formatHex(cand.hid_usage_page)}</span>
                )}
                {cand.confirmed_protocol_id && (
                  <span className="text-emerald-400">P{cand.confirmed_protocol_id}</span>
                )}
              </div>

              <div className="text-[11px] text-slate-400">
                {cand.match_reasons.join(' · ')}
              </div>
            </div>
          </div>

          <Cpu className={`w-4 h-4 shrink-0 ${isSelected ? 'text-emerald-400' : 'text-slate-600'}`} />
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">
            {t('diagnostics:inventory.title')}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('diagnostics:inventory.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAssistant(false);
              setShowBridgeProbe((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-indigo-500/40 bg-indigo-950/30 text-indigo-200 hover:bg-indigo-900/40 transition cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{t('diagnostics:bridgeProbe.triggerBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowBridgeProbe(false);
              setShowAssistant((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-cyan-500/40 bg-cyan-950/30 text-cyan-200 hover:bg-cyan-900/40 transition cursor-pointer"
          >
            <Unplug className="w-3.5 h-3.5" />
            <span>{t('diagnostics:inventory.findMyUpsBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{t('common:buttons.refresh')}</span>
          </button>
        </div>
      </div>

      <div className="p-3 rounded-xl border border-emerald-700/30 bg-emerald-950/15 text-[11px] text-emerald-200 flex items-center gap-2">
        <Sparkles className="w-4 h-4 shrink-0 text-emerald-400" />
        <span>{t('diagnostics:inventory.metadataOnlyNotice')}</span>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/25 text-xs text-rose-200">
          {error}
        </div>
      )}

      <BridgeProbePanel
        isOpen={showBridgeProbe}
        candidates={candidates}
        onClose={() => setShowBridgeProbe(false)}
        onBridgeFound={(cand) => {
          onBridgeFound?.(cand);
          onSelect(cand);
        }}
      />

      <PlugUnplugAssistant
        isOpen={showAssistant}
        candidates={candidates}
        onClose={() => setShowAssistant(false)}
        onPinpointed={(cand) => {
          if (!cand.is_likely_ups) setShowOther(true);
          onSelect(cand);
        }}
      />

      {removedCandidates.length > 0 && (
        <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-950/15 space-y-1">
          <div className="text-[11px] font-semibold text-amber-300">
            - {t('diagnostics:inventory.recentlyUnplugged')}
          </div>
          {removedCandidates.map((rem) => (
            <div key={rem.candidate_id} className="text-[11px] text-amber-100/80 font-mono">
              {rem.display_label} ({rem.port_name})
            </div>
          ))}
        </div>
      )}

      {/* Likely UPS Candidates */}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t('diagnostics:inventory.likelyGroup', { count: likely.length })}
        </div>
        {likely.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-white/[0.1] text-xs text-slate-400">
            {t('diagnostics:inventory.noLikelyCandidates')}
          </div>
        ) : (
          <div className="space-y-2">{likely.map(renderCandidateRow)}</div>
        )}
      </div>

      {/* Collapsible Other Devices */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowOther((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-200 cursor-pointer"
          aria-expanded={showOther}
        >
          {showOther ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
          <span>{t('diagnostics:inventory.otherGroup', { count: others.length })}</span>
        </button>

        {showOther && (
          <div className="space-y-2">
            {others.length === 0 ? (
              <div className="p-3 rounded-xl border border-white/[0.06] text-xs text-slate-500">
                {t('diagnostics:inventory.noOtherDevices')}
              </div>
            ) : (
              others.map(renderCandidateRow)
            )}
          </div>
        )}
      </div>

      {/* Caution banner if selecting from Other Devices */}
      {selectedCandidate && !selectedCandidate.is_likely_ups && (
        <div
          className="p-3 rounded-xl border border-amber-500/40 bg-amber-950/25 flex items-start gap-2.5 text-xs text-amber-200"
          role="alert"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <span>{t('diagnostics:inventory.nonUpsCaution')}</span>
        </div>
      )}

      <div className="flex justify-end pt-2">
        <button
          type="button"
          disabled={!selectedCandidate || isAnalyzing}
          onClick={() => selectedCandidate && onAnalyze(selectedCandidate)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition cursor-pointer"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('diagnostics:inventory.analyzingBtn')}</span>
            </>
          ) : (
            <>
              <span>{t('diagnostics:inventory.analyzeBtn')}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
