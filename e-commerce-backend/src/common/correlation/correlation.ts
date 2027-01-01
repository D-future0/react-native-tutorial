import { randomUUID } from 'node:crypto';

export interface CorrelationContext {
  correlationId: string;
  requestId?: string;
  originRequestId?: string;
}

export interface WorkerAttemptMetadata {
  attemptId: string;
  attemptNumber: number;
}

export interface WorkerCorrelationContext {
  correlationId?: string;
  originRequestId?: string;
}

export type NotificationErrorCode =
  | 'expo_request_timeout'
  | 'invalid_expo_response'
  | 'notification_delivery_error'
  | 'invalid_notification_payload'
  | 'expo_device_not_registered'
  | 'expo_message_rate_exceeded'
  | 'expo_invalid_credentials'
  | 'expo_message_too_big'
  | 'expo_mismatch_sender_id'
  | 'expo_ticket_error'
  | 'expo_receipt_error'
  | 'receipt_not_ready'
  | `expo_http_${number}`;

export const CORRELATION_EVENT_NAMES = {
  checkoutCommitted: 'checkout.committed',
  checkoutReplayed: 'checkout.replayed',
  notificationOutboxFanoutFailed: 'notification.outbox.fanout.failed',
  notificationDeliveryStarted: 'notification.delivery.started',
  notificationDeliveryRetry: 'notification.delivery.retry',
  notificationDeliveryFailed: 'notification.delivery.failed',
  notificationDeliverySkipped: 'notification.delivery.skipped',
  notificationDeliveryAccepted: 'notification.delivery.accepted',
  notificationReceiptConfirmed: 'notification.receipt.confirmed',
  notificationReceiptRetry: 'notification.receipt.retry',
  notificationReceiptFailed: 'notification.receipt.failed',
} as const;

export type CorrelationEventName =
  (typeof CORRELATION_EVENT_NAMES)[keyof typeof CORRELATION_EVENT_NAMES];

export interface CheckoutCommittedEvent extends CorrelationContext {
  event: typeof CORRELATION_EVENT_NAMES.checkoutCommitted;
  orderId: string;
  outboxEventId: string;
}

export interface CheckoutReplayedEvent extends CorrelationContext {
  event: typeof CORRELATION_EVENT_NAMES.checkoutReplayed;
  orderId: string;
}

export interface NotificationDeliveryRetryEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryRetry;
  outboxEventId: string;
  deliveryRecordId: string;
  errorCode: NotificationErrorCode;
}

export interface NotificationDeliveryAcceptedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryAccepted;
  outboxEventId: string;
  deliveryRecordId: string;
  durationMs: number;
}

export interface NotificationDeliveryStartedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryStarted;
  outboxEventId: string;
  deliveryRecordId: string;
}

export interface NotificationDeliveryFailedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryFailed;
  outboxEventId: string;
  deliveryRecordId: string;
  errorCode: NotificationErrorCode;
}

export interface NotificationDeliverySkippedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliverySkipped;
  outboxEventId: string;
  deliveryRecordId: string;
  reason:
    | 'device_missing'
    | 'device_inactive'
    | 'device_reassigned'
    | 'token_changed';
}

export interface NotificationReceiptConfirmedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationReceiptConfirmed;
  outboxEventId: string;
  deliveryRecordId: string;
}

export interface NotificationReceiptRetryEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationReceiptRetry;
  outboxEventId: string;
  deliveryRecordId: string;
  errorCode: NotificationErrorCode;
}

export interface NotificationReceiptFailedEvent
  extends WorkerCorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationReceiptFailed;
  outboxEventId: string;
  deliveryRecordId: string;
  errorCode: NotificationErrorCode;
}

export interface NotificationOutboxFanoutFailedEvent extends WorkerCorrelationContext {
  event: typeof CORRELATION_EVENT_NAMES.notificationOutboxFanoutFailed;
  outboxEventId: string;
  errorCode: NotificationErrorCode;
}

export type CorrelationEvent =
  | CheckoutCommittedEvent
  | CheckoutReplayedEvent
  | NotificationOutboxFanoutFailedEvent
  | NotificationDeliveryStartedEvent
  | NotificationDeliveryRetryEvent
  | NotificationDeliveryFailedEvent
  | NotificationDeliverySkippedEvent
  | NotificationDeliveryAcceptedEvent
  | NotificationReceiptConfirmedEvent
  | NotificationReceiptRetryEvent
  | NotificationReceiptFailedEvent;

export type CorrelationLogRecord = CorrelationEvent;

export function createCorrelationId(): string {
  return randomUUID();
}

export function createWorkerAttemptMetadata(
  attemptNumber: number,
): WorkerAttemptMetadata {
  if (!Number.isSafeInteger(attemptNumber) || attemptNumber < 1) {
    throw new RangeError('attemptNumber must be a positive safe integer');
  }

  return {
    attemptId: randomUUID(),
    attemptNumber,
  };
}

function serializeHttpCorrelationContext(
  event: CorrelationContext,
): CorrelationContext {
  return {
    correlationId: event.correlationId,
    ...(event.requestId === undefined ? {} : { requestId: event.requestId }),
    ...(event.originRequestId === undefined
      ? {}
      : { originRequestId: event.originRequestId }),
  };
}

function serializeWorkerCorrelationContext(
  event: WorkerCorrelationContext,
): WorkerCorrelationContext {
  return {
    ...(event.correlationId === undefined
      ? {}
      : { correlationId: event.correlationId }),
    ...(event.originRequestId === undefined
      ? {}
      : { originRequestId: event.originRequestId }),
  };
}

export function serializeCorrelationEvent(
  event: CorrelationEvent,
): CorrelationLogRecord {
  switch (event.event) {
    case CORRELATION_EVENT_NAMES.checkoutCommitted:
      return {
        event: event.event,
        ...serializeHttpCorrelationContext(event),
        orderId: event.orderId,
        outboxEventId: event.outboxEventId,
      };
    case CORRELATION_EVENT_NAMES.checkoutReplayed:
      return {
        event: event.event,
        ...serializeHttpCorrelationContext(event),
        orderId: event.orderId,
      };
    case CORRELATION_EVENT_NAMES.notificationOutboxFanoutFailed:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        errorCode: event.errorCode,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryStarted:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryRetry:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        errorCode: event.errorCode,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryFailed:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        errorCode: event.errorCode,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliverySkipped:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        reason: event.reason,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryAccepted:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        durationMs: event.durationMs,
      };
    case CORRELATION_EVENT_NAMES.notificationReceiptConfirmed:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
      };
    case CORRELATION_EVENT_NAMES.notificationReceiptRetry:
    case CORRELATION_EVENT_NAMES.notificationReceiptFailed:
      return {
        event: event.event,
        ...serializeWorkerCorrelationContext(event),
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        errorCode: event.errorCode,
      };
    default: {
      const _unsupportedEvent: never = event;
      throw new TypeError('Unsupported correlation event');
    }
  }
}
