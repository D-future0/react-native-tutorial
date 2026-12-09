import { useAuthStore } from '../auth/store';
import {
  parseShoppiPath,
  shoppiRouteToPath,
  type ShoppiDeepLinkRoute,
} from './deep-links';

const PENDING_ORDER_LINK_TTL_MS = 10 * 60 * 1000;

export interface PendingOrderLinkIntent {
  path: string;
  expiresAt: number;
}

let pendingIntent: PendingOrderLinkIntent | null = null;

export function setPendingOrderLinkIntent(
  path: string,
  now = Date.now(),
): boolean {
  const route = parseShoppiPath(path);
  if (!route || route.pathname !== '/orders/[id]') return false;

  pendingIntent = {
    path: shoppiRouteToPath(route),
    expiresAt: now + PENDING_ORDER_LINK_TTL_MS,
  };
  return true;
}

export function getPendingOrderLinkIntent(
  now = Date.now(),
): PendingOrderLinkIntent | null {
  if (pendingIntent && now >= pendingIntent.expiresAt) {
    pendingIntent = null;
  }
  return pendingIntent;
}

export function consumePendingOrderLinkIntent(
  userId: string,
  now = Date.now(),
): ShoppiDeepLinkRoute | null {
  if (!userId) return null;

  const intent = getPendingOrderLinkIntent(now);
  pendingIntent = null;
  return intent ? parseShoppiPath(intent.path) : null;
}

export function clearPendingOrderLinkIntent(): void {
  pendingIntent = null;
}

export function clearPendingOrderLinkOnAccountChange(
  previousUserId: string | null,
  nextUserId: string | null,
): void {
  if (previousUserId && previousUserId !== nextUserId) {
    clearPendingOrderLinkIntent();
  }
}

useAuthStore.subscribe((state, previousState) => {
  clearPendingOrderLinkOnAccountChange(
    previousState.userId,
    state.userId,
  );
});
