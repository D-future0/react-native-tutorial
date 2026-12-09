import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearPendingOrderLinkIntent,
  consumePendingOrderLinkIntent,
  getPendingOrderLinkIntent,
  setPendingOrderLinkIntent,
} from './pending-order-link-intent';
import { useAuthStore } from '../auth/store';

describe('pending order link intent', () => {
  beforeEach(() => {
    useAuthStore.getState().setAccessToken(null);
    clearPendingOrderLinkIntent();
  });

  it('expires the intent after its short authentication window', () => {
    expect(setPendingOrderLinkIntent('/orders/order-1', 100)).toBe(true);
    expect(getPendingOrderLinkIntent(100 + 10 * 60 * 1000 - 1)).not.toBeNull();
    expect(getPendingOrderLinkIntent(100 + 10 * 60 * 1000)).toBeNull();
  });

  it('validates, consumes once, and rejects non-order paths', () => {
    expect(setPendingOrderLinkIntent('/orders/order-1?next=/')).toBe(false);
    expect(setPendingOrderLinkIntent('/products/product-1')).toBe(false);
    expect(setPendingOrderLinkIntent('/orders/order-1', 100)).toBe(true);

    expect(consumePendingOrderLinkIntent('user-1', 101)).toEqual({
      pathname: '/orders/[id]',
      params: { id: 'order-1' },
    });
    expect(consumePendingOrderLinkIntent('user-1', 102)).toBeNull();
  });

  it('keeps an intent through initial sign-in and clears it on account switch', () => {
    useAuthStore.getState().setAccessToken(null);
    setPendingOrderLinkIntent('/orders/order-1', 100);

    useAuthStore
      .getState()
      .setAuthenticatedSession('token-1', 'user-1', 'customer');
    expect(getPendingOrderLinkIntent(101)).not.toBeNull();

    useAuthStore
      .getState()
      .setAuthenticatedSession('token-2', 'user-2', 'customer');
    expect(getPendingOrderLinkIntent(102)).toBeNull();
  });

  it('clears the intent when authentication is cancelled', () => {
    setPendingOrderLinkIntent('/orders/order-1', 100);
    clearPendingOrderLinkIntent();

    expect(getPendingOrderLinkIntent(101)).toBeNull();
  });
});
