import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import NetInfo from '@react-native-community/netinfo';
import { reconcilePendingOrder } from './pending-order-recovery';
import { InvalidPendingOrderRequestError } from './pending-order';
import {
  clearPendingOrderRequest,
  getPendingOrderRequest,
  resumePendingOrderRecoveryForUser,
  savePendingOrderRequest,
} from './pending-order-storage';
import type { PendingOrderRequest } from './pending-order';
import { isNetworkOnline } from '../lib/network-policy';

export const PENDING_ORDER_RECOVERY_TASK = 'shoppi-pending-order-recovery';
const BACKGROUND_TASK_INTERVAL_MINUTES = 15;

export async function runPendingOrderBackgroundReconciliation(): Promise<void> {
  const connectivity = await NetInfo.fetch();
  if (!isNetworkOnline(connectivity)) return;
  const result = await reconcilePendingOrder();
  if (
    result.status === 'found' ||
    result.status === 'none' ||
    result.status === 'no-session' ||
    result.status === 'auth-required' ||
    result.status === 'account-mismatch' ||
    result.status === 'retry-exhausted' ||
    result.status === 'permanently-unrecoverable'
  ) {
    await unregisterPendingOrderBackgroundTask();
  }
}

if (!TaskManager.isTaskDefined(PENDING_ORDER_RECOVERY_TASK)) {
  TaskManager.defineTask(PENDING_ORDER_RECOVERY_TASK, async ({ error }) => {
    if (error) {
      console.error('Pending checkout background task failed.', error);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
    try {
      await runPendingOrderBackgroundReconciliation();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (taskError) {
      if (taskError instanceof InvalidPendingOrderRequestError) {
        try {
          await unregisterPendingOrderBackgroundTask();
        } catch (unregisterError) {
          console.error(
            'Could not unregister recovery for an invalid saved checkout.',
            unregisterError,
          );
        }
      }
      console.error('Could not reconcile the pending checkout in background.', taskError);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function ensurePendingOrderBackgroundTaskRegistered(): Promise<void> {
  const status = await BackgroundTask.getStatusAsync();
  if (
    status !== BackgroundTask.BackgroundTaskStatus.Available ||
    !(await TaskManager.isAvailableAsync())
  ) {
    return;
  }
  if (await TaskManager.isTaskRegisteredAsync(PENDING_ORDER_RECOVERY_TASK)) {
    return;
  }
  await BackgroundTask.registerTaskAsync(PENDING_ORDER_RECOVERY_TASK, {
    minimumInterval: BACKGROUND_TASK_INTERVAL_MINUTES,
  });
}

export async function unregisterPendingOrderBackgroundTask(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(PENDING_ORDER_RECOVERY_TASK)) {
    await BackgroundTask.unregisterTaskAsync(PENDING_ORDER_RECOVERY_TASK);
  }
}

export async function restorePendingOrderBackgroundTaskRegistration(
  authenticatedUserId?: string | null,
): Promise<void> {
  let pending = await getPendingOrderRequest();
  if (
    pending?.recovery?.backgroundPausedReason === 'auth-required' &&
    authenticatedUserId === pending.userId
  ) {
    const resumed = await resumePendingOrderRecoveryForUser(
      authenticatedUserId,
    );
    if (resumed) pending = await getPendingOrderRequest();
  }
  if (
    pending &&
    !pending.recovery?.completedOrderId &&
    !pending.recovery?.backgroundPausedReason
  ) {
    await ensurePendingOrderBackgroundTaskRegistered();
  } else {
    await unregisterPendingOrderBackgroundTask();
  }
}

export async function savePendingOrderWithBackgroundRecovery(
  request: PendingOrderRequest,
): Promise<void> {
  await savePendingOrderRequest(request);
  try {
    await ensurePendingOrderBackgroundTaskRegistered();
  } catch (error) {
    console.error(
      'Could not register best-effort pending checkout background recovery.',
      error,
    );
  }
}

export async function clearPendingOrderWithBackgroundRecovery(): Promise<void> {
  await clearPendingOrderRequest();
  try {
    await unregisterPendingOrderBackgroundTask();
  } catch (error) {
    console.error(
      'Could not unregister pending checkout background recovery.',
      error,
    );
  }
}
