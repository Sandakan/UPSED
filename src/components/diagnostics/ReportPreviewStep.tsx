import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  Mail,
  ShieldCheck,
  X,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { api } from '../../lib/tauri';
import { SUPPORT_EMAIL } from '../../lib/repo';
import {
  buildGitHubIssueUrl,
  buildMailtoUrl,
  exportReportFile,
  openExternalLink,
} from '../../lib/diagnosticsSubmission';
import type {
  DiagnosticAnalysis,
  ManualStageTestEntry,
  RedactionOptions,
  RenderedDiagnosticsReport,
} from '../../lib/types';

export interface ReportPreviewStepProps {
  analysis: DiagnosticAnalysis;
  manualTests: ManualStageTestEntry[];
  onBack: () => void;
  onCancel: () => void;
}

const DEFAULT_REDACTION: RedactionOptions = {
  include_firmware: true,
  include_usb_strings: true,
  include_sanitized_raw_responses: true,
  include_telemetry_structure: true,
  include_live_telemetry_values: false,
  include_serial_number: false,
  include_local_port_path: false,
  include_manual_stage_tests: true,
  include_bridge_logs: false,
  user_ups_brand_model: '',
  user_notes: '',
};

export const ReportPreviewStep: React.FC<ReportPreviewStepProps> = ({
  analysis,
  manualTests,
  onBack,
  onCancel,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [options, setOptions] = useState<RedactionOptions>(DEFAULT_REDACTION);
  const [report, setReport] = useState<RenderedDiagnosticsReport | null>(null);
  const [previewTab, setPreviewTab] = useState<'markdown' | 'json'>('markdown');
  const [consented, setConsented] = useState(false);
  const [isRendering, setIsRendering] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setConsented(false);
    setIsRendering(true);
    api
      .renderDiagnosticsReport(analysis, manualTests, options)
      .then((res) => {
        if (!cancelled) {
          setReport(res);
          setIsRendering(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReport(null);
          setIsRendering(false);
          setStatusBanner({
            kind: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [analysis, manualTests, options]);

  const toggleField = (key: keyof RedactionOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const copyMarkdown = async (silentOnSuccess = false): Promise<boolean> => {
    if (!report) return false;
    try {
      await navigator.clipboard.writeText(report.markdown);
      if (!silentOnSuccess) {
        setStatusBanner({ kind: 'success', message: t('diagnostics:report.copiedSuccess') });
      }
      return true;
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        message: t('diagnostics:report.copyError', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
      return false;
    }
  };

  const handleOpenGitHub = async () => {
    if (!report || !consented) return;
    const { url, bodyTruncated } = buildGitHubIssueUrl(report);
    if (bodyTruncated) {
      const copied = await copyMarkdown(true);
      if (!copied) return;
    }
    try {
      await openExternalLink(url);
      setStatusBanner({
        kind: bodyTruncated ? 'warning' : 'success',
        message: bodyTruncated
          ? t('diagnostics:report.githubOpenedTruncated')
          : t('diagnostics:report.githubOpened'),
      });
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        message: t('diagnostics:report.openError', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  };

  const handleOpenEmail = async () => {
    if (!report || !consented) return;
    const { url, bodyTruncated } = buildMailtoUrl(SUPPORT_EMAIL, report);
    if (bodyTruncated) {
      const copied = await copyMarkdown(true);
      if (!copied) return;
    }
    try {
      await openExternalLink(url);
      setStatusBanner({
        kind: bodyTruncated ? 'warning' : 'success',
        message: bodyTruncated
          ? t('diagnostics:report.emailOpenedTruncated', { email: SUPPORT_EMAIL })
          : t('diagnostics:report.emailOpened', { email: SUPPORT_EMAIL }),
      });
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        message: t('diagnostics:report.openError', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  };

  const handleExport = async (format: 'md' | 'json') => {
    if (!report || !consented) return;
    try {
      const savedPath = await exportReportFile(
        format === 'md' ? report.markdown : report.json,
        format
      );
      if (savedPath) {
        setStatusBanner({
          kind: 'success',
          message: t('diagnostics:report.exportedSuccess', { path: savedPath }),
        });
      }
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        message: t('diagnostics:report.exportError', {
          error: err instanceof Error ? err.message : String(err),
        }),
      });
    }
  };

  const redactionToggles: Array<{ key: keyof RedactionOptions; label: string }> = [
    { key: 'include_firmware', label: t('diagnostics:report.optFirmware') },
    { key: 'include_usb_strings', label: t('diagnostics:report.optUsbStrings') },
    { key: 'include_sanitized_raw_responses', label: t('diagnostics:report.optRawResponses') },
    { key: 'include_telemetry_structure', label: t('diagnostics:report.optTelemetryShape') },
    { key: 'include_live_telemetry_values', label: t('diagnostics:report.optLiveTelemetry') },
    { key: 'include_serial_number', label: t('diagnostics:report.optSerialNumber') },
    { key: 'include_local_port_path', label: t('diagnostics:report.optPortPath') },
  ];
  if (analysis.bridge_context) {
    redactionToggles.push({
      key: 'include_bridge_logs',
      label: t('diagnostics:report.optBridgeLogs'),
    });
  }
  if (manualTests.length > 0) {
    redactionToggles.push({
      key: 'include_manual_stage_tests',
      label: t('diagnostics:report.optManualTests', { count: manualTests.length }),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-100">
            {t('diagnostics:report.title')}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">{t('diagnostics:report.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-rose-300 border border-rose-500/30 bg-rose-950/20 hover:bg-rose-900/30 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>{t('diagnostics:report.cancelDiscard')}</span>
        </button>
      </div>

      {/* Optional User Info */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-slate-300">
            {t('diagnostics:report.userModelLabel')}
          </label>
          <input
            type="text"
            value={options.user_ups_brand_model ?? ''}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, user_ups_brand_model: e.target.value }))
            }
            placeholder={t('diagnostics:report.userModelPlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-black/25 border border-white/[0.1] text-xs text-slate-100"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-slate-300">
            {t('diagnostics:report.userNotesLabel')}
          </label>
          <input
            type="text"
            value={options.user_notes ?? ''}
            onChange={(e) => setOptions((prev) => ({ ...prev, user_notes: e.target.value }))}
            placeholder={t('diagnostics:report.userNotesPlaceholder')}
            className="w-full px-3 py-2 rounded-xl bg-black/25 border border-white/[0.1] text-xs text-slate-100"
          />
        </div>
      </div>

      {/* Redaction Controls */}
      <div className="p-4 rounded-xl border border-white/[0.08] bg-white/[0.02] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>{t('diagnostics:report.redactionTitle')}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {redactionToggles.map(({ key, label }) => (
            <label
              key={String(key)}
              className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(options[key])}
                onChange={() => toggleField(key)}
                className="accent-emerald-500"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {report && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.06] text-[10.5px]">
            {report.redacted_fields.map((f) => (
              <span
                key={f}
                className="px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/50 text-emerald-300"
              >
                Redacted: {f}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Preview Tabs */}
      <div className="rounded-xl border border-white/[0.08] bg-black/30 overflow-hidden">
        <div className="px-3 py-2 border-b border-white/[0.07] flex items-center justify-between">
          <div className="inline-flex gap-1">
            {(['markdown', 'json'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPreviewTab(tab)}
                className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  previewTab === tab
                    ? 'bg-emerald-600/25 text-emerald-200 border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab === 'markdown' ? 'Markdown' : 'JSON'}
              </button>
            ))}
          </div>
          {isRendering && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
        </div>
        <pre
          className="p-4 max-h-72 overflow-auto text-[11px] font-mono text-slate-200 whitespace-pre-wrap break-words"
          data-testid="report-preview-content"
        >
          {report ? (previewTab === 'markdown' ? report.markdown : report.json) : ''}
        </pre>
      </div>

      {/* Consent Checkbox */}
      <label className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-950/15 flex items-start gap-2.5 text-xs text-emerald-100 cursor-pointer">
        <input
          type="checkbox"
          checked={consented}
          onChange={(e) => setConsented(e.target.checked)}
          className="mt-0.5 accent-emerald-500"
        />
        <span>{t('diagnostics:report.consentLabel')}</span>
      </label>

      {statusBanner && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            statusBanner.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
              : statusBanner.kind === 'warning'
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/25 text-rose-200'
          }`}
        >
          {statusBanner.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusBanner.message}</span>
        </div>
      )}

      {/* Share / Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.07]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/[0.06] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t('diagnostics:nav.backToAnalysis')}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!report || !consented}
            onClick={() => void copyMarkdown(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{t('diagnostics:report.copyBtn')}</span>
          </button>
          <button
            type="button"
            disabled={!report || !consented}
            onClick={() => void handleExport('md')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.md</span>
          </button>
          <button
            type="button"
            disabled={!report || !consented}
            onClick={() => void handleExport('json')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>.json</span>
          </button>
          <button
            type="button"
            disabled={!report || !consented}
            onClick={() => void handleOpenEmail()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-cyan-500/40 bg-cyan-950/35 text-cyan-200 hover:bg-cyan-900/45 disabled:opacity-40 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{t('diagnostics:report.emailBtn')}</span>
          </button>
          <button
            type="button"
            disabled={!report || !consented}
            onClick={() => void handleOpenGitHub()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t('diagnostics:report.githubBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
