export interface DeviceRegistration {
  userId: string;
  expoPushToken: string;
  registrationId: string;
  revocationSecret: string;
}

export interface PendingTokenDeactivation {
  registrationId: string;
  revocationSecret: string;
}

interface KeyValueStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

const REGISTRATION_KEY = 'shoppi_push_device_registration';
const PENDING_DEACTIVATIONS_KEY = 'shoppi_pending_token_deactivations';

export function createDeviceRegistrationStorage(storage: KeyValueStorage) {
  let writeQueue: Promise<void> = Promise.resolve();

  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = writeQueue.then(operation);
    writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  async function getPending(): Promise<PendingTokenDeactivation[]> {
    const raw = await storage.getItem(PENDING_DEACTIVATIONS_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isPendingDeactivation)) {
      throw new Error('The saved notification deactivation queue is invalid.');
    }
    return parsed;
  }

  return {
    async getRegistration(): Promise<DeviceRegistration | null> {
      const raw = await storage.getItem(REGISTRATION_KEY);
      if (raw === null) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isDeviceRegistration(parsed)) {
        throw new Error('The saved notification device registration is invalid.');
      }
      return parsed;
    },

    async saveRegistration(registration: DeviceRegistration): Promise<void> {
      await serialize(() =>
        storage.setItem(REGISTRATION_KEY, JSON.stringify(registration)),
      );
    },

    async clearRegistration(): Promise<void> {
      await serialize(() => storage.removeItem(REGISTRATION_KEY));
    },

    async getPendingDeactivations(): Promise<PendingTokenDeactivation[]> {
      return getPending();
    },

    async enqueueDeactivation(
      deactivation: PendingTokenDeactivation,
    ): Promise<void> {
      await serialize(async () => {
        const queue = await getPending();
        if (
          !queue.some(
            (item) =>
              item.registrationId === deactivation.registrationId &&
              item.revocationSecret === deactivation.revocationSecret,
          )
        ) {
          queue.push(deactivation);
          await storage.setItem(PENDING_DEACTIVATIONS_KEY, JSON.stringify(queue));
        }
      });
    },

    async removeDeactivation(
      deactivation: PendingTokenDeactivation,
    ): Promise<void> {
      await serialize(async () => {
        const queue = await getPending();
        const remaining = queue.filter(
          (item) =>
            item.registrationId !== deactivation.registrationId ||
            item.revocationSecret !== deactivation.revocationSecret,
        );
        if (remaining.length === 0) {
          await storage.removeItem(PENDING_DEACTIVATIONS_KEY);
        } else {
          await storage.setItem(
            PENDING_DEACTIVATIONS_KEY,
            JSON.stringify(remaining),
          );
        }
      });
    },
  };
}

function isDeviceRegistration(value: unknown): value is DeviceRegistration {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'userId' in value &&
    typeof value.userId === 'string' &&
    value.userId.length > 0 &&
    'expoPushToken' in value &&
    typeof value.expoPushToken === 'string' &&
    value.expoPushToken.length > 0 &&
    'registrationId' in value &&
    typeof value.registrationId === 'string' &&
    value.registrationId.length > 0 &&
    'revocationSecret' in value &&
    typeof value.revocationSecret === 'string' &&
    value.revocationSecret.length >= 32
  );
}

function isPendingDeactivation(
  value: unknown,
): value is PendingTokenDeactivation {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'registrationId' in value &&
    typeof value.registrationId === 'string' &&
    value.registrationId.length > 0 &&
    'revocationSecret' in value &&
    typeof value.revocationSecret === 'string' &&
    value.revocationSecret.length >= 32
  );
}
