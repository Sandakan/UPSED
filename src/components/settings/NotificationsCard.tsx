import React from 'react';
import { useTranslation } from 'react-i18next';
import { Bell } from 'lucide-react';

export interface NotificationsCardProps {
  osNotifVal: boolean;
  onToggleOsNotif: (val: boolean) => void;
  inAppToastVal: boolean;
  onToggleInAppToast: (val: boolean) => void;
}

export const NotificationsCard: React.FC<NotificationsCardProps> = ({
  osNotifVal,
  onToggleOsNotif,
  inAppToastVal,
  onToggleInAppToast,
}) => {
  const { t } = useTranslation(['settings', 'common']);

  return (
    <div
      className="rounded-2xl p-5 shadow-sm border transition space-y-3.5"
      style={{
        backgroundColor: 'var(--card-bg)',
        borderColor: 'var(--card-border)',
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Bell className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:notificationsSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:notificationsSection.desc')}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:notificationsSection.osNotifTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:notificationsSection.osNotifDesc')}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={osNotifVal}
              onChange={(e) => onToggleOsNotif(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
          </label>
        </div>

        <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:notificationsSection.inAppNotifTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:notificationsSection.inAppNotifDesc')}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={inAppToastVal}
              onChange={(e) => onToggleInAppToast(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]" />
          </label>
        </div>
      </div>
    </div>
  );
};
