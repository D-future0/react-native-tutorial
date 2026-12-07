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
    const pendingOrders = createPendingOrderStore(createMemoryStorage(), () => 0.5);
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
    ).resolves.toBe('scheduled');

    await expect(pendingOrders.get()).resolves.toMatchObject({
      idempotencyKey: request.idempotencyKey,
      recovery: { attempts: 1, nextAttemptAt: 901_500 },
    });
  });

  it('adds bounded jitter and stops background retries after the attempt limit', async () => {
    const pendingOrders = createPendingOrderStore(createMemoryStorage(), () => 1);
    await pendingOrders.save(request);

    for (let attempt = 1; attempt <= 12; attempt += 1) {
      await pendingOrders.acquireLease(
        request.idempotencyKey,
        `lease-${attempt}`,
        1_000,
        100,
        true,
      );
      const result = await pendingOrders.scheduleRetry(
        request.idempotencyKey,
        `lease-${attempt}`,
        1_000,
      );
      expect(result).toBe(attempt === 12 ? 'exhausted' : 'scheduled');
      if (attempt === 1) {
        await expect(pendingOrders.get()).resolves.toMatchObject({
          recovery: { nextAttemptAt: 1_081_000 },
        });
      }
      if (attempt === 8) {
        await expect(pendingOrders.get()).resolves.toMatchObject({
          recovery: { nextAttemptAt: 86_401_000 },
        });
      }
    }

    await expect(pendingOrders.get()).resolves.toMatchObject({
      recovery: {
        attempts: 12,
        backgroundPausedReason: 'retry-exhausted',
      },
    });
    await expect(
      pendingOrders.acquireLease(
        request.idempotencyKey,
        'background-lease',
        2_000,
        100,
      ),
    ).resolves.toBeNull();
    await expect(
      pendingOrders.acquireLease(
        request.idempotencyKey,
        'foreground-lease',
        2_000,
        100,
        true,
      ),
    ).resolves.toMatchObject({
      recovery: { backgroundPausedReason: undefined },
    });
  });

  it('resumes only an authentication-paused request for its owning user', async () => {
    const pendingOrders = createPendingOrderStore(createMemoryStorage());
    await pendingOrders.save({
      ...request,
      recovery: {
        attempts: 2,
        nextAttemptAt: 50_000,
        backgroundPausedReason: 'auth-required',
      },
    });

    await expect(
      pendingOrders.resumeAfterAuthentication('user-2'),
    ).resolves.toBe(false);
    await expect(
      pendingOrders.resumeAfterAuthentication('user-1'),
    ).resolves.toBe(true);
    await expect(pendingOrders.get()).resolves.toMatchObject({
      userId: 'user-1',
      recovery: { attempts: 2, nextAttemptAt: 0 },
    });
    await expect(pendingOrders.get()).resolves.not.toHaveProperty(
      'recovery.backgroundPausedReason',
    );
  });
});
