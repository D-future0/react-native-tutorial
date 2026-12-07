import { describe, expect, it, vi } from 'vitest';
import {
  createPendingOrderStore,
  type PendingOrderRequest,
} from './pending-order';

const request: PendingOrderRequest = {
  userId: 'user-1',
  idempotencyKey: '48d7b05e-9543-4f54-b31f-20be1e842a00',
  input: {
    items: [{ productId: 'product-1', quantity: 2 }],
    expectedTotalCents: 2468,
    deliveryAddress: '1 Market Street, San Francisco',
  },
};

function createMemoryStorage(initialValue: string | null = null) {
  let value = initialValue;
  return {
    getItem: vi.fn(async () => value),
    setItem: vi.fn(async (nextValue: string) => {
      value = nextValue;
    }),
    removeItem: vi.fn(async () => {
      value = null;
    }),
  };
}

describe('pending order storage', () => {
  it('persists and restores the exact authenticated request for idempotent recovery', async () => {
    const storage = createMemoryStorage();
    const pendingOrders = createPendingOrderStore(storage);

    await pendingOrders.save(request);

    expect(await pendingOrders.get()).toEqual(request);
  });

  it('surfaces invalid stored requests instead of silently discarding them', async () => {
    const pendingOrders = createPendingOrderStore(
      createMemoryStorage(JSON.stringify({ userId: 'user-1' })),
    );

    await expect(pendingOrders.get()).rejects.toThrow(
      'The saved checkout request is invalid.',
    );
  });

  it('removes a pending request only when explicitly cleared', async () => {
    const storage = createMemoryStorage();
    const pendingOrders = createPendingOrderStore(storage);

    await pendingOrders.save(request);
    await pendingOrders.clear();

    expect(await pendingOrders.get()).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledOnce();
  });

  it('grants one active recovery lease and reclaims it after expiry', async () => {
    const pendingOrders = createPendingOrderStore(createMemoryStorage());
    await pendingOrders.save(request);

    await expect(
      pendingOrders.acquireLease(
        request.idempotencyKey,
        'lease-one',
        1_000,
        100,
      ),
    ).resolves.toMatchObject({ recovery: { leaseId: 'lease-one' } });
    await expect(
      pendingOrders.acquireLease(
        request.idempotencyKey,
        'lease-two',
        1_050,
        100,
      ),
    ).resolves.toBeNull();
    await expect(
      pendingOrders.acquireLease(
        request.idempotencyKey,
        'lease-three',
        1_101,
        100,
      ),
    ).resolves.toMatchObject({ recovery: { leaseId: 'lease-three' } });
  });

  it('schedules bounded retries without changing the order idempotency key', async () => {
    const pendingOrders = createPendingOrderStore(createMemoryStorage());
    await pendingOrders.save(request);
    await pendingOrders.acquireLease(
      request.idempotencyKey,
      'lease-one',
      1_000,
      100,
    );

    await expect(
      pendingOrders.scheduleRetry(
        request.idempotencyKey,
        'lease-one',
        1_500,
      ),
    ).resolves.toBe(true);

    await expect(pendingOrders.get()).resolves.toMatchObject({
      idempotencyKey: request.idempotencyKey,
      recovery: { attempts: 1, nextAttemptAt: 901_500 },
    });
  });
});
