import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appStateListener: undefined as ((state: string) => void) | undefined,
  authListener:
    undefined as
      | ((
          state: { accessToken: string | null; isHydrated: boolean },
          previousState: { accessToken: string | null; isHydrated: boolean },
        ) => void)
      | undefined,
  pushTokenListener:
    undefined as ((token: { type: string; data: string }) => void) | undefined,
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  setNotificationHandler: vi.fn(),
  addPushTokenListener: vi.fn(),
  addNotificationResponseReceivedListener: vi.fn(),
  getLastNotificationResponseAsync: vi.fn(),
  clearLastNotificationResponseAsync: vi.fn(),
  fetchCurrentUser: vi.fn(),
  registerPushDevice: vi.fn(),
  logoutPushDevice: vi.fn(),
  deactivatePushDevice: vi.fn(),
  toDeviceRegistration: vi.fn(),
  getDeviceRegistration: vi.fn(),
  saveDeviceRegistration: vi.fn(),
  clearDeviceRegistration: vi.fn(),
  enqueuePendingTokenDeactivation: vi.fn(),
  getPendingTokenDeactivations: vi.fn(),
  removePendingTokenDeactivation: vi.fn(),
  networkSubscribe: vi.fn(),
  appStateSubscribe: vi.fn(),
  authSubscribe: vi.fn(),
  routerPush: vi.fn(),
  authState: {
    accessToken: 'access-token',
    isHydrated: true,
  } as { accessToken: string | null; isHydrated: boolean },
}));

vi.mock('expo-constants', () => ({
  default: { easConfig: { projectId: 'test-project' } },
}));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  getExpoPushTokenAsync: mocks.getExpoPushTokenAsync,
  setNotificationHandler: mocks.setNotificationHandler,
  addPushTokenListener: mocks.addPushTokenListener,
  addNotificationResponseReceivedListener:
    mocks.addNotificationResponseReceivedListener,
  getLastNotificationResponseAsync: mocks.getLastNotificationResponseAsync,
  clearLastNotificationResponseAsync: mocks.clearLastNotificationResponseAsync,
}));
vi.mock('expo-router', () => ({
  router: { push: mocks.routerPush },
}));
vi.mock('@tanstack/react-query', () => ({
  onlineManager: {
    isOnline: () => true,
    subscribe: mocks.networkSubscribe,
  },
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: { addEventListener: mocks.appStateSubscribe },
}));
vi.mock('../auth/store', () => ({
  useAuthStore: {
    getState: () => mocks.authState,
    subscribe: mocks.authSubscribe,
  },
}));
vi.mock('../auth/api', () => ({
  fetchCurrentUser: mocks.fetchCurrentUser,
}));
vi.mock('./api', () => ({
  deactivatePushDevice: mocks.deactivatePushDevice,
  logoutPushDevice: mocks.logoutPushDevice,
  registerPushDevice: mocks.registerPushDevice,
  toDeviceRegistration: mocks.toDeviceRegistration,
}));
vi.mock('./device-registration-storage', () => ({
  clearDeviceRegistration: mocks.clearDeviceRegistration,
  enqueuePendingTokenDeactivation: mocks.enqueuePendingTokenDeactivation,
  getDeviceRegistration: mocks.getDeviceRegistration,
  getPendingTokenDeactivations: mocks.getPendingTokenDeactivations,
  removePendingTokenDeactivation: mocks.removePendingTokenDeactivation,
  saveDeviceRegistration: mocks.saveDeviceRegistration,
}));

const registration = {
  userId: 'user-1',
  expoPushToken: 'ExponentPushToken[test-device]',
  registrationId: 'registration-1',
  revocationSecret: '0123456789abcdef0123456789abcdef0123456789abcdef',
};

describe('push notification registration reliability', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.appStateListener = undefined;
    mocks.authState = { accessToken: 'access-token', isHydrated: true };
    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.requestPermissionsAsync.mockResolvedValue({ granted: true });
    mocks.setNotificationChannelAsync.mockResolvedValue(undefined);
    mocks.getExpoPushTokenAsync
      .mockResolvedValue({ data: registration.expoPushToken });
    mocks.fetchCurrentUser.mockResolvedValue({ id: 'user-1' });
    mocks.registerPushDevice.mockResolvedValue({
      registrationId: registration.registrationId,
      revocationSecret: registration.revocationSecret,
    });
    mocks.toDeviceRegistration.mockReturnValue(registration);
    mocks.getDeviceRegistration.mockResolvedValue(null);
    mocks.saveDeviceRegistration.mockResolvedValue(undefined);
    mocks.enqueuePendingTokenDeactivation.mockResolvedValue(undefined);
    mocks.clearDeviceRegistration.mockResolvedValue(undefined);
    mocks.logoutPushDevice.mockResolvedValue({ deactivated: true });
    mocks.getPendingTokenDeactivations.mockResolvedValue([]);
    mocks.removePendingTokenDeactivation.mockResolvedValue(undefined);
    mocks.deactivatePushDevice.mockResolvedValue({ deactivated: true });
    mocks.getLastNotificationResponseAsync.mockResolvedValue(null);
    mocks.clearLastNotificationResponseAsync.mockResolvedValue(undefined);
    mocks.networkSubscribe.mockReturnValue(() => {});
    mocks.authSubscribe.mockReturnValue(() => {});
    mocks.appStateSubscribe.mockImplementation(
      (_event: string, listener: (state: string) => void) => {
        mocks.appStateListener = listener;
        return { remove: vi.fn() };
      },
    );
    mocks.addPushTokenListener.mockImplementation(
      (listener: (token: { type: string; data: string }) => void) => {
        mocks.pushTokenListener = listener;
        return { remove: vi.fn() };
      },
    );
    mocks.addNotificationResponseReceivedListener.mockReturnValue({
      remove: vi.fn(),
    });
  });

  it('creates the Android channel before prompting and caches the Expo token', async () => {
    const service = await import('./push-notification-service');

    await expect(
      service.requestNotificationPermissionAfterLogin('access-token', 'user-1'),
    ).resolves.toBe(true);

    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith(
      'default',
      { name: 'General', importance: 3, sound: 'default' },
    );
    expect(mocks.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.getPermissionsAsync.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.getPermissionsAsync.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestPermissionsAsync.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.getExpoPushTokenAsync).toHaveBeenCalledWith({
      projectId: 'test-project',
    });
    expect(mocks.registerPushDevice).toHaveBeenCalledWith(
      'access-token',
      registration.expoPushToken,
      'android',
    );
    expect(mocks.saveDeviceRegistration).toHaveBeenCalledWith(registration);
  });

  it('plays the default notification tone while the app is foregrounded', async () => {
    const service = await import('./push-notification-service');
    service.installPushNotificationLifecycle();

    const handler = mocks.setNotificationHandler.mock.calls[0]?.[0];
    expect(handler).toBeDefined();
    await expect(handler.handleNotification()).resolves.toMatchObject({
      shouldPlaySound: true,
    });
  });

  it('does not reprompt on startup and deactivates a registration after permission revocation', async () => {
    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.getDeviceRegistration.mockResolvedValue(registration);
    const service = await import('./push-notification-service');

    await service.registerDeviceOnAuthenticatedStartup('access-token');
    await Promise.resolve();

    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.enqueuePendingTokenDeactivation).toHaveBeenCalledWith({
      registrationId: registration.registrationId,
      revocationSecret: registration.revocationSecret,
    });
    expect(mocks.clearDeviceRegistration).toHaveBeenCalledOnce();
    expect(mocks.logoutPushDevice).toHaveBeenCalledWith(
      'access-token',
      registration.expoPushToken,
    );
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();
  });

  it('syncs a second native token rotation that arrives during the first sync', async () => {
    let resolveFirstToken:
      | ((value: { data: string }) => void)
      | undefined;
    mocks.getPermissionsAsync.mockResolvedValue({ granted: true });
    mocks.getExpoPushTokenAsync
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstToken = resolve;
          }),
      )
      .mockResolvedValueOnce({ data: 'ExponentPushToken[latest-device]' });
    const service = await import('./push-notification-service');
    service.installPushNotificationLifecycle();

    mocks.pushTokenListener?.({ type: 'ios', data: 'native-token-1' });
    await vi.waitFor(() => {
      expect(mocks.getExpoPushTokenAsync).toHaveBeenCalledOnce();
    });
    mocks.pushTokenListener?.({ type: 'ios', data: 'native-token-2' });
    resolveFirstToken?.({ data: 'ExponentPushToken[older-device]' });

    await vi.waitFor(() => {
      expect(mocks.registerPushDevice).toHaveBeenCalledTimes(2);
    });
    expect(mocks.registerPushDevice).toHaveBeenNthCalledWith(
      1,
      'access-token',
      'ExponentPushToken[older-device]',
      'android',
    );
    expect(mocks.registerPushDevice).toHaveBeenNthCalledWith(
      2,
      'access-token',
      'ExponentPushToken[latest-device]',
      'android',
    );
  });

  it('retries a pending token rotation when the app returns to foreground', async () => {
    mocks.authState = { accessToken: null, isHydrated: true };
    mocks.getPermissionsAsync.mockResolvedValue({ granted: true });
    const service = await import('./push-notification-service');
    service.installPushNotificationLifecycle();

    mocks.pushTokenListener?.({ type: 'android', data: 'native-token' });
    await Promise.resolve();
    expect(mocks.getExpoPushTokenAsync).not.toHaveBeenCalled();

    mocks.authState = { accessToken: 'access-token', isHydrated: true };
    expect(mocks.appStateListener).toBeTypeOf('function');
    mocks.appStateListener?.('active');

    await vi.waitFor(() => {
      expect(mocks.registerPushDevice).toHaveBeenCalledOnce();
    });
  });
});
