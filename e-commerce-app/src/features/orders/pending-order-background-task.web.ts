import {
  clearPendingOrderRequest,
  getPendingOrderRequest,
  savePendingOrderRequest,
} from './pending-order-storage';
import type { PendingOrderRequest } from './pending-order';

export function runPendingOrderBackgroundReconciliation(): Promise<void> {
  return Promise.resolve();
}

export function ensurePendingOrderBackgroundTaskRegistered(): Promise<void> {
  return Promise.resolve();
}

export function unregisterPendingOrderBackgroundTask(): Promise<void> {
  return Promise.resolve();
}

export async function restorePendingOrderBackgroundTaskRegistration(
  _authenticatedUserId?: string | null,
): Promise<void> {
  await getPendingOrderRequest();
}

export async function savePendingOrderWithBackgroundRecovery(
  request: PendingOrderRequest,
): Promise<void> {
  await savePendingOrderRequest(request);
}

export async function clearPendingOrderWithBackgroundRecovery(): Promise<void> {
  await clearPendingOrderRequest();
}
