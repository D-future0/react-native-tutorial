import { apiRequest } from '../lib/api-client';
import type {
  DeviceRegistration,
  PendingTokenDeactivation,
} from './device-registration-storage-core';

export interface DeviceRegistrationResponse {
  registrationId: string;
  revocationSecret: string;
}

export function registerPushDevice(
  accessToken: string,
  expoPushToken: string,
  platform: 'ios' | 'android',
): Promise<DeviceRegistrationResponse> {
  return apiRequest<DeviceRegistrationResponse>('/api/notifications/devices', {
    method: 'POST',
    token: accessToken,
    body: { expoPushToken, platform },
  });
}

export function logoutPushDevice(
  accessToken: string,
  expoPushToken: string,
): Promise<{ deactivated: boolean }> {
  return apiRequest<{ deactivated: boolean }>('/api/notifications/devices', {
    method: 'DELETE',
    token: accessToken,
    body: { expoPushToken },
    refreshOnUnauthorized: false,
  });
}

export function deactivatePushDevice(
  deactivation: PendingTokenDeactivation,
): Promise<{ deactivated: boolean }> {
  return apiRequest<{ deactivated: boolean }>(
    '/api/notifications/devices/deactivate',
    {
      method: 'POST',
      body: deactivation,
      refreshOnUnauthorized: false,
    },
  );
}

export function toDeviceRegistration(
  userId: string,
  expoPushToken: string,
  response: DeviceRegistrationResponse,
): DeviceRegistration {
  return {
    userId,
    expoPushToken,
    registrationId: response.registrationId,
    revocationSecret: response.revocationSecret,
  };
}
