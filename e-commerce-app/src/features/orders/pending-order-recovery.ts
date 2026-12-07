import { ApiError } from '../lib/api-client';
import { fetchCurrentUser } from '../auth/api';
import { getSessionTokens } from '../auth/session';
import { fetchOrderByIdempotencyKey } from './api';
import type { PendingOrderBackgroundPauseReason } from './pending-order';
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
  | { status: 'auth-required' }
  | { status: 'retry-exhausted' }
  | { status: 'permanently-unrecoverable' }
  | { status: 'found'; orderId: string };

interface RecoveryCoordinatorDependencies {
  getPending: typeof getPendingOrderRequest;
  getTokens: typeof getSessionTokens;
  acquireLease: typeof pendingOrderStore.acquireLease;
  completeLease: typeof pendingOrderStore.completeLease;
  pauseLease: typeof pendingOrderStore.pauseLease;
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
  pauseLease: pendingOrderStore.pauseLease,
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

  function pausedResult(
    reason: PendingOrderBackgroundPauseReason,
  ): PendingOrderRecoveryResult {
    switch (reason) {
      case 'auth-required':
        return { status: 'auth-required' };
      case 'account-mismatch':
        return { status: 'account-mismatch' };
      case 'retry-exhausted':
        return { status: 'retry-exhausted' };
      case 'permanent-error':
        return { status: 'permanently-unrecoverable' };
      default:
        return { status: 'not-due' };
    }
  }

  return async function reconcilePendingOrder(
    options: { accessToken?: string; force?: boolean } = {},
  ): Promise<PendingOrderRecoveryResult> {
    const pending = await deps.getPending();
    if (!pending) return { status: 'none' };
    if (pending.recovery?.completedOrderId) {
      const accessToken =
        options.accessToken ?? (await deps.getTokens()).accessToken;
      if (!accessToken) return { status: 'no-session' };
      let user: { id: string };
      try {
        user = await deps.validateUser(accessToken);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          return { status: 'auth-required' };
        }
        throw error;
      }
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
      if (current.recovery?.backgroundPausedReason) {
        return pausedResult(current.recovery.backgroundPausedReason);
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
        const paused = await deps.pauseLease(
          leased.idempotencyKey,
          leaseId,
          'auth-required',
        );
        if (!paused) {
          throw new Error(
            'Pending checkout changed while authentication recovery was being paused.',
          );
        }
        return { status: 'no-session' };
      }

      const user = await deps.validateUser(accessToken);
      if (user.id !== leased.userId) {
        const paused = await deps.pauseLease(
          leased.idempotencyKey,
          leaseId,
          'account-mismatch',
        );
        if (!paused) {
          throw new Error(
            'Pending checkout changed while its account mismatch was being recorded.',
          );
        }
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
      if (error instanceof ApiError && error.status === 401) {
        const paused = await deps.pauseLease(
          leased.idempotencyKey,
          leaseId,
          'auth-required',
        );
        if (!paused) {
          throw new Error(
            'Pending checkout changed while authentication recovery was being paused.',
            { cause: error },
          );
        }
        return { status: 'auth-required' };
      }

      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        ![404, 408, 429].includes(error.status)
      ) {
        const paused = await deps.pauseLease(
          leased.idempotencyKey,
          leaseId,
          'permanent-error',
        );
        if (!paused) {
          throw new Error(
            'Pending checkout changed while its unrecoverable error was being recorded.',
            { cause: error },
          );
        }
        return { status: 'permanently-unrecoverable' };
      }

      const retry = await deps.scheduleRetry(
        leased.idempotencyKey,
        leaseId,
        deps.now(),
      );
      if (!retry) {
        throw new Error(
          'Pending checkout changed while its recovery attempt was running.',
          { cause: error },
        );
      }
      if (retry === 'exhausted') return { status: 'retry-exhausted' };
      if (error instanceof ApiError && error.status === 404) {
        return { status: 'not-found' };
      }
      throw error;
    }
  };
}

export const reconcilePendingOrder =
  createPendingOrderRecoveryCoordinator();
