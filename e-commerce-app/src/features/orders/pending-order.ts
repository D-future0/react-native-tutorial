import type { CreateOrderInput } from '../types';

export interface PendingOrderRequest {
  userId: string;
  idempotencyKey: string;
  input: CreateOrderInput;
  recovery?: PendingOrderRecovery;
}

export interface PendingOrderRecovery {
  attempts: number;
  nextAttemptAt: number;
  leaseId?: string;
  leaseExpiresAt?: number;
  completedOrderId?: string;
}

interface PendingOrderStorage {
  getItem: () => Promise<string | null>;
  setItem: (value: string) => Promise<void>;
  removeItem: () => Promise<void>;
}

export function createPendingOrderStore(storage: PendingOrderStorage) {
  let operationQueue: Promise<void> = Promise.resolve();

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = operationQueue.then(operation);
    operationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function read(): Promise<PendingOrderRequest | null> {
    const value = await storage.getItem();
    if (value === null) return null;

    const parsed: unknown = JSON.parse(value);
    if (!isPendingOrderRequest(parsed)) {
      throw new Error('The saved checkout request is invalid.');
    }
    return parsed;
  }

  async function write(request: PendingOrderRequest): Promise<void> {
    await storage.setItem(JSON.stringify(request));
  }

  return {
    get: () => serialize(read),

    save: (request: PendingOrderRequest) =>
      serialize(() => write(request)),

    clear: () => serialize(() => storage.removeItem()),

    acquireLease(
      idempotencyKey: string,
      leaseId: string,
      now: number,
      leaseDurationMs: number,
      force = false,
    ): Promise<PendingOrderRequest | null> {
      return serialize(async () => {
        const request = await read();
        if (!request || request.idempotencyKey !== idempotencyKey) return null;
        const recovery = request.recovery ?? {
          attempts: 0,
          nextAttemptAt: 0,
        };
        if (
          recovery.completedOrderId ||
          (!force && recovery.nextAttemptAt > now) ||
          (recovery.leaseId && (recovery.leaseExpiresAt ?? 0) > now)
        ) {
          return null;
        }
        const leasedRequest: PendingOrderRequest = {
          ...request,
          recovery: {
            ...recovery,
            leaseId,
            leaseExpiresAt: now + leaseDurationMs,
          },
        };
        await write(leasedRequest);
        return leasedRequest;
      });
    },

    completeLease(
      idempotencyKey: string,
      leaseId: string,
      orderId: string,
    ): Promise<boolean> {
      return serialize(async () => {
        const request = await read();
        if (
          !request ||
          request.idempotencyKey !== idempotencyKey ||
          request.recovery?.leaseId !== leaseId
        ) {
          return false;
        }
        await write({
          ...request,
          recovery: {
            attempts: request.recovery.attempts,
            nextAttemptAt: 0,
            completedOrderId: orderId,
          },
        });
        return true;
      });
    },

    scheduleRetry(
      idempotencyKey: string,
      leaseId: string,
      now: number,
    ): Promise<boolean> {
      return serialize(async () => {
        const request = await read();
        if (
          !request ||
          request.idempotencyKey !== idempotencyKey ||
          request.recovery?.leaseId !== leaseId
        ) {
          return false;
        }
        const attempts = request.recovery.attempts + 1;
        const delay = Math.min(24 * 60 * 60_000, 15 * 60_000 * 2 ** (attempts - 1));
        await write({
          ...request,
          recovery: {
            attempts,
            nextAttemptAt: now + delay,
          },
        });
        return true;
      });
    },

    releaseLease(idempotencyKey: string, leaseId: string): Promise<boolean> {
      return serialize(async () => {
        const request = await read();
        if (
          !request ||
          request.idempotencyKey !== idempotencyKey ||
          request.recovery?.leaseId !== leaseId
        ) {
          return false;
        }
        await write({
          ...request,
          recovery: {
            attempts: request.recovery.attempts,
            nextAttemptAt: request.recovery.nextAttemptAt,
          },
        });
        return true;
      });
    },
  };
}

function isPendingOrderRequest(value: unknown): value is PendingOrderRequest {
  if (typeof value !== 'object' || value === null) return false;
  if (
    !('userId' in value) ||
    typeof value.userId !== 'string' ||
    !value.userId ||
    !('idempotencyKey' in value) ||
    typeof value.idempotencyKey !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.idempotencyKey,
    ) ||
    !('input' in value) ||
    typeof value.input !== 'object' ||
    value.input === null
  ) {
    return false;
  }
  const input = value.input;
  const validInput = (
    'items' in input &&
    Array.isArray(input.items) &&
    input.items.length > 0 &&
    input.items.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        'productId' in item &&
        typeof item.productId === 'string' &&
        Boolean(item.productId.trim()) &&
        'quantity' in item &&
        typeof item.quantity === 'number' &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0,
    ) &&
    'expectedTotalCents' in input &&
    typeof input.expectedTotalCents === 'number' &&
    Number.isSafeInteger(input.expectedTotalCents) &&
    input.expectedTotalCents >= 0 &&
    'deliveryAddress' in input &&
    typeof input.deliveryAddress === 'string' &&
    input.deliveryAddress.trim().length > 0 &&
    input.deliveryAddress.length <= 500
  );
  if (!validInput) return false;
  if (!('recovery' in value)) return true;
  if (value.recovery === undefined) return true;
  if (typeof value.recovery !== 'object' || value.recovery === null) {
    return false;
  }
  const recovery = value.recovery;
  return (
    'attempts' in recovery &&
    typeof recovery.attempts === 'number' &&
    Number.isSafeInteger(recovery.attempts) &&
    recovery.attempts >= 0 &&
    'nextAttemptAt' in recovery &&
    typeof recovery.nextAttemptAt === 'number' &&
    (Number.isFinite(recovery.nextAttemptAt) ||
      recovery.nextAttemptAt === Number.POSITIVE_INFINITY) &&
    (!('leaseId' in recovery) ||
      recovery.leaseId === undefined ||
      (typeof recovery.leaseId === 'string' && recovery.leaseId.length > 0)) &&
    (!('leaseExpiresAt' in recovery) ||
      recovery.leaseExpiresAt === undefined ||
      (typeof recovery.leaseExpiresAt === 'number' &&
        Number.isFinite(recovery.leaseExpiresAt))) &&
    (!('completedOrderId' in recovery) ||
      recovery.completedOrderId === undefined ||
      (typeof recovery.completedOrderId === 'string' &&
        recovery.completedOrderId.length > 0))
  );
}
