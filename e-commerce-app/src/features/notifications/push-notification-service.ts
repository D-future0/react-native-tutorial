import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { AndroidImportance } from 'expo-notifications';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { onlineManager } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { useAuthStore } from '../auth/store';
import { fetchCurrentUser } from '../auth/api';
import { ApiError } from '../lib/api-client';
import {
  deactivatePushDevice,
  logoutPushDevice,
  registerPushDevice,
  toDeviceRegistration,
} from './api';
import {
  clearDeviceRegistration,
  enqueuePendingTokenDeactivation,
  getDeviceRegistration,
  getPendingTokenDeactivations,
  removePendingTokenDeactivation,
  saveDeviceRegistration,
} from './device-registration-storage';
import { resolveNotificationDestination } from './notification-contract';
import { retryWithBackoff } from './retry-with-backoff';

let deactivationFlushInFlight: Promise<void> | null = null;
let rotatedTokenSyncInFlight: Promise<void> | null = null;
let hasPendingRotatedTokenSync = false;
const startupSyncs = new Map<string, Promise<void>>();
const tokenRegistrations = new Map<string, Promise<void>>();
let lastHandledNotificationId: string | null = null;
let pendingNotificationResponses: {
  identifier: string;
  destination: NonNullable<
    ReturnType<typeof resolveNotificationDestination>
  >;
}[] = [];
let processingNotificationResponses = false;

function getProjectId(): string {
  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId ??
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) {
    throw new Error(
      'Push notifications need an EAS project ID. Set expo.extra.eas.projectId in app config.',
    );
  }
  return projectId;
}

function getNotificationPlatform(): 'ios' | 'android' {
  if (Platform.OS === 'ios' || Platform.OS === 'android') return Platform.OS;
  throw new Error('Push notifications are only supported on iOS and Android.');
}

async function configureAndroidChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'General',
      importance: AndroidImportance.DEFAULT,
    });
  }
}

async function getExpoPushToken(): Promise<string> {
  if (!Device.isDevice) {
    throw new Error('Push notifications require a physical device.');
  }
  getNotificationPlatform();
  await configureAndroidChannel();
  const response = await Notifications.getExpoPushTokenAsync({
    projectId: getProjectId(),
  });
  return response.data;
}

async function isNotificationPermissionGranted(
  mayRequest: boolean,
): Promise<boolean> {
  await configureAndroidChannel();
  let permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted && mayRequest && permissions.canAskAgain) {
    permissions = await Notifications.requestPermissionsAsync();
  }
  return permissions.granted;
}

async function registerExpoToken(
  userId: string,
  accessToken: string,
  expoPushToken: string,
): Promise<void> {
  const key = `${userId}:${expoPushToken}`;
  const existing = tokenRegistrations.get(key);
  if (existing) return existing;

  const registration = (async () => {
    const cached = await getDeviceRegistration();
    const tokenChanged = Boolean(
      cached &&
        (cached.expoPushToken !== expoPushToken || cached.userId !== userId),
    );
    if (tokenChanged) {
      console.info('The Expo push token changed; refreshing device registration.');
    }

    const response = await registerPushDevice(
      accessToken,
      expoPushToken,
      getNotificationPlatform(),
    );
    try {
      await saveDeviceRegistration(
        toDeviceRegistration(userId, expoPushToken, response),
      );
    } catch (error) {
      try {
        await logoutPushDevice(accessToken, expoPushToken);
      } catch (deactivationError) {
        console.error(
          'Could not deactivate a push registration whose revocation secret was not saved.',
          deactivationError,
        );
      }
      throw new Error(
        'The device was registered, but its secure revocation details could not be saved.',
        { cause: error },
      );
    }
  })().finally(() => {
    tokenRegistrations.delete(key);
  });
  tokenRegistrations.set(key, registration);
  return registration;
}

async function registerCurrentUser(
  accessToken: string,
  userId: string,
  mayRequestPermission: boolean,
): Promise<boolean> {
  if (!(await isNotificationPermissionGranted(mayRequestPermission))) {
    return false;
  }
  if (useAuthStore.getState().accessToken !== accessToken) return false;
  const expoPushToken = await getExpoPushToken();
  await registerExpoToken(userId, accessToken, expoPushToken);
  return true;
}

export function requestNotificationPermissionAfterLogin(
  accessToken: string,
  userId: string,
): Promise<boolean> {
  if (!Device.isDevice) {
    return Promise.resolve(false);
  }
  getNotificationPlatform();
  return registerCurrentUser(accessToken, userId, true);
}

export function registerDeviceOnAuthenticatedStartup(
  accessToken: string,
): Promise<void> {
  const existing = startupSyncs.get(accessToken);
  if (existing) return existing;

  const operation = (async () => {
    const user = await fetchCurrentUser(accessToken);
    await registerCurrentUser(accessToken, user.id, false);
  })().finally(() => {
    startupSyncs.delete(accessToken);
  });
  startupSyncs.set(accessToken, operation);
  return operation;
}

async function syncRotatedNativeToken(): Promise<boolean> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) return false;
  const user = await fetchCurrentUser(accessToken);
  if (useAuthStore.getState().accessToken !== accessToken) return false;
  await registerCurrentUser(accessToken, user.id, false);
  return useAuthStore.getState().accessToken === accessToken;
}

function flushPendingRotatedTokenSync(): Promise<void> {
  if (
    rotatedTokenSyncInFlight ||
    !hasPendingRotatedTokenSync ||
    !onlineManager.isOnline() ||
    !useAuthStore.getState().accessToken
  ) {
    return rotatedTokenSyncInFlight ?? Promise.resolve();
  }

  const startingAccessToken = useAuthStore.getState().accessToken;
  let retryAfterSessionChange = false;
  const operation = retryWithBackoff(
    syncRotatedNativeToken,
    [1_000, 3_000, 10_000, 30_000],
    () =>
      onlineManager.isOnline() &&
      Boolean(useAuthStore.getState().accessToken),
  )
    .then((synced) => {
      if (synced) hasPendingRotatedTokenSync = false;
      else {
        const currentAccessToken = useAuthStore.getState().accessToken;
        retryAfterSessionChange = Boolean(
          currentAccessToken &&
            currentAccessToken !== startingAccessToken,
        );
      }
    })
    .catch((error: unknown) => {
      console.warn(
        'Could not sync the rotated Expo push token yet; it will retry when connectivity or session state changes.',
        error,
      );
    })
    .finally(() => {
      rotatedTokenSyncInFlight = null;
      if (retryAfterSessionChange) {
        void flushPendingRotatedTokenSync();
      }
    });

  rotatedTokenSyncInFlight = operation;
  return operation;
}

export async function prepareDeviceDeactivationForLogout(
  accessToken: string | null,
): Promise<void> {
  const registration = await getDeviceRegistration();
  if (!registration) return;

  const deactivation = {
    registrationId: registration.registrationId,
    revocationSecret: registration.revocationSecret,
  };
  const errors: unknown[] = [];
  let queued = false;
  try {
    await enqueuePendingTokenDeactivation(deactivation);
    queued = true;
  } catch (error) {
    errors.push(error);
  }
  if (queued) {
    try {
      await clearDeviceRegistration();
    } catch (error) {
      errors.push(error);
    }
  }

  if (accessToken) {
    void logoutPushDevice(accessToken, registration.expoPushToken)
      .then(async () => {
        if (queued) await removePendingTokenDeactivation(deactivation);
        else {
          const current = await getDeviceRegistration();
          if (current?.registrationId === registration.registrationId) {
            await clearDeviceRegistration();
          }
        }
      })
      .catch((error: unknown) => {
        console.error('Could not immediately deactivate the push device.', error);
        if (queued && onlineManager.isOnline()) {
          void flushPendingTokenDeactivations().catch((retryError: unknown) => {
            console.error(
              'Could not retry the queued push-device deactivation.',
              retryError,
            );
          });
        }
      });
  }

  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      'Could not persist all push-device logout recovery details.',
    );
  }
}

export function flushPendingTokenDeactivations(): Promise<void> {
  if (deactivationFlushInFlight) return deactivationFlushInFlight;
  if (!onlineManager.isOnline()) return Promise.resolve();

  deactivationFlushInFlight = (async () => {
    const pending = await getPendingTokenDeactivations();
    for (const deactivation of pending) {
      try {
        await deactivatePushDevice(deactivation);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) {
          throw error;
        }
      }
      await removePendingTokenDeactivation(deactivation);
    }
  })().finally(() => {
    deactivationFlushInFlight = null;
  });
  return deactivationFlushInFlight;
}

function clearHandledNotificationResponse(): void {
  void Notifications.clearLastNotificationResponseAsync().catch(
    (error: unknown) =>
      console.error('Could not clear the handled notification response.', error),
  );
}

async function processPendingNotificationResponses(): Promise<void> {
  const { accessToken, isHydrated } = useAuthStore.getState();
  if (
    processingNotificationResponses ||
    !isHydrated ||
    !accessToken ||
    pendingNotificationResponses.length === 0
  ) {
    return;
  }

  processingNotificationResponses = true;
  try {
    await fetchCurrentUser(accessToken);
    if (useAuthStore.getState().accessToken !== accessToken) return;

    while (pendingNotificationResponses.length > 0) {
      const pending = pendingNotificationResponses.shift();
      if (!pending) break;

      if (pending.destination.kind === 'order') {
        router.push({
          pathname: '/orders',
          params: { focusOrderId: pending.destination.orderId },
        });
      } else {
        router.push({
          pathname: '/products/[id]',
          params: { id: pending.destination.productId },
        });
      }

      lastHandledNotificationId = pending.identifier;
    }

    if (pendingNotificationResponses.length === 0) {
      clearHandledNotificationResponse();
    }
  } catch (error) {
    console.error(
      'Could not validate the signed-in user before opening a notification.',
      error,
    );
  } finally {
    processingNotificationResponses = false;
    const currentToken = useAuthStore.getState().accessToken;
    if (
      pendingNotificationResponses.length > 0 &&
      currentToken &&
      currentToken !== accessToken
    ) {
      void processPendingNotificationResponses();
    }
  }
}

function handleNotificationResponse(
  response: Notifications.NotificationResponse | null,
): void {
  if (!response) return;
  const identifier = response.notification.request.identifier;
  if (
    identifier === lastHandledNotificationId ||
    pendingNotificationResponses.some((item) => item.identifier === identifier)
  ) {
    return;
  }

  const destination = resolveNotificationDestination(
    response.notification.request.content.data,
  );
  if (!destination) {
    lastHandledNotificationId = identifier;
    if (pendingNotificationResponses.length === 0) {
      clearHandledNotificationResponse();
    }
    return;
  }

  pendingNotificationResponses.push({ identifier, destination });
  void processPendingNotificationResponses();
}

export function installPushNotificationLifecycle(): () => void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  const pushTokenSubscription = Notifications.addPushTokenListener(() => {
    hasPendingRotatedTokenSync = true;
    void flushPendingRotatedTokenSync();
  });
  const responseSubscription =
    Notifications.addNotificationResponseReceivedListener(
      handleNotificationResponse,
    );
  const unsubscribeOnline = onlineManager.subscribe(() => {
    if (!onlineManager.isOnline()) return;
    void flushPendingRotatedTokenSync();
    void processPendingNotificationResponses();
    void flushPendingTokenDeactivations().catch((error: unknown) => {
      console.error('Could not flush queued push-device deactivations.', error);
    });
    const accessToken = useAuthStore.getState().accessToken;
    if (accessToken) {
      void registerDeviceOnAuthenticatedStartup(accessToken).catch(
        (error: unknown) => {
          console.error('Could not verify push registration after reconnect.', error);
        },
      );
    }
  });
  const unsubscribeAuth = useAuthStore.subscribe((state, previousState) => {
    if (
      state.isHydrated &&
      state.accessToken &&
      state.accessToken !== previousState.accessToken
    ) {
      void flushPendingRotatedTokenSync();
      void processPendingNotificationResponses();
    }
  });

  void Notifications.getLastNotificationResponseAsync()
    .then(handleNotificationResponse)
    .catch((error: unknown) => {
      console.error('Could not load the last notification response.', error);
    });
  void flushPendingTokenDeactivations().catch((error: unknown) => {
    console.error('Could not flush queued push-device deactivations.', error);
  });

  return () => {
    pushTokenSubscription.remove();
    responseSubscription.remove();
    unsubscribeOnline();
    unsubscribeAuth();
  };
}
