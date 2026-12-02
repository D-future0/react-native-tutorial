import { onlineManager } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { appLifecycleManager } from './app-lifecycle';
import { validateForegroundSession } from '../auth/session-manager';
import { useAuthStore } from '../auth/store';
import { cartProductsQueryKey } from '../cart/query-keys';
import { useCartStore } from '../cart/store';
import type { AppLifecycleEvent } from './app-lifecycle';

export const SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS = 5 * 60 * 1000;

interface AuthSnapshot {
  accessToken: string | null;
  isHydrated: boolean;
}

export interface ForegroundRecoveryDependencies {
  isOnline: () => boolean;
  getAuthSnapshot: () => AuthSnapshot;
  getCartItemCount: () => number;
  validateSession: (accessToken: string) => Promise<unknown>;
}

const defaultDependencies: ForegroundRecoveryDependencies = {
  isOnline: () => onlineManager.isOnline(),
  getAuthSnapshot: () => {
    const { accessToken, isHydrated } = useAuthStore.getState();
    return { accessToken, isHydrated };
  },
  getCartItemCount: () => useCartStore.getState().items.length,
  validateSession: validateForegroundSession,
};

export function createForegroundRecovery(
  queryClient: QueryClient,
  dependencies: Partial<ForegroundRecoveryDependencies> = {},
): (event: AppLifecycleEvent) => Promise<void> {
  const deps = { ...defaultDependencies, ...dependencies };
  let recoveryInFlight: Promise<void> | null = null;

  return (event) => {
    if (event.type !== 'foreground') {
      return Promise.resolve();
    }
    if (recoveryInFlight) {
      return recoveryInFlight;
    }

    const recovery = recoverForegroundState(queryClient, event, deps);
    recoveryInFlight = recovery.finally(() => {
      recoveryInFlight = null;
    });
    return recoveryInFlight;
  };
}

export function installForegroundRecovery(
  queryClient: QueryClient,
): () => void {
  const recover = createForegroundRecovery(queryClient);
  return appLifecycleManager.subscribe((event) => {
    if (event.type === 'foreground') {
      void recover(event).catch((error: unknown) => {
        console.error('Could not reconcile app state after foregrounding.', error);
      });
    }
  });
}

async function recoverForegroundState(
  queryClient: QueryClient,
  event: Extract<AppLifecycleEvent, { type: 'foreground' }>,
  dependencies: ForegroundRecoveryDependencies,
): Promise<void> {
  if (!dependencies.isOnline()) {
    return;
  }

  const { accessToken, isHydrated } = dependencies.getAuthSnapshot();
  if (
    event.backgroundDurationMs >=
      SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS &&
    isHydrated &&
    accessToken
  ) {
    try {
      await dependencies.validateSession(accessToken);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // A rejected session is cleared by the session manager; cached public data can still recover.
      } else {
        console.warn(
          'Could not validate the session after foregrounding; retaining cached data.',
          error,
        );
        return;
      }
    }
  }

  if (!dependencies.isOnline() || dependencies.getCartItemCount() === 0) {
    return;
  }

  const cartQuery = queryClient.getQueryState(cartProductsQueryKey);
  if (cartQuery && cartQuery.fetchStatus !== 'idle') {
    await queryClient.refetchQueries(
      { queryKey: cartProductsQueryKey, exact: true, type: 'active' },
      { cancelRefetch: false },
    );
    const settledQuery = queryClient.getQueryState(cartProductsQueryKey);
    if (
      settledQuery?.status === 'success' &&
      settledQuery.fetchStatus === 'idle' &&
      settledQuery.dataUpdatedAt >= event.foregroundedAt
    ) {
      return;
    }
  }

  await queryClient.invalidateQueries({
    queryKey: cartProductsQueryKey,
    exact: true,
    refetchType: 'active',
  });
}
