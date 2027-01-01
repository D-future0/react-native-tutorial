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

export type NotificationErrorCode =
  | 'expo_request_timeout'
  | 'invalid_expo_response'
  | 'notification_delivery_error'
  | `expo_http_${number}`;

export const CORRELATION_EVENT_NAMES = {
  checkoutCommitted: 'checkout.committed',
  checkoutReplayed: 'checkout.replayed',
  notificationDeliveryRetry: 'notification.delivery.retry',
  notificationDeliveryAccepted: 'notification.delivery.accepted',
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
  extends CorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryRetry;
  outboxEventId: string;
  deliveryRecordId: string;
  errorCode: NotificationErrorCode;
}

export interface NotificationDeliveryAcceptedEvent
  extends CorrelationContext, WorkerAttemptMetadata {
  event: typeof CORRELATION_EVENT_NAMES.notificationDeliveryAccepted;
  outboxEventId: string;
  deliveryRecordId: string;
  durationMs: number;
}

export type CorrelationEvent =
  | CheckoutCommittedEvent
  | CheckoutReplayedEvent
  | NotificationDeliveryRetryEvent
  | NotificationDeliveryAcceptedEvent;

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

export function serializeCorrelationEvent(
  event: CorrelationEvent,
): CorrelationLogRecord {
  const context: CorrelationContext = {
    correlationId: event.correlationId,
    ...(event.requestId === undefined ? {} : { requestId: event.requestId }),
    ...(event.originRequestId === undefined
      ? {}
      : { originRequestId: event.originRequestId }),
  };

  switch (event.event) {
    case CORRELATION_EVENT_NAMES.checkoutCommitted:
      return {
        event: event.event,
        ...context,
        orderId: event.orderId,
        outboxEventId: event.outboxEventId,
      };
    case CORRELATION_EVENT_NAMES.checkoutReplayed:
      return {
        event: event.event,
        ...context,
        orderId: event.orderId,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryRetry:
      return {
        event: event.event,
        ...context,
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        errorCode: event.errorCode,
      };
    case CORRELATION_EVENT_NAMES.notificationDeliveryAccepted:
      return {
        event: event.event,
        ...context,
        outboxEventId: event.outboxEventId,
        deliveryRecordId: event.deliveryRecordId,
        attemptId: event.attemptId,
        attemptNumber: event.attemptNumber,
        durationMs: event.durationMs,
      };
    default: {
      const _unsupportedEvent: never = event;
      throw new TypeError('Unsupported correlation event');
    }
  }
}
