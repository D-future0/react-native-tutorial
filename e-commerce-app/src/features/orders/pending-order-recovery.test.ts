import { ApiError } from '../lib/api-client';
import { describe, expect, it, vi } from 'vitest';
import {
  createPendingOrderRecoveryCoordinator,
} from './pending-order-recovery';
import {
  createPendingOrderStore,
  type PendingOrderRequest,
} from './pending-order';

const mocks = vi.hoisted(() => ({
  getSessionTokens: vi.fn(),
}));

vi.mock('../auth/session', () => ({
  getSessionTokens: mocks.getSessionTokens,
}));

vi.mock('./pending-order-storage', () => ({
  getPendingOrderRequest: vi.fn(),
  pendingOrderStore: {
    acquireLease: vi.fn(),
    completeLease: vi.fn(),
    pauseLease: vi.fn(),
    scheduleRetry: vi.fn(),
  },
}));

const request: PendingOrderRequest = {
  userId: 'user-1',
  idempotencyKey: '48d7b05e-9543-4f54-b31f-20be1e842a00',
  input: {
    items: [{ productId: 'product-1', quantity: 1 }],
    expectedTotalCents: 2_500,
    deliveryAddress: '1 Market Street',
  },
};

function createCoordinator() {
  let stored: string | null = null;
  const store = createPendingOrderStore({
    getItem: async () => stored,
    setItem: async (value) => {
      stored = value;
    },
    removeItem: async () => {
      stored = null;
    },
  });
  const validateUser = vi.fn().mockResolvedValue({ id: 'user-1' });
  const fetchOrder = vi.fn().mockResolvedValue({ id: 'order-1' });
  const pauseLease = vi.fn(store.pauseLease);
  const scheduleRetry = vi.fn(store.scheduleRetry);
  let now = 100_000;
  let leaseNumber = 0;
  const reconcile = createPendingOrderRecoveryCoordinator({
    getPending: store.get,
    acquireLease: store.acquireLease,
    completeLease: store.completeLease,
    pauseLease,
    scheduleRetry,
    getTokens: mocks.getSessionTokens.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    }),
    validateUser,
    fetchOrder,
    now: () => now,
    leaseId: () => `lease-${++leaseNumber}`,
  });
  return {
    store,
    reconcile,
    validateUser,
    fetchOrder,
    pauseLease,
    scheduleRetry,
    setNow(value: number) {
      now = value;
    },
  };
}

describe('pending checkout recovery coordinator', () => {
  it('only looks up by the saved idempotency key and persists a found order', async () => {
    const context = createCoordinator();
    await context.store.save(request);

    await expect(
      context.reconcile({ accessToken: 'access-token' }),
    ).resolves.toEqual({ status: 'found', orderId: 'order-1' });

    expect(context.fetchOrder).toHaveBeenCalledWith(
      'access-token',
      request.idempotencyKey,
    );
    await expect(context.store.get()).resolves.toMatchObject({
      idempotencyKey: request.idempotencyKey,
      recovery: { completedOrderId: 'order-1' },
    });
  });

  it('backs off after a not-found response and preserves the same request', async () => {
    const context = createCoordinator();
    await context.store.save(request);
    context.fetchOrder.mockRejectedValue(new ApiError('Not found', 404));

    await expect(context.reconcile()).resolves.toEqual({ status: 'not-found' });
    await expect(context.reconcile()).resolves.toEqual({ status: 'not-due' });
    expect(context.fetchOrder).toHaveBeenCalledOnce();
    await expect(context.store.get()).resolves.toMatchObject({
      userId: request.userId,
      idempotencyKey: request.idempotencyKey,
      input: request.input,
      recovery: { attempts: 1 },
    });
  });

  it('reclaims an expired interrupted lease and verifies the owner before lookup', async () => {
    const context = createCoordinator();
    await context.store.save(request);
    await context.store.acquireLease(
      request.idempotencyKey,
      'interrupted-lease',
      100_000,
      1_000,
    );
    context.setNow(101_001);

    await expect(context.reconcile()).resolves.toEqual({
      status: 'found',
      orderId: 'order-1',
    });
    expect(context.validateUser).toHaveBeenCalledWith('access-token');
    expect(context.fetchOrder).toHaveBeenCalledOnce();
  });

  it('does not query order status under a different account', async () => {
    const context = createCoordinator();
    await context.store.save(request);
    context.validateUser.mockResolvedValue({ id: 'user-2' });

    await expect(context.reconcile()).resolves.toEqual({
      status: 'account-mismatch',
    });
    expect(context.fetchOrder).not.toHaveBeenCalled();
    await expect(context.store.get()).resolves.toMatchObject({
      recovery: { backgroundPausedReason: 'account-mismatch' },
    });
  });

  it('pauses background recovery after an expired-session response without retrying', async () => {
    const context = createCoordinator();
    await context.store.save(request);
    context.validateUser.mockRejectedValue(new ApiError('Unauthorized', 401));

    await expect(context.reconcile()).resolves.toEqual({
      status: 'auth-required',
    });

    expect(context.scheduleRetry).not.toHaveBeenCalled();
    expect(context.pauseLease).toHaveBeenCalledWith(
      request.idempotencyKey,
      'lease-1',
      'auth-required',
    );
    await expect(context.store.get()).resolves.toMatchObject({
      recovery: { backgroundPausedReason: 'auth-required' },
    });
    await expect(context.reconcile()).resolves.toEqual({
      status: 'auth-required',
    });
    expect(context.validateUser).toHaveBeenCalledOnce();

    context.validateUser.mockResolvedValue({ id: 'user-1' });
    await expect(
      context.reconcile({ accessToken: 'fresh-access-token', force: true }),
    ).resolves.toEqual({ status: 'found', orderId: 'order-1' });
    expect(context.fetchOrder).toHaveBeenCalledWith(
      'fresh-access-token',
      request.idempotencyKey,
    );
  });

  it('pauses background recovery for permanent client errors', async () => {
    const context = createCoordinator();
    await context.store.save(request);
    context.fetchOrder.mockRejectedValue(new ApiError('Forbidden', 403));

    await expect(context.reconcile()).resolves.toEqual({
      status: 'permanently-unrecoverable',
    });
    expect(context.scheduleRetry).not.toHaveBeenCalled();
    await expect(context.store.get()).resolves.toMatchObject({
      recovery: { backgroundPausedReason: 'permanent-error' },
    });
  });
});
