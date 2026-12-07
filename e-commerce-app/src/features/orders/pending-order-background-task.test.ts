import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  defined: undefined as
    | ((body: { error: null | { code: string; message: string } }) => Promise<unknown>)
    | undefined,
  isRegistered: false,
  getStatusAsync: vi.fn(),
  registerTaskAsync: vi.fn(),
  unregisterTaskAsync: vi.fn(),
  isAvailableAsync: vi.fn(),
  isTaskDefined: vi.fn(),
  defineTask: vi.fn(),
  isTaskRegisteredAsync: vi.fn(),
  netInfoFetch: vi.fn(),
  reconcilePendingOrder: vi.fn(),
  getPendingOrderRequest: vi.fn(),
  resumePendingOrderRecoveryForUser: vi.fn(),
}));

vi.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Available: 2, Restricted: 1 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  getStatusAsync: mocks.getStatusAsync,
  registerTaskAsync: mocks.registerTaskAsync,
  unregisterTaskAsync: mocks.unregisterTaskAsync,
}));
vi.mock('expo-task-manager', () => ({
  isAvailableAsync: mocks.isAvailableAsync,
  isTaskDefined: mocks.isTaskDefined,
  defineTask: mocks.defineTask,
  isTaskRegisteredAsync: mocks.isTaskRegisteredAsync,
}));
vi.mock('@react-native-community/netinfo', () => ({
  default: { fetch: mocks.netInfoFetch },
}));
vi.mock('./pending-order-recovery', () => ({
  reconcilePendingOrder: mocks.reconcilePendingOrder,
}));
vi.mock('./pending-order-storage', () => ({
  clearPendingOrderRequest: vi.fn(),
  getPendingOrderRequest: mocks.getPendingOrderRequest,
  resumePendingOrderRecoveryForUser:
    mocks.resumePendingOrderRecoveryForUser,
  savePendingOrderRequest: vi.fn(),
}));

describe('pending checkout background task', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.defined = undefined;
    mocks.isRegistered = false;
    mocks.getStatusAsync.mockResolvedValue(2);
    mocks.registerTaskAsync.mockResolvedValue(undefined);
    mocks.unregisterTaskAsync.mockResolvedValue(undefined);
    mocks.isAvailableAsync.mockResolvedValue(true);
    mocks.isTaskDefined.mockReturnValue(false);
    mocks.defineTask.mockImplementation(
      (_name: string, executor: typeof mocks.defined) => {
        mocks.defined = executor;
      },
    );
    mocks.isTaskRegisteredAsync.mockImplementation(async () => mocks.isRegistered);
    mocks.netInfoFetch.mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
    mocks.reconcilePendingOrder.mockResolvedValue({ status: 'not-found' });
    mocks.getPendingOrderRequest.mockResolvedValue({
      idempotencyKey: 'key',
      recovery: undefined,
    });
    mocks.resumePendingOrderRecoveryForUser.mockResolvedValue(false);
  });

  it('defines the task at module scope and registers it idempotently', async () => {
    const task = await import('./pending-order-background-task');

    expect(mocks.defineTask).toHaveBeenCalledOnce();
    await task.ensurePendingOrderBackgroundTaskRegistered();
    expect(mocks.registerTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
      { minimumInterval: 15 },
    );

    mocks.isRegistered = true;
    await task.ensurePendingOrderBackgroundTaskRegistered();
    expect(mocks.registerTaskAsync).toHaveBeenCalledOnce();
  });

  it('skips reconciliation while offline and returns success', async () => {
    await import('./pending-order-background-task');
    mocks.netInfoFetch.mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });

    await expect(
      mocks.defined?.({ error: null }),
    ).resolves.toBe(1);
    expect(mocks.reconcilePendingOrder).not.toHaveBeenCalled();
  });

  it('uses the existing pending-order coordinator and unregisters after recovery', async () => {
    const task = await import('./pending-order-background-task');
    mocks.isRegistered = true;
    mocks.reconcilePendingOrder.mockResolvedValue({
      status: 'found',
      orderId: 'order-1',
    });

    await task.runPendingOrderBackgroundReconciliation();

    expect(mocks.reconcilePendingOrder).toHaveBeenCalledOnce();
    expect(mocks.unregisterTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
    );
  });

  it('unregisters after authentication blocks background recovery', async () => {
    const task = await import('./pending-order-background-task');
    mocks.isRegistered = true;
    mocks.reconcilePendingOrder.mockResolvedValue({ status: 'auth-required' });

    await task.runPendingOrderBackgroundReconciliation();

    expect(mocks.unregisterTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
    );
  });

  it('keeps persistently paused recovery unregistered after app startup', async () => {
    const task = await import('./pending-order-background-task');
    mocks.getPendingOrderRequest.mockResolvedValue({
      idempotencyKey: 'key',
      recovery: { backgroundPausedReason: 'retry-exhausted' },
    });
    mocks.isRegistered = true;

    await task.restorePendingOrderBackgroundTaskRegistration();

    expect(mocks.unregisterTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
    );
    expect(mocks.registerTaskAsync).not.toHaveBeenCalled();
  });

  it('resumes an auth-paused recovery after the owning user signs in', async () => {
    const task = await import('./pending-order-background-task');
    mocks.getPendingOrderRequest
      .mockResolvedValueOnce({
        userId: 'user-1',
        idempotencyKey: 'key',
        recovery: { backgroundPausedReason: 'auth-required' },
      })
      .mockResolvedValueOnce({
        userId: 'user-1',
        idempotencyKey: 'key',
        recovery: { attempts: 1, nextAttemptAt: 0 },
      });
    mocks.resumePendingOrderRecoveryForUser.mockResolvedValue(true);

    await task.restorePendingOrderBackgroundTaskRegistration('user-1');

    expect(mocks.resumePendingOrderRecoveryForUser).toHaveBeenCalledWith(
      'user-1',
    );
    expect(mocks.registerTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
      { minimumInterval: 15 },
    );
  });

  it('does not resume an auth-paused request for a different account', async () => {
    const task = await import('./pending-order-background-task');
    mocks.getPendingOrderRequest.mockResolvedValue({
      userId: 'user-1',
      idempotencyKey: 'key',
      recovery: { backgroundPausedReason: 'auth-required' },
    });

    await task.restorePendingOrderBackgroundTaskRegistration('user-2');

    expect(mocks.resumePendingOrderRecoveryForUser).not.toHaveBeenCalled();
    expect(mocks.registerTaskAsync).not.toHaveBeenCalled();
  });

  it('unregisters when the saved request is permanently invalid', async () => {
    await import('./pending-order-background-task');
    const { InvalidPendingOrderRequestError } = await import('./pending-order');
    mocks.isRegistered = true;
    mocks.reconcilePendingOrder.mockRejectedValue(
      new InvalidPendingOrderRequestError(),
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      mocks.defined?.({ error: null }),
    ).resolves.toBe(2);
    expect(mocks.unregisterTaskAsync).toHaveBeenCalledWith(
      'shoppi-pending-order-recovery',
    );

    errorSpy.mockRestore();
  });

  it('reports background reconciliation errors as task failures', async () => {
    await import('./pending-order-background-task');
    mocks.reconcilePendingOrder.mockRejectedValue(new Error('network failed'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      mocks.defined?.({ error: null }),
    ).resolves.toBe(2);

    errorSpy.mockRestore();
  });
});
