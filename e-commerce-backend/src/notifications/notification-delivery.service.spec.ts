import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ExpoPushClient } from './expo-push-client.js';
import { ExpoPushHttpError } from './expo-push-client.js';
import {
  NotificationDeliveryService,
  normalizeExpoErrorCode,
  safeErrorCode,
} from './notification-delivery.service.js';

const payload = {
  version: 1 as const,
  type: 'ORDER_SHIPPED' as const,
  title: 'Order shipped',
  message: 'Your order is on its way.',
  timestamp: '2026-12-03T11:00:00.000Z',
  data: { orderId: 'order-1' },
};
const device = {
  id: 'device-1',
  userId: 'user-1',
  expoPushToken: 'ExponentPushToken[test-device]',
  isActive: true,
};
const outbox = {
  id: 'outbox-1',
  userId: 'user-1',
  payload,
  correlationId: null,
  originRequestId: null,
};
const delivery = {
  id: 'delivery-1',
  notificationOutboxId: outbox.id,
  notificationOutbox: outbox,
  devicePushTokenId: device.id,
  devicePushToken: device,
  expoPushToken: device.expoPushToken,
  sendAttempts: 0,
  receiptAttempts: 0,
  ticketId: 'ticket-1',
};
const correlatedDelivery = {
  ...delivery,
  notificationOutbox: {
    ...outbox,
    correlationId: 'corr-001',
    originRequestId: 'req-origin',
  },
};

function createService(options?: {
  outboxEvents?: unknown[];
  pendingDeliveries?: unknown[];
  pendingReceipts?: unknown[];
  devices?: (typeof device)[];
}) {
  const pendingDeliveryRecords: unknown[] = [
    ...(options?.pendingDeliveries ?? []),
  ];
  const registeredDevices = options?.devices ?? [device];
  const notificationOutbox = {
    findMany: vi.fn().mockResolvedValue(options?.outboxEvents ?? []),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    update: vi.fn().mockResolvedValue({}),
  };
  const notificationDelivery = {
    findMany: vi
      .fn()
      .mockImplementation(async (args: { where: { status: string } }) => {
        if (args.where.status === 'pending') {
          return pendingDeliveryRecords;
        }
        if (args.where.status === 'ticketed') {
          return options?.pendingReceipts ?? [];
        }
        return [];
      }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    update: vi.fn().mockResolvedValue({}),
    createMany: vi.fn().mockImplementation(async ({ data }) => {
      pendingDeliveryRecords.push(
        ...data.map(
          (item: {
            notificationOutboxId: string;
            devicePushTokenId: string;
            expoPushToken: string;
          }) => ({
            ...delivery,
            ...item,
            notificationOutbox: outbox,
            devicePushToken: registeredDevices.find(
              (registeredDevice) =>
                registeredDevice.id === item.devicePushTokenId,
            ),
          }),
        ),
      );
      return { count: data.length };
    }),
  };
  const devicePushToken = {
    findMany: vi.fn().mockResolvedValue(registeredDevices),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const prismaTransaction = {
    notificationDelivery,
    devicePushToken,
  };
  const prisma = {
    notificationOutbox,
    notificationDelivery,
    devicePushToken,
    $transaction: vi.fn(
      (callback: (transaction: typeof prismaTransaction) => Promise<unknown>) =>
        callback(prismaTransaction),
    ),
  } as unknown as PrismaService;
  const send = vi.fn().mockResolvedValue([{ status: 'ok', id: 'ticket-1' }]);
  const getReceipts = vi
    .fn()
    .mockResolvedValue({ 'ticket-1': { status: 'ok' } });
  const expoPushClient = {
    send,
    getReceipts,
  } as unknown as ExpoPushClient;
  const service = new NotificationDeliveryService(prisma, expoPushClient);
  return {
    service,
    expoPushClient,
    send,
    getReceipts,
    notificationOutbox,
    notificationDelivery,
    devicePushToken,
    prismaTransaction,
  };
}

describe('NotificationDeliveryService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns controlled Expo HTTP error codes only for valid status values', () => {
    expect(safeErrorCode(new ExpoPushHttpError(503))).toBe('expo_http_503');
    expect(safeErrorCode(new ExpoPushHttpError(99))).toBe(
      'notification_delivery_error',
    );
    expect(safeErrorCode(new ExpoPushHttpError(600))).toBe(
      'notification_delivery_error',
    );
    expect(safeErrorCode(new ExpoPushHttpError(503.5))).toBe(
      'notification_delivery_error',
    );
  });

  it('normalizes provider error strings to an allowlist', () => {
    expect(
      normalizeExpoErrorCode('DeviceNotRegistered', 'expo_ticket_error'),
    ).toBe('expo_device_not_registered');
    expect(
      normalizeExpoErrorCode('MessageRateExceeded', 'expo_receipt_error'),
    ).toBe('expo_message_rate_exceeded');
    expect(
      normalizeExpoErrorCode('synthetic-provider-secret', 'expo_receipt_error'),
    ).toBe('expo_receipt_error');
  });

  it('includes persisted correlation metadata in outbox fan-out failure diagnostics', async () => {
    const errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const event = {
      id: outbox.id,
      userId: outbox.userId,
      payload,
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      attempts: 0,
    };
    const { service, devicePushToken, notificationOutbox } = createService({
      outboxEvents: [event],
    });
    devicePushToken.findMany.mockRejectedValueOnce(
      new Error('synthetic internal failure'),
    );

    await service.processPendingNotifications();

    expect(notificationOutbox.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: outbox.id },
        data: expect.objectContaining({
          lastError: 'notification_delivery_error',
        }),
      }),
    );
    expect(errorLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.outbox.fanout.failed',
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: outbox.id,
        errorCode: 'notification_delivery_error',
      }),
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
      'synthetic internal failure',
    );
  });

  it('fans out to every active device and sends the versioned payload', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const event = {
      id: outbox.id,
      userId: outbox.userId,
      payload,
      correlationId: null,
      originRequestId: null,
      attempts: 0,
    };
    const { service, send, notificationOutbox, notificationDelivery } =
      createService({
        outboxEvents: [event],
        devices: [
          device,
          {
            ...device,
            id: 'device-2',
            expoPushToken: 'ExponentPushToken[second-device]',
          },
        ],
      });

    await service.processPendingNotifications();

    expect(notificationDelivery.createMany).toHaveBeenCalledWith({
      data: [
        {
          notificationOutboxId: outbox.id,
          devicePushTokenId: device.id,
          expoPushToken: device.expoPushToken,
        },
        {
          notificationOutboxId: outbox.id,
          devicePushTokenId: 'device-2',
          expoPushToken: 'ExponentPushToken[second-device]',
        },
      ],
      skipDuplicates: true,
    });
    expect(notificationOutbox.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: outbox.id },
        data: expect.objectContaining({
          status: 'processed',
          processedAt: expect.any(Date),
        }),
      }),
    );
    expect(send).toHaveBeenCalledWith([
      {
        to: device.expoPushToken,
        title: payload.title,
        body: payload.message,
        sound: 'default',
        channelId: 'default',
        data: { ...payload, recipientUserId: 'user-1' },
      },
      {
        to: 'ExponentPushToken[second-device]',
        title: payload.title,
        body: payload.message,
        sound: 'default',
        channelId: 'default',
        data: { ...payload, recipientUserId: 'user-1' },
      },
    ]);
  });

  it('skips a delivery when the device has since been assigned to another user', async () => {
    const infoLog = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const reassignedDelivery = {
      ...correlatedDelivery,
      devicePushToken: { ...device, userId: 'user-2' },
    };
    const { service, send, notificationDelivery } = createService({
      pendingDeliveries: [reassignedDelivery],
    });

    await service.processPendingNotifications();

    expect(send).not.toHaveBeenCalled();
    expect(notificationDelivery.update).toHaveBeenCalledWith({
      where: { id: delivery.id },
      data: { status: 'skipped', lockedUntil: null },
    });
    expect(infoLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.delivery.skipped',
        reason: 'device_reassigned',
        correlationId: 'corr-001',
      }),
    );
    expect(infoLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      notificationDelivery.update.mock.invocationCallOrder[0],
    );
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('processes legacy pending deliveries without correlation metadata', async () => {
    const infoLog = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const { service, send, notificationDelivery } = createService({
      pendingDeliveries: [delivery],
    });

    await service.processPendingNotifications();
    expect(send).toHaveBeenCalledOnce();
    expect(delivery.notificationOutbox.correlationId).toBeNull();
    expect(delivery.notificationOutbox.originRequestId).toBeNull();
    const accepted = infoLog.mock.calls
      .map(([record]) => record as Record<string, unknown>)
      .find((record) => record.event === 'notification.delivery.accepted');
    expect(accepted).toBeDefined();
    expect(accepted).not.toHaveProperty('correlationId');
    expect(accepted).not.toHaveProperty('originRequestId');

    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'ticketed',
          ticketId: 'ticket-1',
          receiptAttempts: 0,
        }),
      }),
    );
  });

  it('reuses one correlated attempt ID for delivery start and provider acceptance', async () => {
    const infoLog = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const { service, notificationDelivery } = createService({
      pendingDeliveries: [correlatedDelivery],
    });

    await service.processPendingNotifications();

    const records = infoLog.mock.calls.map(
      ([record]) => record as Record<string, unknown>,
    );
    const started = records.find(
      (record) => record.event === 'notification.delivery.started',
    );
    const accepted = records.find(
      (record) => record.event === 'notification.delivery.accepted',
    );
    expect(started).toMatchObject({
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      outboxEventId: outbox.id,
      deliveryRecordId: delivery.id,
      attemptNumber: 1,
      attemptId: expect.any(String),
    });
    expect(infoLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      notificationDelivery.updateMany.mock.invocationCallOrder[0],
    );
    expect(accepted).toMatchObject({
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      attemptNumber: 1,
      attemptId: started?.attemptId,
      durationMs: expect.any(Number),
    });
    expect(infoLog.mock.invocationCallOrder[1]).toBeGreaterThan(
      notificationDelivery.update.mock.invocationCallOrder[0],
    );
  });

  it('does not log provider acceptance when the state update fails', async () => {
    const infoLog = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const { service, notificationDelivery } = createService({
      pendingDeliveries: [correlatedDelivery],
    });
    notificationDelivery.update.mockRejectedValueOnce(
      new Error('synthetic persistence failure'),
    );

    await expect(service.processPendingNotifications()).rejects.toThrow(
      'synthetic persistence failure',
    );
    expect(
      infoLog.mock.calls.some(
        ([record]) =>
          (record as Record<string, unknown>).event ===
          'notification.delivery.accepted',
      ),
    ).toBe(false);
  });

  it('confirms receipts with their persisted correlation and attempt metadata', async () => {
    const infoLog = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const { service, getReceipts, notificationDelivery } = createService({
      pendingReceipts: [correlatedDelivery],
    });
    getReceipts.mockResolvedValue({
      'ticket-1': { status: 'ok' },
    });

    await service.processPendingNotifications();

    expect(getReceipts).toHaveBeenCalledWith(['ticket-1']);
    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'receipt_confirmed',
          receiptAttempts: 1,
        }),
      }),
    );
    expect(notificationDelivery.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'ticketed' }),
        include: { notificationOutbox: true },
      }),
    );
    expect(infoLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.receipt.confirmed',
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: outbox.id,
        deliveryRecordId: delivery.id,
        attemptNumber: delivery.receiptAttempts + 1,
        attemptId: expect.any(String),
      }),
    );
    expect(infoLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      notificationDelivery.update.mock.invocationCallOrder[0],
    );
  });

  it('deactivates an invalid device token returned in an Expo ticket', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const { service, send, devicePushToken, notificationDelivery } =
      createService({ pendingDeliveries: [correlatedDelivery] });
    send.mockResolvedValue([
      {
        status: 'error',
        details: { error: 'DeviceNotRegistered' },
      },
    ]);

    await service.processPendingNotifications();

    expect(devicePushToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: device.id,
          expoPushToken: device.expoPushToken,
          isActive: true,
        },
        data: expect.objectContaining({
          userId: null,
          isActive: false,
          revocationSecretHash: expect.any(String),
        }),
      }),
    );
    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'failed',
          lastError: 'expo_device_not_registered',
        }),
      }),
    );
    expect(warnLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.delivery.failed',
        errorCode: 'expo_device_not_registered',
        correlationId: 'corr-001',
      }),
    );
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('deactivates a device when the Expo receipt reports it is no longer registered', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const errorLog = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const { service, getReceipts, devicePushToken, notificationDelivery } =
      createService({
        pendingReceipts: [correlatedDelivery],
      });
    getReceipts.mockResolvedValue({
      'ticket-1': {
        status: 'error',
        details: { error: 'DeviceNotRegistered' },
      },
    });

    await service.processPendingNotifications();

    expect(devicePushToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: device.id,
          expoPushToken: device.expoPushToken,
          isActive: true,
        },
      }),
    );
    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'failed',
          lastError: 'expo_device_not_registered',
        }),
      }),
    );
    expect(warnLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.receipt.failed',
        errorCode: 'expo_device_not_registered',
        correlationId: 'corr-001',
      }),
    );
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('retries receipts with a unique correlated attempt ID', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const { service, getReceipts, notificationDelivery } = createService({
      pendingReceipts: [correlatedDelivery],
    });
    getReceipts.mockResolvedValue({});

    await service.processPendingNotifications();

    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'ticketed',
          receiptAttempts: 1,
          lastError: 'receipt_not_ready',
        }),
      }),
    );
    expect(warnLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.receipt.retry',
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: outbox.id,
        deliveryRecordId: delivery.id,
        attemptNumber: 1,
        attemptId: expect.any(String),
        errorCode: 'receipt_not_ready',
      }),
    );
    expect(warnLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      notificationDelivery.update.mock.invocationCallOrder[0],
    );
  });

  it('retries transient Expo request failures with bounded attempts', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const { service, send, notificationDelivery } = createService({
      pendingDeliveries: [{ ...correlatedDelivery, sendAttempts: 1 }],
    });
    send.mockRejectedValue(new Error('network down'));

    await service.processPendingNotifications();

    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: 'pending',
          sendAttempts: 2,
          lastError: 'notification_delivery_error',
          nextAttemptAt: expect.any(Date),
          lockedUntil: null,
        }),
      }),
    );
    expect(warnLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.delivery.retry',
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        attemptNumber: 2,
        attemptId: expect.any(String),
        errorCode: 'notification_delivery_error',
      }),
    );
    expect(warnLog.mock.invocationCallOrder[0]).toBeGreaterThan(
      notificationDelivery.update.mock.invocationCallOrder[0],
    );
  });

  it('normalizes arbitrary ticket error strings before persistence or logging', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const { service, send, notificationDelivery } = createService({
      pendingDeliveries: [correlatedDelivery],
    });
    const providerSecret = 'synthetic-provider-secret';
    send.mockResolvedValue([
      {
        status: 'error',
        details: { error: providerSecret },
      },
    ]);
    await service.processPendingNotifications();

    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({ lastError: 'expo_ticket_error' }),
      }),
    );
    const logText = JSON.stringify(warnLog.mock.calls);
    expect(logText).toContain('expo_ticket_error');
    expect(logText).not.toContain(providerSecret);
  });

  it('normalizes arbitrary receipt error strings before persistence or logging', async () => {
    const warnLog = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    const { service, getReceipts, notificationDelivery } = createService({
      pendingReceipts: [correlatedDelivery],
    });
    const providerSecret = 'synthetic-receipt-error-secret';
    getReceipts.mockResolvedValue({
      'ticket-1': {
        status: 'error',
        details: { error: providerSecret },
      },
    });

    await service.processPendingNotifications();

    expect(notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({ lastError: 'expo_receipt_error' }),
      }),
    );
    expect(warnLog).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'notification.receipt.failed',
        errorCode: 'expo_receipt_error',
      }),
    );
    expect(JSON.stringify(warnLog.mock.calls)).not.toContain(providerSecret);
  });

  it('removes registrations inactive for 60 days and retains redacted delivery history', async () => {
    const { service, devicePushToken, notificationDelivery } = createService();
    const now = new Date('2026-12-06T12:00:00.000Z');
    const staleBefore = new Date(now.getTime() - 60 * 24 * 60 * 60_000);
    devicePushToken.findMany.mockResolvedValue([{ id: 'stale-device' }]);

    await expect(service.cleanupStaleDeviceRegistrations(now)).resolves.toBe(1);

    expect(devicePushToken.findMany).toHaveBeenNthCalledWith(1, {
      where: { lastSeenAt: { lt: staleBefore } },
      select: { id: true },
      take: 500,
    });
    expect(notificationDelivery.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        devicePushTokenId: { in: ['stale-device'] },
        status: { in: ['pending', 'ticketed'] },
      },
      data: {
        status: 'skipped',
        lockedUntil: null,
        lastError: 'stale_device_registration',
      },
    });
    expect(notificationDelivery.updateMany).toHaveBeenNthCalledWith(2, {
      where: { devicePushTokenId: { in: ['stale-device'] } },
      data: { expoPushToken: '[redacted]' },
    });
    expect(devicePushToken.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['stale-device'] },
        lastSeenAt: { lt: staleBefore },
      },
    });
  });
});
