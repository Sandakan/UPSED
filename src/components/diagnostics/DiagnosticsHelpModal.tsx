import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HelpCircle,
  Stethoscope,
  Unplug,
  ShieldCheck,
  Share2,
  X,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { PrimaryButton } from '../PrimaryButton';

export const DIAGNOSTICS_INTRO_SEEN_KEY = 'upsed-diagnostics-intro-seen';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function hasSeenDiagnosticsIntro(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(DIAGNOSTICS_INTRO_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markDiagnosticsIntroSeen(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DIAGNOSTICS_INTRO_SEEN_KEY, 'true');
  } catch {
    // Ignore storage errors (e.g. restricted webview contexts).
  }
}

export interface DiagnosticsHelpModalProps {
  isOpen: boolean;
  isOnDiagnosticsPage: boolean;
  onClose: () => void;
  onOpenDiagnostics?: () => void;
}

export const DiagnosticsHelpModal: React.FC<DiagnosticsHelpModalProps> = ({
  isOpen,
  isOnDiagnosticsPage,
  onClose,
  onOpenDiagnostics,
}) => {
  const { t } = useTranslation(['diagnostics', 'common']);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsClosing(false);
    } else if (shouldRender) {
      setIsClosing(true);
      const timer = setTimeout(() => {
        setShouldRender(false);
        setIsClosing(false);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [isOpen, shouldRender]);

  useEffect(() => {
    if (!isOpen) {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
      return;
    }
    if (!previousFocusRef.current) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
    }
    if (!shouldRender) return;

    const panel = dialogRef.current;
    const focusables = panel
      ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
      : [];
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      panel?.focus();
    }
  }, [isOpen, shouldRender]);

  useEffect(() => {
    return () => {
      if (previousFocusRef.current) {
        previousFocusRef.current.focus();
        previousFocusRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) return;
        const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (items.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!shouldRender) return null;

  const steps = [
    {
      icon: Unplug,
      accent: 'text-cyan-400 bg-cyan-950/60 border-cyan-700/50',
      title: t('diagnostics:helpModal.step1Title'),
      desc: t('diagnostics:helpModal.step1Desc'),
    },
    {
      icon: ShieldCheck,
      accent: 'text-emerald-400 bg-emerald-950/60 border-emerald-700/50',
      title: t('diagnostics:helpModal.step2Title'),
      desc: t('diagnostics:helpModal.step2Desc'),
    },
    {
      icon: Share2,
      accent: 'text-indigo-400 bg-indigo-950/60 border-indigo-700/50',
      title: t('diagnostics:helpModal.step3Title'),
      desc: t('diagnostics:helpModal.step3Desc'),
    },
  ];

  const handleOpenDiagnostics = () => {
    markDiagnosticsIntroSeen();
    onClose();
    onOpenDiagnostics?.();
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm ${
        isClosing ? 'animate-backdrop-out' : 'animate-backdrop-in'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="diagnostics-help-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col focus:outline-none ${
          isClosing ? 'animate-modal-out' : 'animate-modal-in'
        }`}
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        {/* Header */}
        <div className="p-5 border-b border-white/[0.07] flex items-start justify-between bg-black/20">
          <div className="flex items-center space-x-3.5">
            <div className="p-2.5 rounded-xl border bg-emerald-950/70 border-emerald-800/60 text-emerald-400">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="diagnostics-help-title"
                className="text-base font-semibold text-slate-100 flex items-center gap-2"
              >
                <span>{t('diagnostics:helpModal.title')}</span>
                <HelpCircle className="w-4 h-4 text-slate-400" />
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('diagnostics:helpModal.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-lg transition cursor-pointer"
            aria-label={t('common:buttons.closeDialog')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3">
          {steps.map(({ icon: Icon, accent, title, desc }, idx) => (
            <div
              key={title}
              className="p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02] flex items-start gap-3"
            >
              <div className={`p-2 rounded-lg border shrink-0 ${accent}`}>
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-slate-500">{idx + 1}.</span>
                  <span>{title}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}

          <div className="p-3 rounded-xl border border-emerald-700/35 bg-emerald-950/20 flex items-start gap-2.5 text-[11px] text-emerald-200">
            <Lock className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
            <span>{t('diagnostics:helpModal.safetyNote')}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-black/30 border-t border-white/[0.07] flex items-center justify-end gap-2">
          {!isOnDiagnosticsPage && onOpenDiagnostics ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] rounded-xl transition cursor-pointer"
              >
                {t('common:buttons.close')}
              </button>
              <PrimaryButton
                onClick={handleOpenDiagnostics}
                icon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                <span>{t('diagnostics:helpModal.openDiagnosticsBtn')}</span>
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton onClick={onClose}>
              <span>{t('diagnostics:helpModal.gotItBtn')}</span>
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
};
