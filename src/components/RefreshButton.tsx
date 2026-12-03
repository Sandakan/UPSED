import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';

export interface RefreshButtonProps {
  onClick: () => void;
  isLoading?: boolean;
  disabled?: boolean;
  label?: string;
  loadingLabel?: string;
  title?: string;
  className?: string;
  iconClassName?: string;
}

export const RefreshButton: React.FC<RefreshButtonProps> = ({
  onClick,
  isLoading = false,
  disabled = false,
  label,
  loadingLabel,
  title,
  className = '',
  iconClassName = 'text-emerald-400',
}) => {
  const { t } = useTranslation(['common']);
  const resolvedLabel = label ?? t('common:buttons.refresh');
  const resolvedLoadingLabel = loadingLabel ?? t('common:buttons.reading');
  const resolvedTitle = title ?? t('common:buttons.refresh');

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || isLoading}
      className={`flex items-center space-x-1.5 py-1.5 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.08] text-slate-200 border border-white/[0.08] text-xs transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed self-start sm:self-auto ${className}`}
      title={resolvedTitle}
    >
      <RefreshCw
        className={`w-3.5 h-3.5 ${iconClassName} ${isLoading ? 'animate-spin' : ''}`}
      />
      <span>{isLoading ? resolvedLoadingLabel : resolvedLabel}</span>
    </button>
  );
};
