import { useState, useEffect, useMemo, forwardRef, useImperativeHandle, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Battery,
  Clock,
  Shield,
  Save,
  Check,
  Zap,
  Bell,
  Monitor,
  Sun,
  Moon,
  AlertTriangle,
  Languages,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  Activity,
  Star,
  Trash2,
  Cpu,
  KeyRound,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../lib/auth';
import { isEnabled as isAutostartEnabled, enable as enableAutostart, disable as disableAutostart } from '@tauri-apps/plugin-autostart';
import { api } from '../lib/tauri';
import { UpsMetadata, ThemeMode } from '../lib/types';
import { PrimaryButton } from '../components/PrimaryButton';
import { StorageUsageCard } from '../components/StorageUsageCard';
import { AppUpdatesCard } from '../components/AppUpdatesCard';
import { AppUpdaterState } from '../lib/updater';
import {
  calculateActiveWatts,
  BatteryChemistry,
} from '../lib/battery';
import { getAppLanguageMode, setAppLanguage, AppLanguageMode } from '../lib/i18n';

export interface SettingsHandle {
  save: () => Promise<boolean>;
  discard: () => void;
}

export interface SettingsProps {
  pollInterval: number;
  onPollIntervalChange: (val: number) => void;
  batteryBridgeActive: boolean;
  onBatteryBridgeChange: (val: boolean) => void;
  metadata?: UpsMetadata | null;
  onUpdateMetadata?: (val: UpsMetadata) => void;
  profiles?: UpsMetadata[];
  onSelectUps?: (upsId: string) => void;
  onProfilesChanged?: () => void;
  osNotificationsEnabled: boolean;
  onOsNotificationsChange: (val: boolean) => void;
  inAppToastsEnabled: boolean;
  onInAppToastsChange: (val: boolean) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  showOutageHighlights?: boolean;
  onShowOutageHighlightsChange?: (val: boolean) => void;
  downsamplingMaxPoints?: number;
  onDownsamplingMaxPointsChange?: (val: number) => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onOpenAbout?: () => void;
  updater?: AppUpdaterState;
}

interface PersistedSettings {
  theme: ThemeMode;
  lang: AppLanguageMode;
  interval: number;
  bridge: boolean;
  autostart: boolean;
  startMinimized: boolean;
  closeToMinimize: boolean;
  osNotif: boolean;
  inAppToast: boolean;
  outageHighlights: boolean;
  downsamplingMaxPoints: number;
  urgentFastPoll: boolean;
  upsName: string;
  ratedVa: number;
  powerFactor: number;
  batteryVoltage: number;
  batteryCapacityAh: number;
  batteryChemistry: BatteryChemistry;
  topology: string;
}

export const Settings = forwardRef<SettingsHandle, SettingsProps>(
  (
    {
      pollInterval,
      onPollIntervalChange,
      batteryBridgeActive,
      onBatteryBridgeChange,
      metadata,
      onUpdateMetadata,
      profiles = [],
      onSelectUps,
      onProfilesChanged,
      osNotificationsEnabled,
      onOsNotificationsChange,
      inAppToastsEnabled,
      onInAppToastsChange,
      themeMode,
      onThemeModeChange,
      showOutageHighlights = true,
      onShowOutageHighlightsChange,
      downsamplingMaxPoints = 5000,
      onDownsamplingMaxPointsChange,
      onDirtyChange,
      onOpenAbout,
      updater,
    },
    ref
  ) => {
    const { t } = useTranslation(['settings', 'common']);
    const [currentTheme, setCurrentTheme] = useState<ThemeMode>(themeMode);
    const [currentLangMode, setCurrentLangMode] = useState<AppLanguageMode>(getAppLanguageMode());
    const [intervalVal, setIntervalVal] = useState(pollInterval);
    const [urgentFastPollVal, setUrgentFastPollVal] = useState(true);
    const [bridgeVal, setBridgeVal] = useState(batteryBridgeActive);
    const [osNotifVal, setOsNotifVal] = useState(osNotificationsEnabled);
    const [inAppToastVal, setInAppToastVal] = useState(inAppToastsEnabled);
    const [outageHighlightsVal, setOutageHighlightsVal] = useState<boolean>(showOutageHighlights);
    const [downsamplingVal, setDownsamplingVal] = useState<number>(downsamplingMaxPoints);
    const [autostartVal, setAutostartVal] = useState(false);
    const [startMinimizedVal, setStartMinimizedVal] = useState(true);
    const [closeToMinimizeVal, setCloseToMinimizeVal] = useState(true);
    const [savedNotice, setSavedNotice] = useState(false);
    const [isDev, setIsDev] = useState<boolean>(import.meta.env.DEV);
    const [isSaving, setIsSaving] = useState(false);
    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [persisted, setPersisted] = useState<PersistedSettings | null>(null);

    // UPS Profile state
    const [upsName, setUpsName] = useState(metadata?.name || 'Connected UPS');
    const [ratedVa, setRatedVa] = useState(metadata?.rated_va || 1000);
    const [powerFactor, setPowerFactor] = useState(metadata?.power_factor || 0.8);
    const [batteryVoltage, setBatteryVoltage] = useState(metadata?.battery_voltage || 24);
    const [batteryCapacityAh, setBatteryCapacityAh] = useState(metadata?.battery_capacity_ah || 9.0);
    const [batteryChemistry, setBatteryChemistry] = useState<BatteryChemistry>(
      (metadata?.battery_chemistry as BatteryChemistry) || 'VRLA_SLA'
    );
    const [topology, setTopology] = useState(metadata?.topology || 'Online');

    // Authentication & Access Control state
    const auth = useAuth();
    const [currentPw, setCurrentPw] = useState('');
    const [newPw, setNewPw] = useState('');
    const [confirmNewPw, setConfirmNewPw] = useState('');
    const [showPw, setShowPw] = useState(false);
    const [isChangingPw, setIsChangingPw] = useState(false);
    const [pwChangeError, setPwChangeError] = useState<string | null>(null);
    const [pwChangeSuccess, setPwChangeSuccess] = useState<string | null>(null);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
    const [isResetting, setIsResetting] = useState(false);

    useEffect(() => {
      setCurrentTheme(themeMode);
    }, [themeMode]);

    useEffect(() => {
      let isMounted = true;
      Promise.all([
        api.isDevMode().catch(() => import.meta.env.DEV),
        isAutostartEnabled().catch(() => false),
        api.getCloseToMinimize().catch(() => true),
        api.getStartMinimized().catch(() => true),
        api.getUrgentFastPoll().catch(() => true),
      ]).then(([devMode, autostart, closeToMin, startMin, urgFast]) => {
        if (!isMounted) return;
        setIsDev(devMode);
        setAutostartVal(autostart);
        setCloseToMinimizeVal(closeToMin);
        setStartMinimizedVal(startMin);
        setUrgentFastPollVal(urgFast);

        const initial: PersistedSettings = {
          theme: themeMode,
          lang: getAppLanguageMode(),
          interval: pollInterval,
          urgentFastPoll: urgFast,
          bridge: batteryBridgeActive,
          autostart,
          startMinimized: startMin,
          closeToMinimize: closeToMin,
          osNotif: osNotificationsEnabled,
          inAppToast: inAppToastsEnabled,
          outageHighlights: showOutageHighlights,
          downsamplingMaxPoints,
          upsName: metadata?.name || 'Connected UPS',
          ratedVa: metadata?.rated_va || 1000,
          powerFactor: metadata?.power_factor || 0.8,
          batteryVoltage: metadata?.battery_voltage || 24,
          batteryCapacityAh: metadata?.battery_capacity_ah || 9.0,
          batteryChemistry: (metadata?.battery_chemistry as BatteryChemistry) || 'VRLA_SLA',
          topology: metadata?.topology || 'Online',
        };
        setPersisted(initial);
        setIsInitialLoading(false);
      });

      return () => {
        isMounted = false;
      };
    }, []);

    useEffect(() => {
      if (metadata) {
        setUpsName(metadata.name);
        setRatedVa(metadata.rated_va);
        setPowerFactor(metadata.power_factor || 0.8);
        setBatteryVoltage(metadata.battery_voltage);
        setBatteryCapacityAh(metadata.battery_capacity_ah);
        setBatteryChemistry((metadata.battery_chemistry as BatteryChemistry) || 'VRLA_SLA');
        setTopology(metadata.topology || 'Online');

        setPersisted((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            upsName: metadata.name,
            ratedVa: metadata.rated_va,
            powerFactor: metadata.power_factor || 0.8,
            batteryVoltage: metadata.battery_voltage,
            batteryCapacityAh: metadata.battery_capacity_ah,
            batteryChemistry: (metadata.battery_chemistry as BatteryChemistry) || 'VRLA_SLA',
            topology: metadata.topology || 'Online',
          };
        });
      }
    }, [metadata]);

    const derivedWatts = calculateActiveWatts(ratedVa, powerFactor);

    const hasUnsavedChanges = useMemo(() => {
      if (isInitialLoading || !persisted) return false;
      const isBasicDirty =
        currentTheme !== persisted.theme ||
        currentLangMode !== persisted.lang ||
        intervalVal !== persisted.interval ||
        urgentFastPollVal !== persisted.urgentFastPoll ||
        bridgeVal !== persisted.bridge ||
        autostartVal !== persisted.autostart ||
        startMinimizedVal !== persisted.startMinimized ||
        closeToMinimizeVal !== persisted.closeToMinimize ||
        osNotifVal !== persisted.osNotif ||
        inAppToastVal !== persisted.inAppToast ||
        outageHighlightsVal !== persisted.outageHighlights ||
        downsamplingVal !== persisted.downsamplingMaxPoints;

      if (isBasicDirty) return true;

      if (metadata) {
        const isProfileDirty =
          upsName.trim() !== persisted.upsName.trim() ||
          Number(ratedVa) !== Number(persisted.ratedVa) ||
          Number(powerFactor) !== Number(persisted.powerFactor) ||
          Number(batteryVoltage) !== Number(persisted.batteryVoltage) ||
          Number(batteryCapacityAh) !== Number(persisted.batteryCapacityAh) ||
          batteryChemistry !== persisted.batteryChemistry ||
          topology !== persisted.topology;
        if (isProfileDirty) return true;
      }

      return false;
    }, [
      isInitialLoading,
      persisted,
      currentTheme,
      currentLangMode,
      intervalVal,
      bridgeVal,
      autostartVal,
      startMinimizedVal,
      closeToMinimizeVal,
      osNotifVal,
      inAppToastVal,
      outageHighlightsVal,
      downsamplingVal,
      metadata,
      upsName,
      ratedVa,
      powerFactor,
      batteryVoltage,
      batteryCapacityAh,
      batteryChemistry,
      topology,
    ]);

    useEffect(() => {
      onDirtyChange?.(hasUnsavedChanges);
    }, [hasUnsavedChanges, onDirtyChange]);

    const handleDiscard = useCallback(() => {
      if (!persisted) return;
      setCurrentTheme(persisted.theme);
      onThemeModeChange(persisted.theme);
      setCurrentLangMode(persisted.lang);
      setAppLanguage(persisted.lang);
      setIntervalVal(persisted.interval);
      setBridgeVal(persisted.bridge);
      setAutostartVal(persisted.autostart);
      setStartMinimizedVal(persisted.startMinimized);
      setCloseToMinimizeVal(persisted.closeToMinimize);
      setOsNotifVal(persisted.osNotif);
      setInAppToastVal(persisted.inAppToast);
      setOutageHighlightsVal(persisted.outageHighlights);
      setDownsamplingVal(persisted.downsamplingMaxPoints);
      setUpsName(persisted.upsName);
      setRatedVa(persisted.ratedVa);
      setPowerFactor(persisted.powerFactor);
      setBatteryVoltage(persisted.batteryVoltage);
      setBatteryCapacityAh(persisted.batteryCapacityAh);
      setBatteryChemistry(persisted.batteryChemistry);
      setTopology(persisted.topology);
    }, [persisted, onThemeModeChange]);

    const handleSave = useCallback(async (): Promise<boolean> => {
      setIsSaving(true);
      try {
        onPollIntervalChange(intervalVal);
        onBatteryBridgeChange(bridgeVal);
        onOsNotificationsChange(osNotifVal);
        onInAppToastsChange(inAppToastVal);
        onShowOutageHighlightsChange?.(outageHighlightsVal);
        onDownsamplingMaxPointsChange?.(downsamplingVal);
        onThemeModeChange(currentTheme);

        await api.setBatteryBridgeStatus(bridgeVal);
        await api.setCloseToMinimize(closeToMinimizeVal);
        await api.setStartMinimized(startMinimizedVal);
        await api.setUrgentFastPoll(urgentFastPollVal);
        await api.setTheme(currentTheme);

        if (!isDev) {
          if (autostartVal) {
            await enableAutostart();
          } else {
            await disableAutostart();
          }
        }

        if (metadata) {
          const updatedMeta: UpsMetadata = {
            ...metadata,
            name: upsName.trim() || 'Connected UPS',
            rated_va: Math.max(50, Number(ratedVa)),
            power_factor: Number(powerFactor),
            rated_watts: derivedWatts,
            battery_voltage: Number(batteryVoltage),
            battery_capacity_ah: Number(batteryCapacityAh),
            battery_chemistry: batteryChemistry,
            topology,
            updated_at: new Date().toISOString(),
          };
          await api.saveUpsMetadata(updatedMeta);
          onUpdateMetadata?.(updatedMeta);
        }

        setPersisted({
          theme: currentTheme,
          lang: currentLangMode,
          interval: intervalVal,
          urgentFastPoll: urgentFastPollVal,
          bridge: bridgeVal,
          autostart: autostartVal,
          startMinimized: startMinimizedVal,
          closeToMinimize: closeToMinimizeVal,
          osNotif: osNotifVal,
          inAppToast: inAppToastVal,
          outageHighlights: outageHighlightsVal,
          downsamplingMaxPoints: downsamplingVal,
          upsName: upsName.trim() || 'Connected UPS',
          ratedVa: Math.max(50, Number(ratedVa)),
          powerFactor: Number(powerFactor),
          batteryVoltage: Number(batteryVoltage),
          batteryCapacityAh: Number(batteryCapacityAh),
          batteryChemistry,
          topology,
        });

        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2500);

        return true;
      } catch (e: any) {
        console.error('Failed to save settings:', e);
        toast.custom(
          JSON.stringify({
            title: t('settings:toasts.saveErrorTitle'),
            description: t('settings:toasts.saveError', {
              error: e?.message || String(e),
            }),
            event: {
              severity: 'critical',
              event_type: 'SETTINGS_ERROR',
              timestamp: new Date().toISOString(),
            },
          })
        );
        return false;
      } finally {
        setIsSaving(false);
      }
    }, [
      intervalVal,
      bridgeVal,
      osNotifVal,
      inAppToastVal,
      outageHighlightsVal,
      downsamplingVal,
      currentTheme,
      onPollIntervalChange,
      onBatteryBridgeChange,
      onOsNotificationsChange,
      onInAppToastsChange,
      onShowOutageHighlightsChange,
      onDownsamplingMaxPointsChange,
      onThemeModeChange,
      closeToMinimizeVal,
      startMinimizedVal,
      isDev,
      autostartVal,
      metadata,
      upsName,
      ratedVa,
      powerFactor,
      derivedWatts,
      batteryVoltage,
      batteryCapacityAh,
      batteryChemistry,
      topology,
      onUpdateMetadata,
      currentLangMode,
      t,
    ]);

    useImperativeHandle(
      ref,
      () => ({
        save: handleSave,
        discard: handleDiscard,
      }),
      [handleSave, handleDiscard]
    );

    const handleLanguageChange = (mode: AppLanguageMode) => {
      setCurrentLangMode(mode);
      setAppLanguage(mode);
    };

    const handleChangePassword = async (e: React.FormEvent) => {
      e.preventDefault();
      setPwChangeError(null);
      setPwChangeSuccess(null);

      if (!currentPw) {
        setPwChangeError('Current password is required');
        return;
      }
      if (newPw.length < 8) {
        setPwChangeError('New password must be at least 8 characters');
        return;
      }
      if (newPw !== confirmNewPw) {
        setPwChangeError('New passwords do not match');
        return;
      }

      setIsChangingPw(true);
      try {
        await auth.changePassword(currentPw, newPw);
        setCurrentPw('');
        setNewPw('');
        setConfirmNewPw('');
        setPwChangeSuccess('Password changed successfully');
        setTimeout(() => setPwChangeSuccess(null), 3000);
      } catch (err: any) {
        setPwChangeError(err?.message || String(err));
      } finally {
        setIsChangingPw(false);
      }
    };

    const handleResetCredentials = async () => {
      setIsResetting(true);
      try {
        await auth.reset();
        setShowResetConfirm(false);
        toast.success(t('settings:securitySection.resetSuccess'));
      } catch (err: any) {
        toast.error(t('settings:securitySection.resetFailed', { error: err?.message || String(err) }));
      } finally {
        setIsResetting(false);
      }
    };

    return (
      <div className="relative p-3.5 sm:p-6 pb-4 sm:pb-6 space-y-4 sm:space-y-5 flex-1 h-full overflow-y-auto custom-scrollbar min-w-0">

      {/* ── 1. Appearance & Color Theme ─────────────────────── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-4"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 text-slate-200">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Sun className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                {t('settings:themeSection.title')}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('settings:themeSection.desc')}
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
            {currentTheme === 'system' ? t('settings:themeSection.syncingOs') : t('settings:themeSection.modeLabel', { mode: currentTheme })}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {/* System Option */}
          <button
            type="button"
            onClick={() => {
              setCurrentTheme('system');
              onThemeModeChange('system');
            }}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentTheme === 'system'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
                <Monitor className="w-4 h-4" />
              </div>
              {currentTheme === 'system' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:themeSection.systemTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:themeSection.systemDesc')}
              </p>
            </div>
          </button>

          {/* Dark Option */}
          <button
            type="button"
            onClick={() => {
              setCurrentTheme('dark');
              onThemeModeChange('dark');
            }}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentTheme === 'dark'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
                <Moon className="w-4 h-4" />
              </div>
              {currentTheme === 'dark' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:themeSection.darkTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:themeSection.darkDesc')}
              </p>
            </div>
          </button>

          {/* Light Option */}
          <button
            type="button"
            onClick={() => {
              setCurrentTheme('light');
              onThemeModeChange('light');
            }}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentTheme === 'light'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
                <Sun className="w-4 h-4" />
              </div>
              {currentTheme === 'light' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:themeSection.lightTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:themeSection.lightDesc')}
              </p>
            </div>
          </button>
        </div>

        {/* Outage Highlights on Graphs Toggle */}
        <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {t('settings:themeSection.outageHighlightsTitle')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:themeSection.outageHighlightsDesc')}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={outageHighlightsVal}
              onChange={(e) => setOutageHighlightsVal(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
          </label>
        </div>
      </div>

      {/* ── 2. Language & Localization ───────────────────────── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-4"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 text-slate-200">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Languages className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                {t('settings:languageSection.title')}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('settings:languageSection.desc')}
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
            {currentLangMode === 'system' ? 'System' : currentLangMode.toUpperCase()}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {/* System Default Option */}
          <button
            type="button"
            onClick={() => handleLanguageChange('system')}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentLangMode === 'system'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300">
                <Monitor className="w-4 h-4" />
              </div>
              {currentLangMode === 'system' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:themeSection.systemTitle', 'System Default')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:languageSection.systemDesc')}
              </p>
            </div>
          </button>

          {/* English Option */}
          <button
            type="button"
            onClick={() => handleLanguageChange('en')}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentLangMode === 'en'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300 font-bold text-xs">
                EN
              </div>
              {currentLangMode === 'en' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">English</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:languageSection.enDesc')}
              </p>
            </div>
          </button>

          {/* Français Option */}
          <button
            type="button"
            onClick={() => handleLanguageChange('fr')}
            className={`p-4 rounded-xl border text-left transition flex flex-col justify-between space-y-3 cursor-pointer ${
              currentLangMode === 'fr'
                ? 'border-emerald-500 bg-emerald-950/20 shadow-sm'
                : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="p-2 rounded-lg bg-white/[0.06] text-slate-300 font-bold text-xs">
                FR
              </div>
              {currentLangMode === 'fr' && (
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">Français</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:languageSection.frDesc')}
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* ── 3. UPS Profiles Management ──────────────────────── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-4"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 text-slate-200">
            <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                UPS Device Profiles Management
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage all registered UPS units, switch active profile view, set primary master device, or purge telemetry data.
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
            {profiles.length} Profiles
          </span>
        </div>

        <div className="space-y-3 pt-1">
          {profiles.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              No UPS profiles saved yet. Connect and configure a UPS device to populate this list.
            </p>
          ) : (
            profiles.map((p) => {
              const isCurrentActive = metadata?.unique_id === p.unique_id;
              return (
                <div
                  key={p.unique_id}
                  className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 transition ${
                    isCurrentActive
                      ? 'bg-cyan-950/20 border-cyan-500/40'
                      : 'bg-white/[0.02] border-white/[0.06]'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                      <span className="font-semibold text-sm text-slate-100 truncate">
                        {p.name}
                      </span>
                      {p.is_primary && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                          <Star className="w-2.5 h-2.5 fill-amber-400" />
                          Primary
                        </span>
                      )}
                      {isCurrentActive && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                          Active View
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-3 text-[11px] text-slate-400 font-mono flex-wrap">
                      <span>ID: {p.unique_id}</span>
                      {p.last_port && <span>Port: {p.last_port}</span>}
                      <span>{p.rated_va} VA ({p.rated_watts}W)</span>
                      <span>Poll: {p.poll_interval_secs ?? 10}s</span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0 flex-wrap gap-y-1">
                    {!isCurrentActive && onSelectUps && (
                      <button
                        type="button"
                        onClick={() => onSelectUps(p.unique_id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition cursor-pointer"
                      >
                        Select View
                      </button>
                    )}

                    {!p.is_primary && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.setPrimaryUps(p.unique_id);
                            toast.success(t('settings:profiles.setPrimarySuccess', { name: p.name }));
                            onProfilesChanged?.();
                          } catch (e: any) {
                            toast.error(t('settings:profiles.setPrimaryFailed', { error: e?.message || String(e) }));
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition cursor-pointer"
                      >
                        Set Primary
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`Clear all telemetry history for "${p.name}"? This cannot be undone.`)) {
                          try {
                            const count = await api.clearTelemetry(p.unique_id);
                            toast.success(t('settings:profiles.clearTelemetrySuccess', { count, name: p.name }));
                          } catch (e: any) {
                            toast.error(t('settings:profiles.clearTelemetryFailed', { error: e?.message || String(e) }));
                          }
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/[0.08] transition cursor-pointer"
                    >
                      Clear History
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`Permanently delete UPS profile "${p.name}" (${p.unique_id})? All recorded telemetry and events for this device will be deleted!`)) {
                          try {
                            await api.deleteUpsProfile(p.unique_id);
                            toast.success(t('settings:profiles.deleteSuccess', { name: p.name }));
                            onProfilesChanged?.();
                          } catch (e: any) {
                            toast.error(t('settings:profiles.deleteFailed', { error: e?.message || String(e) }));
                          }
                        }
                      }}
                      className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 border border-rose-800/40 transition cursor-pointer"
                      title={t('settings:profiles.deleteTitle')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── 4. Active UPS Profile & Specifications ───────────── */}
      {metadata && (
        <div
          className="rounded-2xl p-5 shadow-sm border transition space-y-4"
          style={{
            backgroundColor: 'var(--card-bg)',
            borderColor: 'var(--card-border)',
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5 text-slate-200">
              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-100">
                  {t('settings:profileSection.title')}
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  {t('settings:profileSection.desc')}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.08]">
              ID: {metadata.unique_id}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.upsName')}
              </label>
              <input
                type="text"
                value={upsName}
                onChange={(e) => setUpsName(e.target.value)}
                className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.ratedVa')}
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="50"
                  max="100000"
                  step="50"
                  value={ratedVa}
                  onChange={(e) => setRatedVa(Number(e.target.value))}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
                />
                <span className="text-xs font-mono text-slate-400">VA</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.powerFactor')}
              </label>
              <div className="flex items-center space-x-2">
                <select
                  value={powerFactor}
                  onChange={(e) => setPowerFactor(Number(e.target.value))}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
                >
                  <option value={0.6}>0.6 ({t('settings:profileSection.topologyLineInteractive')})</option>
                  <option value={0.8}>0.8 (Business / Server Prosumer)</option>
                  <option value={0.9}>0.9 ({t('settings:profileSection.topologyOnline')})</option>
                  <option value={1.0}>1.0 (Enterprise Unity)</option>
                </select>
                <span className="text-xs font-mono text-emerald-400 whitespace-nowrap">
                  = {derivedWatts}W
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.batteryChemistry')}
              </label>
              <select
                value={batteryChemistry}
                onChange={(e) => setBatteryChemistry(e.target.value as BatteryChemistry)}
                className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
              >
                <option value="VRLA_SLA">{t('settings:profileSection.chemistryVrla')}</option>
                <option value="GEL">{t('settings:profileSection.chemistryGEL')}</option>
                <option value="LIFEPO4">{t('settings:profileSection.chemistryLiFePO4')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.batteryVoltage')}
              </label>
              <select
                value={batteryVoltage}
                onChange={(e) => setBatteryVoltage(Number(e.target.value))}
                className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
              >
                <option value={12}>12V (1 Battery)</option>
                <option value={24}>24V (2 Batteries - Standard)</option>
                <option value={36}>36V (3 Batteries)</option>
                <option value={48}>48V (4 Batteries)</option>
                <option value={72}>72V (6 Batteries)</option>
                <option value={96}>96V (8 Batteries)</option>
                <option value={192}>192V (16 Batteries - PRO906/910 Bank)</option>
                <option value={240}>240V (20 Batteries)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                {t('settings:profileSection.batteryCapacity')}
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="1.0"
                  max="500.0"
                  step="0.5"
                  value={batteryCapacityAh}
                  onChange={(e) => setBatteryCapacityAh(Number(e.target.value))}
                  className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500/60 transition"
                />
                <span className="text-xs font-mono text-slate-400">Ah</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. Telemetry Polling Interval ───────────────────── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-3"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:pollingSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:pollingSection.desc')}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2.5 pt-2">
          {[2, 5, 10, 30, 60].map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => {
                setIntervalVal(sec);
                onPollIntervalChange(sec);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                intervalVal === sec
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                  : 'bg-white/[0.03] border border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
              }`}
            >
              {t('settings:pollingSection.pollSeconds', { count: sec })} {sec === 10 ? '(Default)' : ''}
            </button>
          ))}
        </div>

        {/* Adaptive Urgent Event Fast-Polling Toggle */}
        <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between">
          <div className="pr-4">
            <h5 className="text-xs font-semibold text-slate-200">
              Adaptive Urgent Event Fast-Polling (2s Turbo)
            </h5>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
              Automatically steps up hardware polling to 2 seconds during active battery self-tests, shutdown sequences, and utility outages. Idles at your configured cadence during normal line operation. Supported on both ESP32 Bridge and Direct Serial connections.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={urgentFastPollVal}
            onClick={() => {
              const next = !urgentFastPollVal;
              setUrgentFastPollVal(next);
              api.setUrgentFastPoll(next).catch(console.error);
            }}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              urgentFastPollVal ? 'bg-emerald-600' : 'bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                urgentFastPollVal ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* ── 4b. Historical Graph Resolution & Downsampling ─── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-3"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center space-x-2.5 text-slate-200">
          <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              {t('settings:downsamplingSection.title')}
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('settings:downsamplingSection.desc')}
            </p>
          </div>
        </div>

        <div className="pt-2 max-w-md">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            {t('settings:downsamplingSection.selectLabel')}
          </label>
          <select
            value={downsamplingVal}
            onChange={(e) => setDownsamplingVal(Number(e.target.value))}
            className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-purple-500/60 transition cursor-pointer"
          >
            <option value={1500} className="bg-slate-900 text-slate-200">
              {t('settings:downsamplingSection.points1500')}
            </option>
            <option value={3000} className="bg-slate-900 text-slate-200">
              {t('settings:downsamplingSection.points3000')}
            </option>
            <option value={5000} className="bg-slate-900 text-slate-200">
              {t('settings:downsamplingSection.points5000')}
            </option>
            <option value={10000} className="bg-slate-900 text-slate-200">
              {t('settings:downsamplingSection.points10000')}
            </option>
            <option value={0} className="bg-slate-900 text-slate-200">
              {t('settings:downsamplingSection.pointsRaw')}
            </option>
          </select>
        </div>
      </div>

      {/* ── 5. OS Native Battery Bridge & Tray Monitor ──────── */}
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
              <Battery className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                {t('settings:bridgeSection.title')}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('settings:bridgeSection.desc')}
              </p>
            </div>
          </div>
          <span className="text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            Active by Default
          </span>
        </div>

        <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
          <div>
            <p className="text-xs font-semibold text-slate-200">{t('settings:bridgeSection.bridgeToggle')}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings:bridgeSection.optInNotice')}
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={bridgeVal}
              onChange={(e) => setBridgeVal(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
          </label>
        </div>
      </div>

      {/* ── 6. System Startup & Window Behavior ─────────────── */}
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
              <Monitor className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                {t('settings:systemSection.title')}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('settings:systemSection.desc')}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          {/* Dev Mode Autostart Warning Banner */}
          {isDev && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start space-x-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-300">Development Mode Active</p>
                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  {t('settings:systemSection.autostartDevNotice')}
                </p>
                {autostartVal && (
                  <button
                    type="button"
                    onClick={async () => {
                      await disableAutostart();
                      setAutostartVal(false);
                    }}
                    className="mt-1 px-2.5 py-1 text-[11px] font-medium bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 rounded-lg text-amber-200 transition cursor-pointer"
                  >
                    Clean Up Stale Autostart Entry
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Autostart Toggle */}
          <div className={`flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] ${isDev ? 'bg-white/[0.01] opacity-75' : 'bg-white/[0.02]'}`}>
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:systemSection.autostartTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isDev
                  ? 'Disabled in Dev Mode. Available in production release build.'
                  : t('settings:systemSection.autostartDesc')}
              </p>
            </div>
            <label className={`relative inline-flex items-center ${isDev ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                checked={autostartVal}
                disabled={isDev}
                onChange={(e) => setAutostartVal(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
            </label>
          </div>

          {/* Start Minimized Sub-option */}
          {autostartVal && (
            <div className="flex items-center justify-between p-3.5 ml-4 rounded-xl border border-white/[0.07] bg-white/[0.02]">
              <div>
                <p className="text-xs font-semibold text-slate-200">{t('settings:systemSection.startMinimizedTitle')}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {t('settings:systemSection.startMinimizedDesc')}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={startMinimizedVal}
                  onChange={(e) => setStartMinimizedVal(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
              </label>
            </div>
          )}

          {/* Close to Minimize Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:systemSection.minimizeTrayTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:systemSection.minimizeTrayDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={closeToMinimizeVal}
                onChange={(e) => setCloseToMinimizeVal(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
            </label>
          </div>
        </div>
      </div>

      {/* ── 7. Notifications & Hardware Alarms ──────────────── */}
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
              <p className="text-xs font-semibold text-slate-200">{t('settings:notificationsSection.osNotifTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:notificationsSection.osNotifDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={osNotifVal}
                onChange={(e) => setOsNotifVal(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
            </label>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <div>
              <p className="text-xs font-semibold text-slate-200">{t('settings:notificationsSection.inAppNotifTitle')}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:notificationsSection.inAppNotifDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={inAppToastVal}
                onChange={(e) => setInAppToastVal(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-white/[0.1] border border-white/[0.08] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#22c55e]"></div>
            </label>
          </div>
        </div>
      </div>

      {/* ── 8. Security & Access Control ───────────────────────── */}
      <div
        className="rounded-2xl p-5 shadow-sm border transition space-y-4"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 text-slate-200">
            <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-100">
                {t('settings:securitySection.title')}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('settings:securitySection.desc')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {auth.status?.os_auth_available && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-300 border-emerald-500/20">
                {auth.status.provider_name}
              </span>
            )}
            <span
              className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full border ${
                auth.status?.authenticated
                  ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'
                  : !auth.status?.configured
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                  : 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
              }`}
            >
              {auth.status?.authenticated
                ? 'Authenticated'
                : !auth.status?.configured
                ? 'Unconfigured'
                : 'Protected'}
            </span>
          </div>
        </div>

        {/* Current Status Row */}
        <div className="p-3.5 rounded-xl border border-white/[0.07] bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-slate-200">
              {auth.status?.authenticated ? (
                (() => {
                  const username = auth.status.username ?? 'admin';
                  const marker = '\u0000';
                  const parts = t('settings:securitySection.authenticatedAs', {
                    username: marker,
                  }).split(marker);
                  return (
                    <>
                      {parts[0]}
                      <span className="text-indigo-300 font-mono">{username}</span>
                      {parts[1] ?? ''}
                    </>
                  );
                })()
              ) : !auth.status?.configured
                ? t('settings:securitySection.notConfigured')
                : t('settings:securitySection.notAuthenticated')}
            </p>
            <p className="text-[11px] text-slate-400">
              {auth.status?.authenticated
                ? t('settings:securitySection.sessionActiveDesc')
                : !auth.status?.configured
                ? t('settings:securitySection.notConfiguredDesc')
                : t('settings:securitySection.notAuthenticatedDesc')}
            </p>
          </div>
          <div className="shrink-0">
            {auth.status?.authenticated ? (
              <button
                type="button"
                onClick={() => auth.logout()}
                className="px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 text-xs font-semibold transition cursor-pointer"
              >
                {t('common:buttons.logOut')}
              </button>
            ) : !auth.status?.configured && !auth.status?.os_auth_available ? (
              <PrimaryButton
                onClick={() => auth.openLoginModal()}
                icon={<KeyRound className="w-3.5 h-3.5" />}
              >
                <span>{t('settings:securitySection.setupCredentials')}</span>
              </PrimaryButton>
            ) : (
              <PrimaryButton
                onClick={() => auth.requireAuth(() => {}, 'Unlock Security Settings')}
                icon={<Lock className="w-3.5 h-3.5" />}
              >
                <span>
                  {auth.status?.os_auth_available
                    ? `Unlock with ${auth.status.provider_name}`
                    : t('settings:securitySection.unlockSession')}
                </span>
              </PrimaryButton>
            )}
          </div>
        </div>

        {/* Change Password Sub-Card (Only relevant when not using OS Native Auth or if fallback password is in use) */}
        {auth.status?.configured && !auth.status?.os_auth_available && (
          <div className="p-4 rounded-xl border border-white/[0.07] bg-white/[0.02] space-y-3">
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                <span>{t('settings:securitySection.changePassword')}</span>
              </h5>
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="text-[11px] text-slate-400 hover:text-slate-200 transition flex items-center gap-1 cursor-pointer"
              >
                {showPw ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>{showPw ? 'Hide' : 'Show'}</span>
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                    {t('settings:securitySection.currentPassword')}
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    placeholder="••••••••"
                    disabled={isChangingPw}
                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                    {t('settings:securitySection.newPassword')}
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="Min 8 characters"
                    disabled={isChangingPw}
                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">
                    {t('settings:securitySection.confirmNewPassword')}
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={confirmNewPw}
                    onChange={(e) => setConfirmNewPw(e.target.value)}
                    placeholder="Re-enter password"
                    disabled={isChangingPw}
                    className="w-full bg-white/[0.03] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500/60 transition"
                  />
                </div>
              </div>

              {pwChangeError && (
                <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs">
                  {pwChangeError}
                </div>
              )}
              {pwChangeSuccess && (
                <div className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs">
                  {pwChangeSuccess}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={isChangingPw || !currentPw || !newPw || !confirmNewPw}
                  className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-950/40 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isChangingPw ? 'Updating...' : t('settings:securitySection.updatePasswordBtn')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Reset Danger Zone (Only relevant for fallback password store) */}
        {auth.status?.configured && !auth.status?.os_auth_available && (
          <div className="p-3.5 rounded-xl border border-rose-500/20 bg-rose-500/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-rose-300">
                {t('settings:securitySection.resetTitle')}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {t('settings:securitySection.resetDesc')}
              </p>
            </div>

            {showResetConfirm ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  disabled={isResetting}
                  className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-white/[0.04] border border-white/[0.08] rounded-xl transition cursor-pointer"
                >
                  {t('common:buttons.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleResetCredentials}
                  disabled={isResetting}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition shadow-lg shadow-rose-950/40 cursor-pointer"
                >
                  {isResetting ? 'Resetting...' : t('settings:securitySection.confirmResetBtn')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                className="px-3 py-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-xl transition cursor-pointer self-start sm:self-auto"
              >
                {t('settings:securitySection.resetBtn')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Save / Unsaved Action Bar (Docked when idle, Sticky when dirty) ── */}
      <div
        className={`transition-all duration-300 ease-out ${
          hasUnsavedChanges
            ? 'sticky bottom-3 z-30'
            : 'relative z-10'
        }`}
      >
        <div
          className={`rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all duration-300 ${
            hasUnsavedChanges
              ? 'shadow-2xl backdrop-blur-xl'
              : 'shadow-sm'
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
              onClick={handleDiscard}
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
                onClick={() => handleSave()}
                isLoading={isSaving}
                icon={<Save className="w-3.5 h-3.5" />}
                size="md"
              >
                <span>
                  {isSaving
                    ? t('settings:unsavedBar.saving')
                    : t('settings:unsavedBar.save')}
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

      {/* ── Application Updates ─────────────────────────────── */}
      <AppUpdatesCard updater={updater} />

      {/* ── Storage Usage & Maintenance ─────────────────────── */}
      <StorageUsageCard />

      {/* ── Legal & Clean-Room Notice ───────────────────────── */}
      <div
        className="rounded-2xl p-5 text-xs text-slate-400 space-y-3 border"
        style={{
          backgroundColor: 'var(--card-bg)',
          borderColor: 'var(--card-border)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2 text-slate-300 font-semibold">
            <Shield className="w-4 h-4 text-emerald-400" />
            <span>Legal Framework & Clean-Room Interoperability</span>
          </div>
          {onOpenAbout && (
            <button
              type="button"
              onClick={onOpenAbout}
              className="px-3 py-1 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition cursor-pointer flex items-center gap-1.5"
            >
              <span>About UPSED</span>
            </button>
          )}
        </div>
        <p className="leading-relaxed text-[11px] text-slate-400">
          UPSED is an independent, clean-room reimplementation designed exclusively for hardware
          interoperability under the <strong>Digital Millennium Copyright Act (DMCA) §1201(f)</strong> and{' '}
          <strong>EU Directive 2009/24/EC Article 6</strong>. It contains no proprietary code, Java bytecode,
          or assets from Voltronic Power's ViewPower software.
        </p>
      </div>
    </div>
  );
});

Settings.displayName = 'Settings';

export default Settings;
