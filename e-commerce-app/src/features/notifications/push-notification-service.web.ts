export function requestNotificationPermissionAfterLogin(
  _accessToken: string,
  _userId: string,
): Promise<boolean> {
  return Promise.resolve(false);
}

export function registerDeviceOnAuthenticatedStartup(
  _accessToken: string,
): Promise<void> {
  return Promise.resolve();
}

export function prepareDeviceDeactivationForLogout(
  _accessToken: string | null,
): Promise<void> {
  return Promise.resolve();
}

export function flushPendingTokenDeactivations(): Promise<void> {
  return Promise.resolve();
}

export function installPushNotificationLifecycle(): () => void {
  return () => {};
}
