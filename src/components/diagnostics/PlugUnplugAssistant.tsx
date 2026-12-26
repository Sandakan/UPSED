import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Unplug, Plug, CheckCircle2, X, Radio } from 'lucide-react';
import type { DeviceCandidate } from '../../lib/types';

export interface PlugUnplugAssistantProps {
  isOpen: boolean;
  candidates: DeviceCandidate[];
  onClose: () => void;
  onPinpointed: (candidate: DeviceCandidate) => void;
}

type AssistantMode = 'unplug_replug' | 'plug_in';
type AssistantStep = 'choose' | 'wait_unplug' | 'wait_replug' | 'wait_plug' | 'found';

export const PlugUnplugAssistant: React.FC<PlugUnplugAssistantProps> = ({
  isOpen,
  candidates,
  onClose,
  onPinpointed,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [mode, setMode] = useState<AssistantMode>('unplug_replug');
  const [step, setStep] = useState<AssistantStep>('choose');
  const baselineIdsRef = useRef<Set<string>>(new Set());
  const atUnplugIdsRef = useRef<Set<string>>(new Set());
  const unpluggedIdsRef = useRef<Set<string>>(new Set());
  const [removedLabel, setRemovedLabel] = useState<string | null>(null);
  const [pinpointed, setPinpointed] = useState<DeviceCandidate | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setStep('choose');
      setRemovedLabel(null);
      setPinpointed(null);
      baselineIdsRef.current = new Set();
      atUnplugIdsRef.current = new Set();
      unpluggedIdsRef.current = new Set();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const currentMap = new Map(candidates.map((c) => [c.candidate_id, c]));

    if (step === 'wait_unplug') {
      const removed = Array.from(baselineIdsRef.current).filter((id) => !currentMap.has(id));
      if (removed.length > 0) {
        unpluggedIdsRef.current = new Set(removed);
        atUnplugIdsRef.current = new Set(candidates.map((c) => c.candidate_id));
        setRemovedLabel(removed[0]);
        setStep('wait_replug');
      }
    } else if (step === 'wait_replug') {
      const returned = Array.from(unpluggedIdsRef.current)
        .map((id) => currentMap.get(id))
        .find((c): c is DeviceCandidate => Boolean(c));
      const newlyAppeared = candidates.find((c) => !atUnplugIdsRef.current.has(c.candidate_id));
      const match = returned || newlyAppeared;
      if (match) {
        setPinpointed(match);
        setStep('found');
      }
    } else if (step === 'wait_plug') {
      const added = candidates.find((c) => !baselineIdsRef.current.has(c.candidate_id));
      if (added) {
        setPinpointed(added);
        setStep('found');
      }
    }
  }, [isOpen, step, candidates]);

  if (!isOpen) return null;

  const startMode = (selectedMode: AssistantMode) => {
    setMode(selectedMode);
    baselineIdsRef.current = new Set(candidates.map((c) => c.candidate_id));
    atUnplugIdsRef.current = new Set();
    unpluggedIdsRef.current = new Set();
    setRemovedLabel(null);
    setPinpointed(null);
    setStep(selectedMode === 'unplug_replug' ? 'wait_unplug' : 'wait_plug');
  };

  return (
    <div
      className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-4 space-y-3"
      data-testid="plug-unplug-assistant"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
            {mode === 'unplug_replug' ? (
              <Unplug className="w-4 h-4" />
            ) : (
              <Plug className="w-4 h-4" />
            )}
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('diagnostics:assistant.title')}
            </h4>
            <p className="text-[11px] text-slate-400">
              {t('diagnostics:assistant.subtitle')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-white/[0.06] cursor-pointer"
          aria-label={t('common:buttons.closeDialog')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {step === 'choose' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => startMode('unplug_replug')}
            className="text-left p-3 rounded-xl border border-white/[0.08] bg-black/20 hover:border-cyan-500/40 hover:bg-cyan-950/30 transition cursor-pointer"
          >
            <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <Unplug className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t('diagnostics:assistant.unplugReplugTitle')}</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {t('diagnostics:assistant.unplugReplugDesc')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => startMode('plug_in')}
            className="text-left p-3 rounded-xl border border-white/[0.08] bg-black/20 hover:border-cyan-500/40 hover:bg-cyan-950/30 transition cursor-pointer"
          >
            <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <Plug className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t('diagnostics:assistant.plugInTitle')}</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {t('diagnostics:assistant.plugInDesc')}
            </p>
          </button>
        </div>
      )}

      {step === 'wait_unplug' && (
        <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-950/20 flex items-center gap-2.5 text-xs text-amber-200">
          <Radio className="w-4 h-4 animate-pulse shrink-0 text-amber-400" />
          <span>{t('diagnostics:assistant.waitUnplug')}</span>
        </div>
      )}

      {step === 'wait_replug' && (
        <div className="p-3 rounded-xl border border-cyan-500/30 bg-cyan-950/30 flex items-center gap-2.5 text-xs text-cyan-100">
          <Radio className="w-4 h-4 animate-pulse shrink-0 text-cyan-400" />
          <span>
            {t('diagnostics:assistant.waitReplug', {
              device: removedLabel ?? 'UPS',
            })}
          </span>
        </div>
      )}

      {step === 'wait_plug' && (
        <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 flex items-center gap-2.5 text-xs text-emerald-100">
          <Radio className="w-4 h-4 animate-pulse shrink-0 text-emerald-400" />
          <span>{t('diagnostics:assistant.waitPlug')}</span>
        </div>
      )}

      {step === 'found' && pinpointed && (
        <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-emerald-200">
                {t('diagnostics:assistant.foundTitle')}
              </div>
              <div className="text-[11px] text-slate-300 font-mono truncate">
                {pinpointed.display_label} ({pinpointed.port_name})
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => startMode(mode)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-slate-300 hover:bg-white/[0.08] cursor-pointer"
            >
              {t('diagnostics:assistant.retry')}
            </button>
            <button
              type="button"
              onClick={() => {
                onPinpointed(pinpointed);
                onClose();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              {t('diagnostics:assistant.useDevice')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
