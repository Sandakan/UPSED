import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Check, CheckCircle2, RotateCcw, Save } from 'lucide-react';
import { PrimaryButton } from '../PrimaryButton';

export interface UnsavedActionBarProps {
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  savedNotice: boolean;
  onDiscard: () => void;
  onSave: () => void;
}

export const UnsavedActionBar: React.FC<UnsavedActionBarProps> = ({
  hasUnsavedChanges,
  isSaving,
  savedNotice,
  onDiscard,
  onSave,
}) => {
  const { t } = useTranslation(['settings', 'common']);

  return (
    <div
      className={`transition-all duration-300 ease-out ${
        hasUnsavedChanges ? 'sticky bottom-3 z-30' : 'relative z-10'
      }`}
    >
      <div
        className={`rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all duration-300 ${
          hasUnsavedChanges ? 'shadow-2xl backdrop-blur-xl' : 'shadow-sm'
        }`}
        style={
          hasUnsavedChanges
            ? {
                backgroundColor: 'rgba(15, 23, 42, 0.94)',
                borderColor: 'rgba(245, 158, 11, 0.4)',
                boxShadow:
                  '0 20px 35px -10px rgba(0, 0, 0, 0.7), 0 0 25px -5px rgba(245, 158, 11, 0.25)',
              }
            : {
                backgroundColor: 'var(--card-bg)',
                borderColor: savedNotice ? 'rgba(34, 197, 94, 0.4)' : 'var(--card-border)',
              }
        }
      >
        {/* Left status indicator */}
        <div className="flex items-center space-x-3">
          {hasUnsavedChanges ? (
            <>
              <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
                <AlertCircle className="w-4 h-4" />
              </div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold text-slate-100">
                  {t('settings:unsavedBar.title')}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Pending
                </span>
              </div>
            </>
          ) : savedNotice ? (
            <>
              <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
                <Check className="w-4 h-4" />
              </div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold text-emerald-400">
                  {t('settings:unsavedBar.savedNotice')}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Saved
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-400 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-medium text-slate-400">
                  {t('settings:unsavedBar.allSaved')}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Right action buttons */}
        <div className="flex items-center justify-end space-x-2.5 shrink-0">
          <button
            type="button"
            onClick={onDiscard}
            disabled={!hasUnsavedChanges || isSaving}
            className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center space-x-1.5 transition ${
              hasUnsavedChanges
                ? 'text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] cursor-pointer'
                : 'text-slate-600 bg-white/[0.02] border border-white/[0.04] cursor-not-allowed opacity-40'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('settings:unsavedBar.discard')}</span>
          </button>

          {hasUnsavedChanges ? (
            <PrimaryButton
              onClick={onSave}
              isLoading={isSaving}
              icon={<Save className="w-3.5 h-3.5" />}
              size="md"
            >
              <span>
                {isSaving ? t('settings:unsavedBar.saving') : t('settings:unsavedBar.save')}
              </span>
            </PrimaryButton>
          ) : (
            <button
              type="button"
              disabled
              className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-500 bg-white/[0.04] border border-white/[0.08] cursor-not-allowed flex items-center space-x-1.5 opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('settings:unsavedBar.save')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
