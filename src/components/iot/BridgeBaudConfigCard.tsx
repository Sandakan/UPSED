import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gauge, Loader2, Save, Lock } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { api } from '../../lib/tauri';
import { useAuth } from '../../lib/auth';
import type { BridgeStatus } from '../../lib/types';

const BAUD_OPTIONS = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

export interface BridgeBaudConfigCardProps {
  status: BridgeStatus | null;
  portName?: string | null;
  onStatusUpdate: (st: BridgeStatus | null) => void;
}

export const BridgeBaudConfigCard: React.FC<BridgeBaudConfigCardProps> = ({
  status,
  portName,
  onStatusUpdate,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const auth = useAuth();
  const currentBaud = status?.saved_ups_baud ?? status?.ups_baud ?? 2400;
  const [selectedBaud, setSelectedBaud] = useState<number>(currentBaud);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setSelectedBaud(currentBaud);
  }, [currentBaud]);

  const handleSave = () => {
    void auth.requireAuth(async () => {
      setIsSaving(true);
      try {
        const updated = await api.saveBridgeUpsBaud(selectedBaud, portName ?? null, null);
        onStatusUpdate(updated);
        toast.success(t('diagnostics:iotBaud.savedToast', { baud: selectedBaud }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSaving(false);
      }
    }, t('diagnostics:iotBaud.authPrompt'));
  };

  return (
    <div className="rounded-2xl p-5 border border-white/[0.08] bg-[#1e232d]/80 lg:col-span-2 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center space-x-2.5">
          <Gauge className="w-5 h-5 text-cyan-400 shrink-0" />
          <div>
            <h3 className="text-base font-semibold text-white">
              {t('diagnostics:iotBaud.title')}
            </h3>
            <p className="text-xs text-slate-400">{t('diagnostics:iotBaud.subtitle')}</p>
          </div>
        </div>
        {!status && (
          <span className="text-[11px] text-slate-400">{t('diagnostics:iotBaud.offline')}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="text-xs text-slate-300 font-mono">
          {t('diagnostics:iotBaud.currentLabel', {
            active: status?.ups_baud ?? 2400,
            saved: status?.saved_ups_baud ?? 2400,
          })}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedBaud}
            disabled={!status || isSaving}
            onChange={(e) => setSelectedBaud(Number(e.target.value))}
            aria-label={t('diagnostics:iotBaud.selectAriaLabel')}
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
            disabled={!status || isSaving || selectedBaud === currentBaud}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : !auth.status?.authenticated ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{t('diagnostics:iotBaud.saveBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
