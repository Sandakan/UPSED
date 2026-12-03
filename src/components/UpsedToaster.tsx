import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToaster, toast, resolveValue, Toast } from 'react-hot-toast';
import {
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  Info,
  X,
  Zap,
  BatteryWarning,
  Thermometer,
} from 'lucide-react';
import { EventLogRecord, EventSeverity } from '../lib/types';

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastData {
  event?: EventLogRecord;
  title?: string;
  description?: string;
  action?: ToastAction;
}

const SEVERITY_CLASS: Record<EventSeverity, string> = {
  critical: 'upsed-toast-critical',
  warning: 'upsed-toast-warning',
  success: 'upsed-toast-success',
  info: 'upsed-toast-info',
};

function resolveFallbackMeta(type: Toast['type']): { severity: EventSeverity; titleKey: string } {
  switch (type) {
    case 'success':
      return { severity: 'success', titleKey: 'common:toast.fallback.success' };
    case 'error':
      return { severity: 'critical', titleKey: 'common:toast.fallback.error' };
    case 'loading':
      return { severity: 'info', titleKey: 'common:toast.fallback.loading' };
    default:
      return { severity: 'info', titleKey: 'common:toast.fallback.default' };
  }
}

function getEffectiveDuration(t: Toast): number | null {
  const duration = t.duration ?? (t.type === 'success' ? 2000 : 4000);
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

function parseToastData(raw: unknown): ToastData | null {
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as ToastData;
      }
    } catch {
      return null;
    }
  } else if (raw && typeof raw === 'object') {
    return raw as ToastData;
  }
  return null;
}

function renderToastIcon(eventType: string, severity: EventSeverity) {
  if (eventType.includes('BATTERY')) return <BatteryWarning className="w-4 h-4" />;
  if (eventType.includes('TEMP')) return <Thermometer className="w-4 h-4" />;
  if (eventType.includes('UTILITY') || eventType.includes('LINE')) return <Zap className="w-4 h-4" />;

  switch (severity) {
    case 'critical':
      return <AlertOctagon className="w-4 h-4" />;
    case 'warning':
      return <AlertTriangle className="w-4 h-4" />;
    case 'success':
      return <CheckCircle2 className="w-4 h-4" />;
    case 'info':
    default:
      return <Info className="w-4 h-4" />;
  }
}

export const UpsedToaster: React.FC = () => {
  const { t: translate, i18n } = useTranslation(['common']);
  const { toasts, handlers } = useToaster();
  const { startPause, endPause } = handlers;
  const [isPaused, setIsPaused] = useState(false);

  const handleMouseEnter = () => {
    setIsPaused(true);
    startPause();
  };

  const handleMouseLeave = () => {
    setIsPaused(false);
    endPause();
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="fixed bottom-4 right-4 z-50 flex flex-col space-y-2.5 max-w-md w-full pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((t) => {
        const raw = resolveValue(t.message, t);
        if (React.isValidElement(raw)) {
          return <React.Fragment key={t.id}>{raw}</React.Fragment>;
        }

        const data = parseToastData(raw);
        const fallback = resolveFallbackMeta(t.type);
        const event = data?.event;
        const severity: EventSeverity = event?.severity || fallback.severity;
        const title = data?.title || translate(fallback.titleKey as any);
        const description = data?.description || (typeof raw === 'string' ? raw : '');
        const durationMs = getEffectiveDuration(t);

        return (
          <div
            key={t.id}
            role={severity === 'critical' ? 'alert' : 'status'}
            className={`pointer-events-auto transform transition-all duration-300 ease-out ${
              t.visible ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-2 opacity-0 scale-95'
            } upsed-toast-card ${SEVERITY_CLASS[severity]} relative overflow-hidden rounded-xl p-3.5 text-slate-200`}
          >
            {/* Slim left severity bar */}
            <div
              className="absolute top-0 left-0 bottom-0 w-1"
              style={{ backgroundColor: 'var(--toast-accent)' }}
            />

            <div className="flex items-start justify-between gap-3 pl-2">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className="p-2 rounded-lg border shrink-0 mt-0.5"
                  style={{
                    backgroundColor: 'var(--toast-tint-bg)',
                    borderColor: 'var(--toast-tint-border)',
                    color: 'var(--toast-icon-fg)',
                  }}
                >
                  {renderToastIcon(event?.event_type || '', severity)}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="text-sm font-semibold tracking-tight text-slate-100 truncate">
                      {title}
                    </span>

                    <span
                      className="inline-flex items-center gap-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0"
                      style={{
                        backgroundColor: 'var(--toast-tint-bg)',
                        borderColor: 'var(--toast-tint-border)',
                        color: 'var(--toast-tint-fg)',
                      }}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          severity === 'critical' ? 'animate-pulse' : ''
                        }`}
                        style={{ backgroundColor: 'var(--toast-accent)' }}
                      />
                      <span>{translate(`common:toast.severity.${severity}` as any)}</span>
                    </span>

                    {event?.ups_id && (
                      <span className="text-[10px] text-slate-400 bg-white/[0.04] border border-white/[0.08] px-1.5 py-0.5 rounded font-mono">
                        {event.ups_id}
                      </span>
                    )}
                  </div>

                  {description && (
                    <p className="text-xs text-slate-300 leading-relaxed break-words">
                      {description}
                    </p>
                  )}

                  {data?.action && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          data.action?.onClick();
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] transition cursor-pointer"
                      >
                        {data.action.label}
                      </button>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-400 tabular-nums pt-0.5">
                    {event?.timestamp
                      ? new Date(event.timestamp).toLocaleTimeString(i18n.language, {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : translate('common:toast.justNow')}
                  </p>
                </div>
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={() => toast.dismiss(t.id)}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-lg hover:bg-white/[0.06] transition shrink-0 cursor-pointer"
                aria-label={translate('common:toast.dismiss')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Auto-dismiss progress bar */}
            {durationMs !== null && (
              <div
                className="toast-progress-bar absolute bottom-0 left-1 right-0 h-[2px] opacity-80"
                style={{
                  backgroundColor: 'var(--toast-accent)',
                  animationDuration: `${durationMs}ms`,
                  animationPlayState: isPaused ? 'paused' : 'running',
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

export default UpsedToaster;
