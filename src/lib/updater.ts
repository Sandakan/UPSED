import { useState, useEffect, useCallback, useRef } from 'react';
import { check, Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getVersion } from '@tauri-apps/api/app';
import { toast } from 'react-hot-toast';
import i18n from './i18n';
import { version as pkgVersion } from '../../package.json';
import type { EventSeverity } from './types';

const AUTO_CHECK_STORAGE_KEY = 'upsed_auto_update_check';
const LAST_CHECKED_STORAGE_KEY = 'upsed_last_update_check_at';
const STARTUP_CHECK_DELAY_MS = 3000;
const PERIODIC_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export interface UpdaterProgress {
  downloaded: number;
  total: number;
  percent: number;
}

export interface AppUpdaterState {
  currentVersion: string;
  status: UpdaterStatus;
  update: Update | null;
  progress: UpdaterProgress;
  error: string | null;
  dismissed: boolean;
  autoCheckEnabled: boolean;
  lastCheckedAt: string | null;
  setAutoCheckEnabled: (enabled: boolean) => void;
  dismiss: () => void;
  reopenBanner: () => void;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
}

function readStoredAutoCheck(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_CHECK_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function readStoredLastChecked(): string | null {
  try {
    return localStorage.getItem(LAST_CHECKED_STORAGE_KEY);
  } catch {
    return null;
  }
}

function emitUpdateToast(
  title: string,
  description: string,
  severity: EventSeverity,
  eventType: string
) {
  toast.custom(
    JSON.stringify({
      title,
      description,
      event: {
        severity,
        event_type: eventType,
        timestamp: new Date().toISOString(),
      },
    }),
    { duration: severity === 'critical' ? 7000 : 4500 }
  );
}

export function useAppUpdater(): AppUpdaterState {
  const [currentVersion, setCurrentVersion] = useState<string>(pkgVersion);
  const [status, setStatus] = useState<UpdaterStatus>('idle');
  const [update, setUpdate] = useState<Update | null>(null);
  const [progress, setProgress] = useState<UpdaterProgress>({
    downloaded: 0,
    total: 0,
    percent: 0,
  });
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [autoCheckEnabled, setAutoCheckEnabledState] = useState<boolean>(readStoredAutoCheck);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(readStoredLastChecked);
  const checkingRef = useRef(false);

  useEffect(() => {
    getVersion()
      .then((ver) => {
        if (ver) setCurrentVersion(ver);
      })
      .catch(() => {});
  }, []);

  const setAutoCheckEnabled = useCallback((enabled: boolean) => {
    setAutoCheckEnabledState(enabled);
    try {
      localStorage.setItem(AUTO_CHECK_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }, []);

  const recordCheckTimestamp = useCallback(() => {
    const iso = new Date().toISOString();
    setLastCheckedAt(iso);
    try {
      localStorage.setItem(LAST_CHECKED_STORAGE_KEY, iso);
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }, []);

  const checkForUpdates = useCallback(
    async (manual = false) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      setStatus('checking');
      setError(null);

      try {
        const available = await check();
        recordCheckTimestamp();

        if (available) {
          setUpdate(available);
          setDismissed(false);
          setStatus('available');
          if (manual) {
            emitUpdateToast(
              i18n.t('settings:updates.toasts.availableTitle', {
                version: available.version,
              }),
              i18n.t('settings:updates.toasts.availableDesc'),
              'info',
              'APP_UPDATE_AVAILABLE'
            );
          }
        } else {
          setUpdate(null);
          setStatus(manual ? 'up-to-date' : 'idle');
          if (manual) {
            emitUpdateToast(
              i18n.t('settings:updates.toasts.upToDateTitle'),
              i18n.t('settings:updates.toasts.upToDateDesc', {
                version: currentVersion,
              }),
              'success',
              'APP_UP_TO_DATE'
            );
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        recordCheckTimestamp();
        if (manual) {
          setError(msg);
          setStatus('error');
          emitUpdateToast(
            i18n.t('settings:updates.toasts.checkFailedTitle'),
            msg,
            'critical',
            'APP_UPDATE_ERR'
          );
        } else {
          setStatus('idle');
        }
      } finally {
        checkingRef.current = false;
      }
    },
    [currentVersion, recordCheckTimestamp]
  );

  const downloadUpdate = useCallback(async () => {
    if (!update) return;
    setStatus('downloading');
    setError(null);
    setProgress({ downloaded: 0, total: 0, percent: 0 });

    let downloadedBytes = 0;
    let totalBytes = 0;

    try {
      await update.download((event) => {
        if (event.event === 'Started') {
          totalBytes = event.data.contentLength ?? 0;
          setProgress({ downloaded: 0, total: totalBytes, percent: 0 });
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          const percent =
            totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          setProgress({ downloaded: downloadedBytes, total: totalBytes, percent });
        } else if (event.event === 'Finished') {
          setProgress({ downloaded: totalBytes, total: totalBytes, percent: 100 });
        }
      });

      setStatus('ready');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setStatus('error');
      emitUpdateToast(
        i18n.t('settings:updates.toasts.installFailedTitle'),
        msg,
        'critical',
        'APP_UPDATE_INSTALL_ERR'
      );
    }
  }, [update]);

  const installUpdate = useCallback(async () => {
    if (!update) return;
    setStatus('installing');
    setError(null);

    try {
      await update.install();
      await relaunch();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setStatus('error');
      emitUpdateToast(
        i18n.t('settings:updates.toasts.installFailedTitle'),
        msg,
        'critical',
        'APP_UPDATE_INSTALL_ERR'
      );
    }
  }, [update]);

  useEffect(() => {
    if (!autoCheckEnabled) return;

    const startupTimer = setTimeout(() => {
      void checkForUpdates(false);
    }, STARTUP_CHECK_DELAY_MS);

    const periodicTimer = setInterval(() => {
      void checkForUpdates(false);
    }, PERIODIC_CHECK_INTERVAL_MS);

    return () => {
      clearTimeout(startupTimer);
      clearInterval(periodicTimer);
    };
  }, [autoCheckEnabled, checkForUpdates]);

  return {
    currentVersion,
    status,
    update,
    progress,
    error,
    dismissed,
    autoCheckEnabled,
    lastCheckedAt,
    setAutoCheckEnabled,
    dismiss: () => setDismissed(true),
    reopenBanner: () => setDismissed(false),
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}
