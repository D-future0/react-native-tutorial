import { ApiError } from '../lib/api-client';
import { fetchCurrentUser } from '../auth/api';
import { getSessionTokens } from '../auth/session';
import { fetchOrderByIdempotencyKey } from './api';
import { getPendingOrderRequest, pendingOrderStore } from './pending-order-storage';

const RECOVERY_LEASE_MS = 2 * 60_000;
let leaseSequence = 0;
const createLeaseId = () => `${Date.now()}-${++leaseSequence}`;

export type PendingOrderRecoveryResult =
  | { status: 'none' }
  | { status: 'busy' }
  | { status: 'not-due' }
  | { status: 'no-session' }
  | { status: 'account-mismatch' }
  | { status: 'not-found' }
  | { status: 'found'; orderId: string };

interface RecoveryCoordinatorDependencies {
  getPending: typeof getPendingOrderRequest;
  getTokens: typeof getSessionTokens;
  acquireLease: typeof pendingOrderStore.acquireLease;
  completeLease: typeof pendingOrderStore.completeLease;
  releaseLease: typeof pendingOrderStore.releaseLease;
  scheduleRetry: typeof pendingOrderStore.scheduleRetry;
  validateUser: (accessToken: string) => Promise<{ id: string }>;
  fetchOrder: (
    accessToken: string,
    idempotencyKey: string,
  ) => Promise<{ id: string }>;
  now: () => number;
  leaseId: () => string;
}

const defaultDependencies: RecoveryCoordinatorDependencies = {
  getPending: getPendingOrderRequest,
  getTokens: getSessionTokens,
  acquireLease: pendingOrderStore.acquireLease,
  completeLease: pendingOrderStore.completeLease,
  releaseLease: pendingOrderStore.releaseLease,
  scheduleRetry: pendingOrderStore.scheduleRetry,
  validateUser: (accessToken) =>
    fetchCurrentUser(accessToken, undefined, false),
  fetchOrder: (accessToken, idempotencyKey) =>
    fetchOrderByIdempotencyKey(accessToken, idempotencyKey, false),
  now: Date.now,
  leaseId: createLeaseId,
};

export function createPendingOrderRecoveryCoordinator(
  dependencies: Partial<RecoveryCoordinatorDependencies> = {},
) {
  const deps = { ...defaultDependencies, ...dependencies };

  return async function reconcilePendingOrder(
    options: { accessToken?: string; force?: boolean } = {},
  ): Promise<PendingOrderRecoveryResult> {
    const pending = await deps.getPending();
    if (!pending) return { status: 'none' };
    if (pending.recovery?.completedOrderId) {
      const accessToken =
        options.accessToken ?? (await deps.getTokens()).accessToken;
      if (!accessToken) return { status: 'no-session' };
      const user = await deps.validateUser(accessToken);
      if (user.id !== pending.userId) return { status: 'account-mismatch' };
      return { status: 'found', orderId: pending.recovery.completedOrderId };
    }

    const now = deps.now();
    const leaseId = deps.leaseId();
    const leased = await deps.acquireLease(
      pending.idempotencyKey,
      leaseId,
      now,
      RECOVERY_LEASE_MS,
      options.force,
    );
    if (!leased) {
      const current = await deps.getPending();
      if (!current) return { status: 'none' };
      if (current.recovery?.completedOrderId) {
        return { status: 'found', orderId: current.recovery.completedOrderId };
      }
      if (
        current.recovery?.leaseId &&
        (current.recovery.leaseExpiresAt ?? 0) > deps.now()
      ) {
        return { status: 'busy' };
      }
      return { status: 'not-due' };
    }

    try {
      const accessToken =
        options.accessToken ?? (await deps.getTokens()).accessToken;
      if (!accessToken) {
        await deps.releaseLease(leased.idempotencyKey, leaseId);
        return { status: 'no-session' };
      }

      const user = await deps.validateUser(accessToken);
      if (user.id !== leased.userId) {
        await deps.releaseLease(leased.idempotencyKey, leaseId);
        return { status: 'account-mismatch' };
      }

      const order = await deps.fetchOrder(accessToken, leased.idempotencyKey);
      const completed = await deps.completeLease(
        leased.idempotencyKey,
        leaseId,
        order.id,
      );
      if (!completed) return { status: 'none' };
      return { status: 'found', orderId: order.id };
    } catch (error) {
      const scheduled = await deps.scheduleRetry(
        leased.idempotencyKey,
        leaseId,
        deps.now(),
      );
      if (!scheduled) {
        throw new Error(
          'Pending checkout changed while its recovery attempt was running.',
          { cause: error },
        );
      }
      if (error instanceof ApiError && error.status === 404) {
        return { status: 'not-found' };
      }
      throw error;
    }
  };
}

export const reconcilePendingOrder =
  createPendingOrderRecoveryCoordinator();
