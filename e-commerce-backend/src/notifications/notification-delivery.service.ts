import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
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
import {
  CORRELATION_EVENT_NAMES,
  createWorkerAttemptMetadata,
  serializeCorrelationEvent,
} from '../common/correlation/correlation.js';
import type {
  NotificationErrorCode,
  WorkerAttemptMetadata,
  WorkerCorrelationContext,
} from '../common/correlation/correlation.js';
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
type DeliveryWithOutbox = Prisma.NotificationDeliveryGetPayload<{
  include: { notificationOutbox: true };
}>;
type DeliveryWithCorrelation = Pick<
  DeliveryWithRelations,
  'id' | 'notificationOutboxId' | 'notificationOutbox'
>;

function retryDelay(attempt: number, base = RETRY_BASE_DELAY_MS): number {
  return Math.min(RETRY_MAX_DELAY_MS, base * 2 ** Math.max(0, attempt - 1));
}

function correlationContext(outbox: {
  correlationId: string | null;
  originRequestId: string | null;
}): WorkerCorrelationContext {
  return {
    ...(outbox.correlationId === null
      ? {}
      : { correlationId: outbox.correlationId }),
    ...(outbox.originRequestId === null
      ? {}
      : { originRequestId: outbox.originRequestId }),
  };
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

export function normalizeExpoErrorCode(
  value: unknown,
  fallback: 'expo_ticket_error' | 'expo_receipt_error',
): NotificationErrorCode {
  switch (value) {
    case 'DeviceNotRegistered':
      return 'expo_device_not_registered';
    case 'MessageRateExceeded':
      return 'expo_message_rate_exceeded';
    case 'InvalidCredentials':
      return 'expo_invalid_credentials';
    case 'MessageTooBig':
      return 'expo_message_too_big';
    case 'MismatchSenderId':
      return 'expo_mismatch_sender_id';
    default:
      return fallback;
  }
}

function shouldLogFailureAsError(errorCode: NotificationErrorCode): boolean {
  const httpStatus = /^expo_http_(\d{3})$/.exec(errorCode)?.[1];
  return (
    errorCode === 'expo_request_timeout' ||
    errorCode === 'invalid_expo_response' ||
    errorCode === 'notification_delivery_error' ||
    errorCode === 'expo_invalid_credentials' ||
    errorCode === 'expo_mismatch_sender_id' ||
    (httpStatus !== undefined && Number(httpStatus) >= 500)
  );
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
  private registrationCleanupTimer: ReturnType<typeof setInterval> | null =
    null;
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

  async cleanupStaleDeviceRegistrations(now = new Date()): Promise<number> {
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
        const errorCode = safeErrorCode(error);
        await this.prisma.notificationOutbox.update({
          where: { id: event.id },
          data: {
            status: attempts >= MAX_OUTBOX_ATTEMPTS ? 'failed' : 'pending',
            attempts,
            nextAttemptAt: new Date(Date.now() + retryDelay(attempts)),
            lockedUntil: null,
            lastError: errorCode,
          },
        });
        this.logger.error(
          serializeCorrelationEvent({
            event: CORRELATION_EVENT_NAMES.notificationOutboxFanoutFailed,
            ...correlationContext(event),
            outboxEventId: event.id,
            errorCode,
          }),
        );
      }
    }
  }

  // TODO: Fence delivery and receipt writes so expired workers cannot overwrite reclaimed work.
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
      delivery: DeliveryWithRelations;
      payload: NotificationPayload;
      attempt: WorkerAttemptMetadata;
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

      const attempt = createWorkerAttemptMetadata(delivery.sendAttempts + 1);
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
        const reason = !device
          ? 'device_missing'
          : !device.isActive
            ? 'device_inactive'
            : device.userId !== delivery.notificationOutbox.userId
              ? 'device_reassigned'
              : 'token_changed';
        this.logger.log(
          serializeCorrelationEvent({
            event: CORRELATION_EVENT_NAMES.notificationDeliverySkipped,
            ...correlationContext(delivery.notificationOutbox),
            outboxEventId: delivery.notificationOutboxId,
            deliveryRecordId: delivery.id,
            ...attempt,
            reason,
          }),
        );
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
        this.logDeliveryFailure(
          delivery,
          attempt,
          'invalid_notification_payload',
        );
        continue;
      }
      batch.push({ delivery, payload: parsed.data, attempt });
    }

    for (let offset = 0; offset < batch.length; offset += PUSH_BATCH_SIZE) {
      await this.sendBatch(batch.slice(offset, offset + PUSH_BATCH_SIZE));
    }
  }

  private async sendBatch(
    batch: {
      delivery: DeliveryWithRelations;
      payload: NotificationPayload;
      attempt: WorkerAttemptMetadata;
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

    const startedAt = Date.now();
    for (const { delivery, attempt } of batch) {
      this.logger.log(
        serializeCorrelationEvent({
          event: CORRELATION_EVENT_NAMES.notificationDeliveryStarted,
          ...correlationContext(delivery.notificationOutbox),
          outboxEventId: delivery.notificationOutboxId,
          deliveryRecordId: delivery.id,
          ...attempt,
        }),
      );
    }

    let tickets;
    try {
      tickets = await this.expoPushClient.send(messages);
    } catch (error) {
      const errorCode = safeErrorCode(error);
      for (const { delivery, attempt } of batch) {
        if (isRetryableExpoHttpError(error)) {
          await this.retrySend(delivery, attempt, errorCode);
        } else {
          await this.prisma.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: 'failed',
              sendAttempts: attempt.attemptNumber,
              lockedUntil: null,
              lastError: errorCode,
            },
          });
          this.logDeliveryFailure(delivery, attempt, errorCode);
        }
      }
      return;
    }

    for (const [index, { delivery, attempt }] of batch.entries()) {
      const ticket = tickets[index];
      if (!ticket) {
        await this.retrySend(delivery, attempt, 'invalid_expo_response');
        continue;
      }
      if (ticket.status === 'ok') {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'ticketed',
            ticketId: ticket.id,
            sendAttempts: attempt.attemptNumber,
            receiptAttempts: 0,
            nextAttemptAt: new Date(Date.now() + RECEIPT_INITIAL_DELAY_MS),
            lockedUntil: null,
            lastError: null,
          },
        });
        this.logger.log(
          serializeCorrelationEvent({
            event: CORRELATION_EVENT_NAMES.notificationDeliveryAccepted,
            ...correlationContext(delivery.notificationOutbox),
            outboxEventId: delivery.notificationOutboxId,
            deliveryRecordId: delivery.id,
            ...attempt,
            durationMs: Date.now() - startedAt,
          }),
        );
        continue;
      }

      const errorCode = normalizeExpoErrorCode(
        ticket.details?.error,
        'expo_ticket_error',
      );
      if (errorCode === 'expo_device_not_registered') {
        await this.deactivateInvalidToken(delivery);
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            sendAttempts: attempt.attemptNumber,
            lockedUntil: null,
            lastError: errorCode,
          },
        });
        this.logDeliveryFailure(delivery, attempt, errorCode);
      } else if (errorCode === 'expo_message_rate_exceeded') {
        await this.retrySend(delivery, attempt, errorCode);
      } else {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            sendAttempts: attempt.attemptNumber,
            lockedUntil: null,
            lastError: errorCode,
          },
        });
        this.logDeliveryFailure(delivery, attempt, errorCode);
      }
    }
  }

  private async retrySend(
    delivery: DeliveryWithRelations,
    attempt: WorkerAttemptMetadata,
    errorCode: NotificationErrorCode,
  ): Promise<void> {
    const attempts = attempt.attemptNumber;
    const failed = attempts >= MAX_SEND_ATTEMPTS;
    await this.prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: failed ? 'failed' : 'pending',
        ticketId: null,
        sendAttempts: attempts,
        nextAttemptAt: new Date(Date.now() + retryDelay(attempts)),
        lockedUntil: null,
        lastError: errorCode,
      },
    });
    if (failed) {
      this.logDeliveryFailure(delivery, attempt, errorCode);
      return;
    }
    this.logger.warn(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.notificationDeliveryRetry,
        ...correlationContext(delivery.notificationOutbox),
        outboxEventId: delivery.notificationOutboxId,
        deliveryRecordId: delivery.id,
        ...attempt,
        errorCode,
      }),
    );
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
      include: { notificationOutbox: true },
    });
    const batch: {
      delivery: DeliveryWithOutbox;
      attempt: WorkerAttemptMetadata;
    }[] = [];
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
        batch.push({
          delivery,
          attempt: createWorkerAttemptMetadata(delivery.receiptAttempts + 1),
        });
      }
    }
    if (batch.length === 0) return;

    let receipts;
    try {
      const ticketIds = batch
        .map(({ delivery }) => delivery.ticketId)
        .filter((ticketId): ticketId is string => ticketId !== null);
      receipts = await this.expoPushClient.getReceipts(ticketIds);
    } catch (error) {
      const errorCode = safeErrorCode(error);
      for (const { delivery, attempt } of batch) {
        await this.retryReceipt(delivery, attempt, errorCode);
      }
      return;
    }

    for (const { delivery, attempt } of batch) {
      const ticketId = delivery.ticketId;
      if (!ticketId) continue;
      const receipt = receipts[ticketId];
      if (!receipt) {
        await this.retryReceipt(delivery, attempt, 'receipt_not_ready');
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
        this.logger.log(
          serializeCorrelationEvent({
            event: CORRELATION_EVENT_NAMES.notificationReceiptConfirmed,
            ...correlationContext(delivery.notificationOutbox),
            outboxEventId: delivery.notificationOutboxId,
            deliveryRecordId: delivery.id,
            ...attempt,
          }),
        );
        continue;
      }

      const errorCode = normalizeExpoErrorCode(
        receipt.details?.error,
        'expo_receipt_error',
      );
      if (errorCode === 'expo_device_not_registered') {
        await this.deactivateInvalidToken(delivery);
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            receiptAttempts: attempt.attemptNumber,
            lockedUntil: null,
            lastError: errorCode,
          },
        });
        this.logReceiptFailure(delivery, attempt, errorCode);
      } else if (errorCode === 'expo_message_rate_exceeded') {
        await this.retryReceipt(delivery, attempt, errorCode);
      } else {
        await this.prisma.notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: 'failed',
            receiptAttempts: attempt.attemptNumber,
            lockedUntil: null,
            lastError: errorCode,
          },
        });
        this.logReceiptFailure(delivery, attempt, errorCode);
      }
    }
  }

  private async retryReceipt(
    delivery: DeliveryWithOutbox,
    attempt: WorkerAttemptMetadata,
    errorCode: NotificationErrorCode,
  ): Promise<void> {
    const attempts = attempt.attemptNumber;
    const failed = attempts >= MAX_RECEIPT_ATTEMPTS;
    await this.prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: failed ? 'failed' : 'ticketed',
        receiptAttempts: attempts,
        nextAttemptAt: new Date(
          Date.now() + retryDelay(attempts, RECEIPT_INITIAL_DELAY_MS),
        ),
        lockedUntil: null,
        lastError: errorCode,
      },
    });
    if (failed) {
      this.logReceiptFailure(delivery, attempt, errorCode);
      return;
    }
    this.logger.warn(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.notificationReceiptRetry,
        ...correlationContext(delivery.notificationOutbox),
        outboxEventId: delivery.notificationOutboxId,
        deliveryRecordId: delivery.id,
        ...attempt,
        errorCode,
      }),
    );
  }

  private logDeliveryFailure(
    delivery: DeliveryWithCorrelation,
    attempt: WorkerAttemptMetadata,
    errorCode: NotificationErrorCode,
  ): void {
    const event = serializeCorrelationEvent({
      event: CORRELATION_EVENT_NAMES.notificationDeliveryFailed,
      ...correlationContext(delivery.notificationOutbox),
      outboxEventId: delivery.notificationOutboxId,
      deliveryRecordId: delivery.id,
      ...attempt,
      errorCode,
    });
    if (shouldLogFailureAsError(errorCode)) {
      this.logger.error(event);
    } else {
      this.logger.warn(event);
    }
  }

  private logReceiptFailure(
    delivery: DeliveryWithOutbox,
    attempt: WorkerAttemptMetadata,
    errorCode: NotificationErrorCode,
  ): void {
    const event = serializeCorrelationEvent({
      event: CORRELATION_EVENT_NAMES.notificationReceiptFailed,
      ...correlationContext(delivery.notificationOutbox),
      outboxEventId: delivery.notificationOutboxId,
      deliveryRecordId: delivery.id,
      ...attempt,
      errorCode,
    });
    if (shouldLogFailureAsError(errorCode)) {
      this.logger.error(event);
    } else {
      this.logger.warn(event);
    }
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
