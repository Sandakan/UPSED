import React from 'react';
import { useTranslation } from 'react-i18next';
import { Stethoscope, ArrowRight } from 'lucide-react';

export interface DiagnosticsCardProps {
  onOpenDiagnostics: () => void;
}

export const DiagnosticsCard: React.FC<DiagnosticsCardProps> = ({ onOpenDiagnostics }) => {
  const { t } = useTranslation(['settings']);

  return (
    <div
      className="rounded-2xl p-5 border flex flex-wrap items-center justify-between gap-4"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-start gap-3 max-w-2xl">
        <div className="p-2 rounded-xl bg-emerald-950/60 border border-emerald-700/50 text-emerald-400 shrink-0">
          <Stethoscope className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            {t('settings:diagnosticsSection.title')}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {t('settings:diagnosticsSection.description')}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenDiagnostics}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer shrink-0"
      >
        <span>{t('settings:diagnosticsSection.openBtn')}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
