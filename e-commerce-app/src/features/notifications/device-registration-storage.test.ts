import { describe, expect, it, vi } from 'vitest';
import {
  createDeviceRegistrationStorage,
  type DeviceRegistration,
  type PendingTokenDeactivation,
} from './device-registration-storage-core';

const registration: DeviceRegistration = {
  userId: 'user-1',
  expoPushToken: 'ExponentPushToken[test-device]',
  registrationId: 'registration-1',
  revocationSecret: '0123456789abcdef0123456789abcdef0123456789abcdef',
};
const deactivation: PendingTokenDeactivation = {
  registrationId: registration.registrationId,
  revocationSecret: registration.revocationSecret,
};

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn(async (key: string) => values.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      values.delete(key);
    }),
  };
}

describe('device registration storage', () => {
  it('securely persists the active registration and offline deactivation queue entries', async () => {
    const storage = createDeviceRegistrationStorage(createMemoryStorage());

    await storage.saveRegistration(registration);
    await storage.enqueueDeactivation(deactivation);

    await expect(storage.getRegistration()).resolves.toEqual(registration);
    await expect(storage.getPendingDeactivations()).resolves.toEqual([
      deactivation,
    ]);
  });

  it('deduplicates queued revocations and removes only the completed entry', async () => {
    const storage = createDeviceRegistrationStorage(createMemoryStorage());
    const second: PendingTokenDeactivation = {
      registrationId: 'registration-2',
      revocationSecret: 'abcdef0123456789abcdef0123456789abcdef0123456789',
    };

    await storage.enqueueDeactivation(deactivation);
    await storage.enqueueDeactivation(deactivation);
    await storage.enqueueDeactivation(second);
    await storage.removeDeactivation(deactivation);

    await expect(storage.getPendingDeactivations()).resolves.toEqual([second]);
  });

  it('fails closed on corrupted persisted revocation data', async () => {
    const keyValueStorage = createMemoryStorage();
    keyValueStorage.setItem('shoppi_pending_token_deactivations', '{"bad":true}');
    const storage = createDeviceRegistrationStorage(keyValueStorage);

    await expect(storage.getPendingDeactivations()).rejects.toThrow(
      'The saved notification deactivation queue is invalid.',
    );
  });
});
