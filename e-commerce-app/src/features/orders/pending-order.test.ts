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
});
