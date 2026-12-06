import { apiRequest } from '../lib/api-client';
import type {
  DeviceRegistration,
  PendingTokenDeactivation,
} from './device-registration-storage-core';

export interface DeviceRegistrationResponse {
  registrationId: string;
  revocationSecret: string;
}

export interface NotificationInboxItem {
  id: string;
  type:
    | 'ORDER_CONFIRMED'
    | 'ORDER_PROCESSING'
    | 'ORDER_SHIPPED'
    | 'ORDER_DELIVERED'
    | 'ORDER_CANCELLED';
  title: string;
  message: string;
  data: { orderId: string };
  readAt: string | null;
  createdAt: string;
}

export interface NotificationInboxPage {
  items: NotificationInboxItem[];
  nextCursor: string | null;
}

export function fetchNotificationInbox(
  accessToken: string,
  cursor?: string,
): Promise<NotificationInboxPage> {
  const search = new URLSearchParams({ limit: '30' });
  if (cursor) search.set('cursor', cursor);
  return apiRequest<NotificationInboxPage>(
    `/api/notifications?${search.toString()}`,
    { token: accessToken },
  );
}

export function markNotificationRead(
  accessToken: string,
  id: string,
): Promise<NotificationInboxItem> {
  return apiRequest<NotificationInboxItem>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: 'PATCH', token: accessToken },
  );
}

export function markAllNotificationsRead(
  accessToken: string,
): Promise<{ updatedCount: number }> {
  return apiRequest<{ updatedCount: number }>('/api/notifications/read-all', {
    method: 'PATCH',
    token: accessToken,
  });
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
