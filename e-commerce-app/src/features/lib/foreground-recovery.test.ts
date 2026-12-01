import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api-client';
import {
  createForegroundRecovery,
  SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS,
  type ForegroundRecoveryDependencies,
} from './foreground-recovery';
import type { AppLifecycleEvent } from './app-lifecycle';
import { cartProductsQueryKey } from '../cart/query-keys';

vi.mock('react-native', () => ({
  AppState: {
    currentState: null,
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock('../auth/api', () => ({
  fetchCurrentUser: vi.fn(),
}));

vi.mock('../auth/session-manager', () => ({
  validateForegroundSession: vi.fn(),
}));

vi.mock('../cart/store', () => ({
  useCartStore: { getState: () => ({ items: [] }) },
}));

function createForegroundEvent(
  backgroundDurationMs: number,
): Extract<AppLifecycleEvent, { type: 'foreground' }> {
  return {
    type: 'foreground',
    backgroundedAt: 1_000,
    foregroundedAt: 1_000 + backgroundDurationMs,
    backgroundDurationMs,
  };
}

function createHarness(
  overrides: Partial<ForegroundRecoveryDependencies> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(cartProductsQueryKey, [{ id: 'cart-product' }]);
  queryClient.setQueryData(['products'], [{ id: 'catalog-product' }]);
  queryClient.setQueryData(['orders'], [{ id: 'order-1' }]);
  const dependencies: ForegroundRecoveryDependencies = {
    isOnline: () => true,
    getAuthSnapshot: () => ({
      accessToken: 'access-token',
      isHydrated: true,
    }),
    getCartItemCount: () => 1,
    validateSession: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  return {
    queryClient,
    dependencies,
    recover: createForegroundRecovery(queryClient, dependencies),
  };
}

describe('foreground recovery', () => {
  const queryClients: QueryClient[] = [];

  afterEach(() => {
    for (const queryClient of queryClients.splice(0)) {
      queryClient.clear();
    }
    vi.restoreAllMocks();
  });

  it('validates long background sessions and invalidates only cart data', async () => {
    const harness = createHarness();
    queryClients.push(harness.queryClient);

    await harness.recover(
      createForegroundEvent(
        SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS + 1,
      ),
    );

    expect(harness.dependencies.validateSession).toHaveBeenCalledOnce();
    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(true);
    expect(harness.queryClient.getQueryData(cartProductsQueryKey)).toEqual([
      { id: 'cart-product' },
    ]);
    expect(
      harness.queryClient.getQueryState(['products'])?.isInvalidated,
    ).toBe(false);
    expect(
      harness.queryClient.getQueryState(['orders'])?.isInvalidated,
    ).toBe(false);
  });

  it('skips validation for short background sessions', async () => {
    const harness = createHarness();
    queryClients.push(harness.queryClient);

    await harness.recover(createForegroundEvent(30_000));

    expect(harness.dependencies.validateSession).not.toHaveBeenCalled();
    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(true);
  });

  it('does not validate or invalidate data while offline', async () => {
    const harness = createHarness({ isOnline: () => false });
    queryClients.push(harness.queryClient);

    await harness.recover(
      createForegroundEvent(
        SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS + 1,
      ),
    );

    expect(harness.dependencies.validateSession).not.toHaveBeenCalled();
    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(false);
    expect(harness.queryClient.getQueryData(cartProductsQueryKey)).toEqual([
      { id: 'cart-product' },
    ]);
  });

  it('keeps cached data when session validation fails transiently', async () => {
    const harness = createHarness({
      validateSession: vi
        .fn()
        .mockRejectedValue(new Error('Network request failed')),
    });
    queryClients.push(harness.queryClient);

    await harness.recover(
      createForegroundEvent(
        SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS + 1,
      ),
    );

    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(false);
    expect(harness.queryClient.getQueryData(cartProductsQueryKey)).toEqual([
      { id: 'cart-product' },
    ]);
  });

  it('coalesces overlapping recovery events into one session check', async () => {
    let resolveValidation!: () => void;
    const validation = new Promise<void>((resolve) => {
      resolveValidation = resolve;
    });
    const validateSession = vi.fn(() => validation);
    const harness = createHarness({ validateSession });
    queryClients.push(harness.queryClient);
    const event = createForegroundEvent(
      SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS + 1,
    );

    const firstRecovery = harness.recover(event);
    const secondRecovery = harness.recover(event);

    expect(firstRecovery).toBe(secondRecovery);
    expect(validateSession).toHaveBeenCalledOnce();

    resolveValidation();
    await Promise.all([firstRecovery, secondRecovery]);
  });

  it('does not invalidate a cart query that is already in flight', async () => {
    const harness = createHarness();
    queryClients.push(harness.queryClient);
    let resolveFetch!: (data: { id: string }[]) => void;
    const pendingFetch = harness.queryClient.fetchQuery({
      queryKey: cartProductsQueryKey,
      queryFn: () =>
        new Promise<{ id: string }[]>((resolve) => {
          resolveFetch = resolve;
        }),
    });

    await harness.recover(createForegroundEvent(30_000));

    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(false);
    resolveFetch([{ id: 'fresh-cart-product' }]);
    await pendingFetch;
  });

  it('continues public cart reconciliation if session validation returns 401', async () => {
    const harness = createHarness({
      validateSession: vi
        .fn()
        .mockRejectedValue(new ApiError('Session expired.', 401)),
    });
    queryClients.push(harness.queryClient);

    await harness.recover(
      createForegroundEvent(
        SESSION_VALIDATION_BACKGROUND_THRESHOLD_MS + 1,
      ),
    );

    expect(
      harness.queryClient.getQueryState(cartProductsQueryKey)?.isInvalidated,
    ).toBe(true);
  });
});
