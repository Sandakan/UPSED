import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wifi, Usb, Loader2, X, Radio, AlertTriangle } from 'lucide-react';
import { api } from '../../lib/tauri';
import type { DeviceCandidate } from '../../lib/types';

export interface BridgeProbePanelProps {
  isOpen: boolean;
  candidates: DeviceCandidate[];
  onClose: () => void;
  onBridgeFound: (candidate: DeviceCandidate) => void;
}

export const BridgeProbePanel: React.FC<BridgeProbePanelProps> = ({
  isOpen,
  candidates,
  onClose,
  onBridgeFound,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [mode, setMode] = useState<'wifi' | 'usb'>('wifi');
  const [wifiTarget, setWifiTarget] = useState('upsed-bridge.local');
  const [usbTarget, setUsbTarget] = useState('');
  const [isProbing, setIsProbing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const wifiEditedRef = useRef(false);
  const probeReqIdRef = useRef(0);

  const serialCandidates = candidates.filter((c) => c.transport === 'Serial');
  const esp32Candidates = serialCandidates.filter((c) => c.vid === 0x303a);

  useEffect(() => {
    if (!isOpen) {
      probeReqIdRef.current += 1;
      setIsProbing(false);
      return;
    }
    let cancelled = false;
    wifiEditedRef.current = false;
    setErrorMsg(null);
    api
      .getBridgeFallbackHost()
      .then((host) => {
        if (!cancelled && !wifiEditedRef.current && host && host.trim()) {
          setWifiTarget(host.trim());
        }
      })
      .catch(() => {
        // Keep default upsed-bridge.local
      });
    return () => {
      cancelled = true;
      probeReqIdRef.current += 1;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!usbTarget && esp32Candidates.length > 0) {
      setUsbTarget(esp32Candidates[0].port_name);
    } else if (!usbTarget && serialCandidates.length > 0) {
      setUsbTarget(serialCandidates[0].port_name);
    }
  }, [usbTarget, esp32Candidates, serialCandidates]);

  if (!isOpen) return null;

  const handleProbe = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = (mode === 'wifi' ? wifiTarget : usbTarget).trim();
    if (!target) {
      setErrorMsg(t('diagnostics:bridgeProbe.targetRequired'));
      return;
    }
    const reqId = ++probeReqIdRef.current;
    setIsProbing(true);
    setErrorMsg(null);
    try {
      const found = await api.probeDiagnosticBridge(target);
      if (reqId !== probeReqIdRef.current) return;
      onBridgeFound(found);
      onClose();
    } catch (err) {
      if (reqId !== probeReqIdRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === probeReqIdRef.current) {
        setIsProbing(false);
      }
    }
  };

  return (
    <form
      onSubmit={(e) => void handleProbe(e)}
      className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-4 space-y-3"
      data-testid="bridge-probe-panel"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('diagnostics:bridgeProbe.title')}
            </h4>
            <p className="text-[11px] text-slate-400">
              {t('diagnostics:bridgeProbe.subtitle')}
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

      <div className="inline-flex rounded-xl p-1 bg-black/30 border border-white/[0.08] gap-1">
        <button
          type="button"
          onClick={() => setMode('wifi')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
            mode === 'wifi'
              ? 'bg-indigo-600/35 text-indigo-100 border border-indigo-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wifi className="w-3.5 h-3.5" />
          <span>{t('diagnostics:bridgeProbe.wifiTab')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('usb')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
            mode === 'usb'
              ? 'bg-indigo-600/35 text-indigo-100 border border-indigo-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Usb className="w-3.5 h-3.5" />
          <span>{t('diagnostics:bridgeProbe.usbTab')}</span>
        </button>
      </div>

      {mode === 'wifi' ? (
        <div className="space-y-1">
          <label
            htmlFor="bridge-probe-wifi-input"
            className="text-[11px] font-medium text-slate-300"
          >
            {t('diagnostics:bridgeProbe.wifiLabel')}
          </label>
          <input
            id="bridge-probe-wifi-input"
            type="text"
            value={wifiTarget}
            onChange={(e) => {
              wifiEditedRef.current = true;
              setWifiTarget(e.target.value);
            }}
            placeholder="upsed-bridge.local or 192.168.1.50"
            className="w-full px-3 py-2 rounded-xl bg-black/25 border border-white/[0.1] text-xs font-mono text-slate-100"
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <label
            htmlFor="bridge-probe-usb-select"
            className="text-[11px] font-medium text-slate-300"
          >
            {t('diagnostics:bridgeProbe.usbLabel')}
          </label>
          {serialCandidates.length > 0 ? (
            <select
              id="bridge-probe-usb-select"
              value={usbTarget}
              onChange={(e) => setUsbTarget(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/[0.12] text-xs font-mono text-slate-100"
            >
              {serialCandidates.map((c) => (
                <option key={c.candidate_id} value={c.port_name}>
                  {c.port_name} — {c.display_label}
                  {c.vid === 0x303a ? ' [ESP32-S3]' : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="bridge-probe-usb-select"
              type="text"
              value={usbTarget}
              onChange={(e) => setUsbTarget(e.target.value)}
              placeholder="COM7 or /dev/ttyACM0"
              className="w-full px-3 py-2 rounded-xl bg-black/25 border border-white/[0.1] text-xs font-mono text-slate-100"
            />
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl border border-rose-500/40 bg-rose-950/30 text-[11px] text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
        >
          {t('common:buttons.cancel')}
        </button>
        <button
          type="submit"
          disabled={isProbing}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white cursor-pointer"
        >
          {isProbing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Radio className="w-3.5 h-3.5" />
          )}
          <span>{t('diagnostics:bridgeProbe.probeBtn')}</span>
        </button>
      </div>
    </form>
  );
};
