import { useCallback, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

export type ScreenProtectionStatus = 'pending' | 'protected' | 'failed';

export interface ScreenCaptureOperations {
  preventScreenCaptureAsync: (key?: string) => Promise<void>;
  allowScreenCaptureAsync: (key?: string) => Promise<void>;
  enableAppSwitcherProtectionAsync: () => Promise<void>;
  disableAppSwitcherProtectionAsync: () => Promise<void>;
}

interface CaptureLease {
  count: number;
  enabled: boolean;
  listeners: Set<(status: ScreenProtectionStatus) => void>;
}

export function createScreenProtectionManager(
  platform: string,
  screenCapture: ScreenCaptureOperations,
  reportError: (message: string, error: unknown) => void = (message, error) =>
    console.error(message, error),
) {
  const captureLeases = new Map<string, CaptureLease>();
  let appSwitcherLeases = 0;
  let appSwitcherEnabled = false;
  let appSwitcherStatus: ScreenProtectionStatus =
    platform === 'ios' ? 'pending' : 'protected';
  const appSwitcherListeners = new Set<() => void>();
  let operationQueue: Promise<void> = Promise.resolve();

  const notifyAppSwitcherStatus = (status: ScreenProtectionStatus): void => {
    appSwitcherStatus = status;
    appSwitcherListeners.forEach((listener) => listener());
  };

  const subscribeAppSwitcherProtection = (listener: () => void): (() => void) => {
    appSwitcherListeners.add(listener);
    return () => appSwitcherListeners.delete(listener);
  };

  const getAppSwitcherProtectionStatus = (): ScreenProtectionStatus =>
    appSwitcherStatus;

  const enqueue = (
    message: string,
    operation: () => Promise<void>,
  ): void => {
    operationQueue = operationQueue.then(operation).catch((error: unknown) => {
      reportError(message, error);
    });
  };

  const acquireScreenProtection = (
    key: string,
    onStatus: (status: ScreenProtectionStatus) => void = () => {},
  ): (() => void) => {
    if (platform === 'web') {
      onStatus('protected');
      return () => {};
    }

    let lease = captureLeases.get(key);
    if (!lease) {
      lease = { count: 0, enabled: false, listeners: new Set() };
      captureLeases.set(key, lease);
    }
    lease.count += 1;
    enqueue(`Could not protect sensitive screen "${key}".`, async () => {
      if (lease.count > 0 && !lease.enabled) {
        try {
          await screenCapture.preventScreenCaptureAsync(key);
          lease.enabled = true;
          lease.listeners.forEach((listener) => listener('protected'));
        } catch (error) {
          lease.listeners.forEach((listener) => listener('failed'));
          throw error;
        }
      } else if (lease.count > 0) {
        lease.listeners.forEach((listener) => listener('protected'));
      }
    });

    let released = false;
    lease.listeners.add(onStatus);
    onStatus(lease.enabled ? 'protected' : 'pending');
    return () => {
      if (released) return;
      released = true;
      lease.listeners.delete(onStatus);
      lease.count -= 1;
      enqueue(`Could not restore screen capture for "${key}".`, async () => {
        if (lease.count === 0 && lease.enabled) {
          lease.enabled = false;
          await screenCapture.allowScreenCaptureAsync(key);
        }
        if (lease.count === 0 && !lease.enabled) {
          captureLeases.delete(key);
        }
      });
    };
  };

  const acquireAppSwitcherProtection = (): (() => void) => {
    if (platform !== 'ios') return () => {};

    appSwitcherLeases += 1;
    notifyAppSwitcherStatus(
      appSwitcherEnabled ? 'protected' : 'pending',
    );
    enqueue('Could not protect the app-switcher preview.', async () => {
      if (appSwitcherLeases > 0 && !appSwitcherEnabled) {
        try {
          await screenCapture.enableAppSwitcherProtectionAsync();
          appSwitcherEnabled = true;
          notifyAppSwitcherStatus('protected');
        } catch (error) {
          notifyAppSwitcherStatus('failed');
          throw error;
        }
      } else if (appSwitcherLeases > 0) {
        notifyAppSwitcherStatus('protected');
      }
    });

    let released = false;
    return () => {
      if (released) return;
      released = true;
      appSwitcherLeases -= 1;
      enqueue('Could not restore the app-switcher preview.', async () => {
        if (appSwitcherLeases === 0 && appSwitcherEnabled) {
          appSwitcherEnabled = false;
          notifyAppSwitcherStatus('pending');
          try {
            await screenCapture.disableAppSwitcherProtectionAsync();
          } catch (error) {
            notifyAppSwitcherStatus('failed');
            throw error;
          }
        }
      });
    };
  };

  return {
    acquireScreenProtection,
    acquireAppSwitcherProtection,
    getAppSwitcherProtectionStatus,
    subscribeAppSwitcherProtection,
  };
}

const protectionManager = createScreenProtectionManager(
  Platform.OS,
  ScreenCapture,
);

export function useSensitiveScreenProtection(
  key: string,
): ScreenProtectionStatus {
  const [captureStatus, setCaptureStatus] = useState<ScreenProtectionStatus>(
    Platform.OS === 'web' ? 'protected' : 'pending',
  );
  const appSwitcherStatus = useSyncExternalStore(
    protectionManager.subscribeAppSwitcherProtection,
    protectionManager.getAppSwitcherProtectionStatus,
    protectionManager.getAppSwitcherProtectionStatus,
  );

  useFocusEffect(
    useCallback(
      () => {
        setCaptureStatus(Platform.OS === 'web' ? 'protected' : 'pending');
        return protectionManager.acquireScreenProtection(key, setCaptureStatus);
      },
      [key],
    ),
  );

  if (
    captureStatus === 'failed' ||
    (Platform.OS === 'ios' && appSwitcherStatus === 'failed')
  ) {
    return 'failed';
  }
  if (
    captureStatus === 'protected' &&
    (Platform.OS !== 'ios' || appSwitcherStatus === 'protected')
  ) {
    return 'protected';
  }
  return 'pending';
}

export function installAppSwitcherProtection(): () => void {
  return protectionManager.acquireAppSwitcherProtection();
}
