import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { NotificationDelivery, Prisma } from '@prisma/client';
import {
  createDevicePushSecret,
  hashDevicePushSecret,
} from './device-push-token-secret.js';
import { ExpoPushClient, ExpoPushHttpError } from './expo-push-client.js';
import type { ExpoPushMessage } from './expo-push-client.js';
import {
  notificationPayloadSchema,
  type NotificationPayload,
} from './notification-payload.js';
import type { NotificationErrorCode } from '../common/correlation/correlation.js';
import { PrismaService } from '../prisma/prisma.service.js';

const WORKER_INTERVAL_MS = 5_000;
const LOCK_LEASE_MS = 2 * 60_000;
const OUTBOX_BATCH_SIZE = 25;
const PUSH_BATCH_SIZE = 100;
const MAX_OUTBOX_ATTEMPTS = 5;
const MAX_SEND_ATTEMPTS = 5;
const MAX_RECEIPT_ATTEMPTS = 10;
const RECEIPT_INITIAL_DELAY_MS = 15 * 60_000;
const RETRY_BASE_DELAY_MS = 5_000;
const RETRY_MAX_DELAY_MS = 30 * 60_000;
const REGISTRATION_CLEANUP_INTERVAL_MS = 24 * 60 * 60_000;
const STALE_REGISTRATION_AGE_MS = 60 * 24 * 60 * 60_000;
const REGISTRATION_CLEANUP_BATCH_SIZE = 500;
const REDACTED_PUSH_TOKEN = '[redacted]';

type DeliveryWithRelations = Prisma.NotificationDeliveryGetPayload<{
  include: { notificationOutbox: true; devicePushToken: true };
}>;

function retryDelay(attempt: number, base = RETRY_BASE_DELAY_MS): number {
  return Math.min(RETRY_MAX_DELAY_MS, base * 2 ** Math.max(0, attempt - 1));
}

export function safeErrorCode(error: unknown): NotificationErrorCode {
  if (error instanceof ExpoPushHttpError) {
    if (
      Number.isInteger(error.status) &&
      error.status >= 100 &&
      error.status <= 599
    ) {
      return `expo_http_${error.status}`;
    }
    return 'notification_delivery_error';
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return 'expo_request_timeout';
  }
  if (error instanceof Error && error.name === 'ZodError') {
    return 'invalid_expo_response';
  }
  return 'notification_delivery_error';
}

function isRetryableExpoHttpError(error: unknown): boolean {
  return (
    !(error instanceof ExpoPushHttpError) ||
    error.status === 408 ||
    error.status === 429 ||
    error.status >= 500
  );
}

@Injectable()
export class NotificationDeliveryService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private registrationCleanupTimer: ReturnType<typeof setInterval> | null = null;
  private processing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly expoPushClient: ExpoPushClient,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.processPendingNotifications().catch(() => {
        this.logger.error(
          { operation: 'notification_delivery_queue' },
          'Could not process the notification delivery queue.',
        );
      });
    }, WORKER_INTERVAL_MS);
    this.timer.unref?.();
    this.registrationCleanupTimer = setInterval(() => {
      void this.cleanupStaleDeviceRegistrations().catch(() => {
        this.logger.error(
          { operation: 'push_registration_cleanup' },
          'Could not clean up stale push-device registrations.',
        );
      });
    }, REGISTRATION_CLEANUP_INTERVAL_MS);
    this.registrationCleanupTimer.unref?.();
    void this.processPendingNotifications().catch(() => {
      this.logger.error(
        { operation: 'notification_delivery_queue' },
        'Could not process the notification delivery queue.',
      );
    });
    void this.cleanupStaleDeviceRegistrations().catch(() => {
      this.logger.error(
        { operation: 'push_registration_cleanup' },
        'Could not clean up stale push-device registrations.',
      );
    });
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.registrationCleanupTimer) {
      clearInterval(this.registrationCleanupTimer);
      this.registrationCleanupTimer = null;
    }
  }

  async cleanupStaleDeviceRegistrations(
    now = new Date(),
  ): Promise<number> {
    const staleBefore = new Date(now.getTime() - STALE_REGISTRATION_AGE_MS);
    const candidates = await this.prisma.devicePushToken.findMany({
      where: { lastSeenAt: { lt: staleBefore } },
      select: { id: true },
      take: REGISTRATION_CLEANUP_BATCH_SIZE,
    });
    if (candidates.length === 0) return 0;

    return this.prisma.$transaction(async (transaction) => {
      const staleRegistrations = await transaction.devicePushToken.findMany({
        where: {
          id: { in: candidates.map((registration) => registration.id) },
          lastSeenAt: { lt: staleBefore },
        },
        select: { id: true },
      });
      const ids = staleRegistrations.map((registration) => registration.id);
      if (ids.length === 0) return 0;

      await transaction.notificationDelivery.updateMany({
        where: {
          devicePushTokenId: { in: ids },
          status: { in: ['pending', 'ticketed'] },
        },
        data: {
          status: 'skipped',
          lockedUntil: null,
          lastError: 'stale_device_registration',
        },
      });
      await transaction.notificationDelivery.updateMany({
        where: { devicePushTokenId: { in: ids } },
        data: { expoPushToken: REDACTED_PUSH_TOKEN },
      });
      const deleted = await transaction.devicePushToken.deleteMany({
        where: {
          id: { in: ids },
          lastSeenAt: { lt: staleBefore },
        },
      });
      return deleted.count;
    });
  }

  async processPendingNotifications(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      await this.dispatchPendingEvents();
      await this.sendPendingDeliveries();
      await this.processPendingReceipts();
    } finally {
      this.processing = false;
    }
  }

  private async dispatchPendingEvents(): Promise<void> {
    const now = new Date();
    const candidates = await this.prisma.notificationOutbox.findMany({
      where: {
        status: 'pending',
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: OUTBOX_BATCH_SIZE,
    });

    for (const event of candidates) {
      const claimed = await this.prisma.notificationOutbox.updateMany({
        where: {
          id: event.id,
          status: 'pending',
          nextAttemptAt: { lte: now },
          OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
        },
        data: { lockedUntil: new Date(Date.now() + LOCK_LEASE_MS) },
      });
      if (claimed.count !== 1) continue;

      try {
        const devices = await this.prisma.devicePushToken.findMany({
          where: { userId: event.userId, isActive: true },
          select: { id: true, expoPushToken: true },
        });
        if (devices.length > 0) {
          await this.prisma.notificationDelivery.createMany({
            data: devices.map((device) => ({
              notificationOutboxId: event.id,
              devicePushTokenId: device.id,
              expoPushToken: device.expoPushToken,
            })),
            skipDuplicates: true,
          });
        }
        await this.prisma.notificationOutbox.update({
          where: { id: event.id },
          data: {
            status: 'processed',
            processedAt: new Date(),
            lockedUntil: null,
            lastError: null,
          },
        });
      } catch (error) {
        const attempts = event.attempts + 1;
        await this.prisma.notificationOutbox.update({
          where: { id: event.id },
          data: {
            status: attempts >= MAX_OUTBOX_ATTEMPTS ? 'failed' : 'pending',
            attempts,
            nextAttemptAt: new Date(Date.now() + retryDelay(attempts)),
            lockedUntil: null,
            lastError: safeErrorCode(error),
          },
        });
        this.logger.error(
          {
            operation: 'notification_event_fanout',
            eventId: event.id,
            errorCode: safeErrorCode(error),
          },
          'Could not fan out notification event.',
        );
      }
    }
  }

  private async sendPendingDeliveries(): Promise<void> {
    const now = new Date();
    const candidates = await this.prisma.notificationDelivery.findMany({
      where: {
        status: 'pending',
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      include: {
        notificationOutbox: true,
        devicePushToken: true,
      },
      orderBy: { createdAt: 'asc' },
      take: PUSH_BATCH_SIZE,
    });
    const batch: {
      delivery: (typeof candidates)[number];
      payload: NotificationPayload;
    }[] = [];

    for (const delivery of candidates) {
      const claimed = await this.prisma.notificationDelivery.updateMany({
        where: {
          id: delivery.id,
          status: 'pending',
          nextAttemptAt: { lte: now },
          OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
        },
        data: { lockedUntil: new Date(Date.now() + LOCK_LEASE_MS) },
      });
      if (claimed.count !== 1) continue;

      const device = delivery.devicePushToken;
      if (
        !device ||
        !device.isActive ||
        device.userId !== delivery.notificationOutbox.userId ||
        device.expoPushToken !== delivery.expoPushToken
      ) {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: { status: 'skipped', lockedUntil: null },
        });
        continue;
      }

      const parsed = notificationPayloadSchema.safeParse(
        delivery.notificationOutbox.payload,
      );
      if (!parsed.success) {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            lockedUntil: null,
            lastError: 'invalid_notification_payload',
          },
        });
        continue;
      }
      batch.push({ delivery, payload: parsed.data });
    }

    for (let offset = 0; offset < batch.length; offset += PUSH_BATCH_SIZE) {
      await this.sendBatch(batch.slice(offset, offset + PUSH_BATCH_SIZE));
    }
  }

  private async sendBatch(
    batch: {
      delivery: DeliveryWithRelations;
      payload: NotificationPayload;
    }[],
  ): Promise<void> {
    const messages: ExpoPushMessage[] = batch.map(({ delivery, payload }) => ({
      to: delivery.expoPushToken,
      title: payload.title,
      body: payload.message,
      sound: 'default',
      channelId: 'default',
      data: {
        ...payload,
        recipientUserId: delivery.notificationOutbox.userId,
      },
    }));

    let tickets;
    try {
      tickets = await this.expoPushClient.send(messages);
    } catch (error) {
      const code = safeErrorCode(error);
      for (const { delivery } of batch) {
        if (isRetryableExpoHttpError(error)) {
          await this.retrySend(delivery, code);
        } else {
          await this.prisma.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: 'failed',
              sendAttempts: delivery.sendAttempts + 1,
              lockedUntil: null,
              lastError: code,
            },
          });
        }
      }
      this.logger.error(`Expo push batch failed (${code}).`);
      return;
    }

    for (const [index, { delivery }] of batch.entries()) {
      const ticket = tickets[index];
      if (!ticket) {
        await this.retrySend(delivery, 'missing_expo_ticket');
        continue;
      }
      if (ticket.status === 'ok') {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'ticketed',
            ticketId: ticket.id,
            sendAttempts: delivery.sendAttempts + 1,
            receiptAttempts: 0,
            nextAttemptAt: new Date(Date.now() + RECEIPT_INITIAL_DELAY_MS),
            lockedUntil: null,
            lastError: null,
          },
        });
        continue;
      }

      const code = ticket.details?.error ?? 'expo_ticket_error';
      if (code === 'DeviceNotRegistered') {
        await this.deactivateInvalidToken(delivery);
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            sendAttempts: delivery.sendAttempts + 1,
            lockedUntil: null,
            lastError: code,
          },
        });
      } else if (code === 'MessageRateExceeded') {
        await this.retrySend(delivery, code);
      } else {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            sendAttempts: delivery.sendAttempts + 1,
            lockedUntil: null,
            lastError: code,
          },
        });
      }
    }
  }

  private async retrySend(
    delivery: Pick<NotificationDelivery, 'id' | 'sendAttempts'>,
    errorCode: string,
  ): Promise<void> {
    const attempts = delivery.sendAttempts + 1;
    await this.prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: attempts >= MAX_SEND_ATTEMPTS ? 'failed' : 'pending',
        ticketId: null,
        sendAttempts: attempts,
        nextAttemptAt: new Date(Date.now() + retryDelay(attempts)),
        lockedUntil: null,
        lastError: errorCode,
      },
    });
  }

  private async processPendingReceipts(): Promise<void> {
    const now = new Date();
    const candidates = await this.prisma.notificationDelivery.findMany({
      where: {
        status: 'ticketed',
        ticketId: { not: null },
        nextAttemptAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      orderBy: { nextAttemptAt: 'asc' },
      take: PUSH_BATCH_SIZE,
    });
    const batch: NotificationDelivery[] = [];
    for (const delivery of candidates) {
      const claimed = await this.prisma.notificationDelivery.updateMany({
        where: {
          id: delivery.id,
          status: 'ticketed',
          ticketId: delivery.ticketId,
          nextAttemptAt: { lte: now },
          OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
        },
        data: { lockedUntil: new Date(Date.now() + LOCK_LEASE_MS) },
      });
      if (claimed.count === 1 && delivery.ticketId) {
        batch.push(delivery);
      }
    }
    if (batch.length === 0) return;

    let receipts;
    try {
      const ticketIds = batch
        .map((delivery) => delivery.ticketId)
        .filter((ticketId): ticketId is string => ticketId !== null);
      receipts = await this.expoPushClient.getReceipts(ticketIds);
    } catch (error) {
      const code = safeErrorCode(error);
      for (const delivery of batch) {
        await this.retryReceipt(delivery, code);
      }
      this.logger.error(`Expo receipt batch failed (${code}).`);
      return;
    }

    for (const delivery of batch) {
      const ticketId = delivery.ticketId;
      if (!ticketId) continue;
      const receipt = receipts[ticketId];
      if (!receipt) {
        await this.retryReceipt(delivery, 'receipt_not_ready');
        continue;
      }
      if (receipt.status === 'ok') {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'receipt_confirmed',
            receiptAttempts: delivery.receiptAttempts + 1,
            lockedUntil: null,
            lastError: null,
          },
        });
        continue;
      }

      const code = receipt.details?.error ?? 'expo_receipt_error';
      if (code === 'DeviceNotRegistered') {
        await this.deactivateInvalidToken(delivery);
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            receiptAttempts: delivery.receiptAttempts + 1,
            lockedUntil: null,
            lastError: code,
          },
        });
      } else if (code === 'MessageRateExceeded') {
        await this.retrySend(delivery, code);
      } else {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            receiptAttempts: delivery.receiptAttempts + 1,
            lockedUntil: null,
            lastError: code,
          },
        });
      }
    }
  }

  private async retryReceipt(
    delivery: Pick<NotificationDelivery, 'id' | 'receiptAttempts'>,
    errorCode: string,
  ): Promise<void> {
    const attempts = delivery.receiptAttempts + 1;
    await this.prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: attempts >= MAX_RECEIPT_ATTEMPTS ? 'failed' : 'ticketed',
        receiptAttempts: attempts,
        nextAttemptAt: new Date(
          Date.now() + retryDelay(attempts, RECEIPT_INITIAL_DELAY_MS),
        ),
        lockedUntil: null,
        lastError: errorCode,
      },
    });
  }

  private async deactivateInvalidToken(delivery: {
    devicePushTokenId: string | null;
    expoPushToken: string;
  }): Promise<void> {
    if (!delivery.devicePushTokenId) return;
    await this.prisma.devicePushToken.updateMany({
      where: {
        id: delivery.devicePushTokenId,
        expoPushToken: delivery.expoPushToken,
        isActive: true,
      },
      data: {
        userId: null,
        isActive: false,
        revocationSecretHash: hashDevicePushSecret(createDevicePushSecret()),
      },
    });
  }
}
