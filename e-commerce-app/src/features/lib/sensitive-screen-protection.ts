import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

export interface ScreenCaptureOperations {
  preventScreenCaptureAsync: (key?: string) => Promise<void>;
  allowScreenCaptureAsync: (key?: string) => Promise<void>;
  enableAppSwitcherProtectionAsync: () => Promise<void>;
  disableAppSwitcherProtectionAsync: () => Promise<void>;
}

interface CaptureLease {
  count: number;
  enabled: boolean;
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
  let operationQueue: Promise<void> = Promise.resolve();

  const enqueue = (
    message: string,
    operation: () => Promise<void>,
  ): void => {
    operationQueue = operationQueue.then(operation).catch((error: unknown) => {
      reportError(message, error);
    });
  };

  const acquireScreenProtection = (key: string): (() => void) => {
    if (platform === 'web') return () => {};

    let lease = captureLeases.get(key);
    if (!lease) {
      lease = { count: 0, enabled: false };
      captureLeases.set(key, lease);
    }
    lease.count += 1;
    enqueue(`Could not protect sensitive screen "${key}".`, async () => {
      if (lease.count > 0 && !lease.enabled) {
        await screenCapture.preventScreenCaptureAsync(key);
        lease.enabled = true;
      }
    });

    let released = false;
    return () => {
      if (released) return;
      released = true;
      lease.count -= 1;
      enqueue(`Could not restore screen capture for "${key}".`, async () => {
        if (lease.count === 0 && lease.enabled) {
          await screenCapture.allowScreenCaptureAsync(key);
          lease.enabled = false;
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
    enqueue('Could not protect the app-switcher preview.', async () => {
      if (appSwitcherLeases > 0 && !appSwitcherEnabled) {
        await screenCapture.enableAppSwitcherProtectionAsync();
        appSwitcherEnabled = true;
      }
    });

    let released = false;
    return () => {
      if (released) return;
      released = true;
      appSwitcherLeases -= 1;
      enqueue('Could not restore the app-switcher preview.', async () => {
        if (appSwitcherLeases === 0 && appSwitcherEnabled) {
          await screenCapture.disableAppSwitcherProtectionAsync();
          appSwitcherEnabled = false;
        }
      });
    };
  };

  return { acquireScreenProtection, acquireAppSwitcherProtection };
}

const protectionManager = createScreenProtectionManager(
  Platform.OS,
  ScreenCapture,
);

export function useSensitiveScreenProtection(key: string): void {
  useFocusEffect(
    useCallback(
      () => protectionManager.acquireScreenProtection(key),
      [key],
    ),
  );
}

export function installAppSwitcherProtection(): () => void {
  return protectionManager.acquireAppSwitcherProtection();
}
