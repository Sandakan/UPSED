import { useState, useEffect, useMemo, forwardRef, useImperativeHandle, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Shield } from 'lucide-react';
import toast from 'react-hot-toast';
import { isEnabled as isAutostartEnabled, enable as enableAutostart, disable as disableAutostart } from '@tauri-apps/plugin-autostart';
import { api } from '../lib/tauri';
import { UpsMetadata, ThemeMode } from '../lib/types';
import { StorageUsageCard } from '../components/StorageUsageCard';
import { AppUpdatesCard } from '../components/AppUpdatesCard';
import { AppUpdaterState } from '../lib/updater';
import { calculateActiveWatts, BatteryChemistry } from '../lib/battery';
import { getAppLanguageMode, setAppLanguage, AppLanguageMode } from '../lib/i18n';
import { AppearanceCard } from '../components/settings/AppearanceCard';
import { LanguageCard } from '../components/settings/LanguageCard';
import { UpsProfilesCard } from '../components/settings/UpsProfilesCard';
import { ActiveUpsProfileCard } from '../components/settings/ActiveUpsProfileCard';
import { PollingIntervalCard } from '../components/settings/PollingIntervalCard';
import { GraphDownsamplingCard } from '../components/settings/GraphDownsamplingCard';
import { BatteryBridgeCard } from '../components/settings/BatteryBridgeCard';
import { SystemStartupCard } from '../components/settings/SystemStartupCard';
import { NotificationsCard } from '../components/settings/NotificationsCard';
import { SecurityAccessCard } from '../components/settings/SecurityAccessCard';
import { DiagnosticsCard } from '../components/settings/DiagnosticsCard';
import { UnsavedActionBar } from '../components/settings/UnsavedActionBar';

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
  onOpenDiagnostics?: () => void;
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
      onOpenDiagnostics,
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

        setPersisted({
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
        });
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
        return (
          upsName.trim() !== persisted.upsName.trim() ||
          Number(ratedVa) !== Number(persisted.ratedVa) ||
          Number(powerFactor) !== Number(persisted.powerFactor) ||
          Number(batteryVoltage) !== Number(persisted.batteryVoltage) ||
          Number(batteryCapacityAh) !== Number(persisted.batteryCapacityAh) ||
          batteryChemistry !== persisted.batteryChemistry ||
          topology !== persisted.topology
        );
      }

      return false;
    }, [
      isInitialLoading,
      persisted,
      currentTheme,
      currentLangMode,
      intervalVal,
      urgentFastPollVal,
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
      setUrgentFastPollVal(persisted.urgentFastPoll);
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
      } catch (e: unknown) {
        console.error('Failed to save settings:', e);
        const msg = e instanceof Error ? e.message : String(e);
        toast.custom(
          JSON.stringify({
            title: t('settings:toasts.saveErrorTitle'),
            description: t('settings:toasts.saveError', { error: msg }),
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
      urgentFastPollVal,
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

    return (
      <div className="relative p-3.5 sm:p-6 pb-4 sm:pb-6 space-y-4 sm:space-y-5 flex-1 min-w-0">
        <AppearanceCard
          currentTheme={currentTheme}
          onSelectTheme={(mode) => {
            setCurrentTheme(mode);
            onThemeModeChange(mode);
          }}
          outageHighlightsVal={outageHighlightsVal}
          onToggleOutageHighlights={setOutageHighlightsVal}
        />

        <LanguageCard
          currentLangMode={currentLangMode}
          onSelectLanguage={handleLanguageChange}
        />

        <UpsProfilesCard
          profiles={profiles}
          activeUpsId={metadata?.unique_id}
          onSelectUps={onSelectUps}
          onProfilesChanged={onProfilesChanged}
        />

        {metadata && (
          <ActiveUpsProfileCard
            uniqueId={metadata.unique_id}
            upsName={upsName}
            onUpsNameChange={setUpsName}
            ratedVa={ratedVa}
            onRatedVaChange={setRatedVa}
            powerFactor={powerFactor}
            onPowerFactorChange={setPowerFactor}
            batteryChemistry={batteryChemistry}
            onBatteryChemistryChange={setBatteryChemistry}
            batteryVoltage={batteryVoltage}
            onBatteryVoltageChange={setBatteryVoltage}
            batteryCapacityAh={batteryCapacityAh}
            onBatteryCapacityAhChange={setBatteryCapacityAh}
          />
        )}

        <PollingIntervalCard
          intervalVal={intervalVal}
          onIntervalChange={(sec) => {
            setIntervalVal(sec);
            onPollIntervalChange(sec);
          }}
          urgentFastPollVal={urgentFastPollVal}
          onToggleUrgentFastPoll={setUrgentFastPollVal}
        />

        <GraphDownsamplingCard
          downsamplingVal={downsamplingVal}
          onDownsamplingChange={setDownsamplingVal}
        />

        <BatteryBridgeCard
          bridgeVal={bridgeVal}
          onToggleBridge={setBridgeVal}
        />

        <SystemStartupCard
          isDev={isDev}
          autostartVal={autostartVal}
          onToggleAutostart={setAutostartVal}
          startMinimizedVal={startMinimizedVal}
          onToggleStartMinimized={setStartMinimizedVal}
          closeToMinimizeVal={closeToMinimizeVal}
          onToggleCloseToMinimize={setCloseToMinimizeVal}
          onDisableDevAutostart={async () => {
            await disableAutostart();
            setAutostartVal(false);
          }}
        />

        <NotificationsCard
          osNotifVal={osNotifVal}
          onToggleOsNotif={setOsNotifVal}
          inAppToastVal={inAppToastVal}
          onToggleInAppToast={setInAppToastVal}
        />

        <SecurityAccessCard />

        <UnsavedActionBar
          hasUnsavedChanges={hasUnsavedChanges}
          isSaving={isSaving}
          savedNotice={savedNotice}
          onDiscard={handleDiscard}
          onSave={() => void handleSave()}
        />

        <AppUpdatesCard updater={updater} />

        <StorageUsageCard />

        {onOpenDiagnostics && <DiagnosticsCard onOpenDiagnostics={onOpenDiagnostics} />}

        {/* Legal & Clean-Room Notice */}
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
              <span>{t('settings:legalSection.title')}</span>
            </div>
            {onOpenAbout && (
              <button
                type="button"
                onClick={onOpenAbout}
                className="px-3 py-1 text-xs font-medium rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <span>{t('settings:legalSection.aboutBtn')}</span>
              </button>
            )}
          </div>
          <p className="leading-relaxed text-[11px] text-slate-400">
            {t('settings:legalSection.descPrefix')}{' '}
            <strong>{t('settings:legalSection.dmca')}</strong> {t('settings:legalSection.and')}{' '}
            <strong>{t('settings:legalSection.euDirective')}</strong>
            {t('settings:legalSection.descSuffix')}
          </p>
        </div>
      </div>
    );
  }
);

Settings.displayName = 'Settings';

export default Settings;
