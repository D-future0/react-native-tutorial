import {
  CORRELATION_EVENT_NAMES,
  createCorrelationId,
  createWorkerAttemptMetadata,
  serializeCorrelationEvent,
} from './correlation.js';
import type { CorrelationEvent } from './correlation.js';

describe('correlation metadata', () => {
  it('generates cryptographic UUIDs for correlation and worker attempt IDs', () => {
    const correlationId = createCorrelationId();
    const attempt = createWorkerAttemptMetadata(2);

    expect(correlationId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
    expect(attempt).toMatchObject({
      attemptId: expect.stringMatching(
        /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
      ),
      attemptNumber: 2,
    });
  });

  it('generates distinct correlation IDs', () => {
    expect(createCorrelationId()).not.toBe(createCorrelationId());
  });

  it('generates a fresh ID for every worker attempt', () => {
    const first = createWorkerAttemptMetadata(1);
    const second = createWorkerAttemptMetadata(2);

    expect(first.attemptId).not.toBe(second.attemptId);
  });

  it('serializes checkout events with only approved correlation fields', () => {
    const event = {
      event: CORRELATION_EVENT_NAMES.checkoutCommitted,
      correlationId: 'corr-001',
      requestId: 'req-001',
      originRequestId: 'req-origin',
      orderId: 'ord-123',
      outboxEventId: 'evt-456',
      password: 'synthetic-password',
      email: 'customer@example.test',
      deliveryAddress: 'synthetic-private-address',
    } as CorrelationEvent;

    expect(serializeCorrelationEvent(event)).toEqual({
      event: 'checkout.committed',
      correlationId: 'corr-001',
      requestId: 'req-001',
      originRequestId: 'req-origin',
      orderId: 'ord-123',
      outboxEventId: 'evt-456',
    });
  });

  it('supports worker correlation without a current HTTP request ID', () => {
    expect(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.notificationDeliveryRetry,
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: 'evt-456',
        deliveryRecordId: 'del-789',
        attemptId: 'attempt-001',
        attemptNumber: 1,
        errorCode: 'expo_http_503',
      }),
    ).toEqual({
      event: 'notification.delivery.retry',
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      outboxEventId: 'evt-456',
      deliveryRecordId: 'del-789',
      attemptId: 'attempt-001',
      attemptNumber: 1,
      errorCode: 'expo_http_503',
    });
  });

  it('serializes accepted notification events with allowlisted fields', () => {
    expect(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.notificationDeliveryAccepted,
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: 'evt-456',
        deliveryRecordId: 'del-789',
        attemptId: 'attempt-002',
        attemptNumber: 2,
        durationMs: 145,
      }),
    ).toEqual({
      event: 'notification.delivery.accepted',
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      outboxEventId: 'evt-456',
      deliveryRecordId: 'del-789',
      attemptId: 'attempt-002',
      attemptNumber: 2,
      durationMs: 145,
    });
  });

  it('serializes delivery and receipt worker events without request IDs or unknown fields', () => {
    const attempt = {
      correlationId: 'corr-001',
      originRequestId: 'req-origin',
      outboxEventId: 'evt-456',
      deliveryRecordId: 'del-789',
      attemptId: 'attempt-003',
      attemptNumber: 3,
    };
    const events: CorrelationEvent[] = [
      {
        event: CORRELATION_EVENT_NAMES.notificationDeliveryStarted,
        ...attempt,
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationDeliveryFailed,
        ...attempt,
        errorCode: 'expo_device_not_registered',
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationDeliverySkipped,
        ...attempt,
        reason: 'device_reassigned',
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationReceiptConfirmed,
        ...attempt,
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationReceiptRetry,
        ...attempt,
        errorCode: 'receipt_not_ready',
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationReceiptFailed,
        ...attempt,
        errorCode: 'expo_receipt_error',
      },
      {
        event: CORRELATION_EVENT_NAMES.notificationOutboxFanoutFailed,
        correlationId: 'corr-001',
        originRequestId: 'req-origin',
        outboxEventId: 'evt-456',
        errorCode: 'notification_delivery_error',
      },
    ];

    for (const event of events) {
      const unsafeEvent = {
        ...event,
        requestId: 'not-a-worker-request-id',
        expoPushToken: 'synthetic-push-token',
        password: 'synthetic-password',
        notificationBody: 'synthetic-private-message',
      } as CorrelationEvent;
      const serialized = serializeCorrelationEvent(unsafeEvent);

      expect(serialized.event).toBe(event.event);
      expect(serialized).not.toHaveProperty('requestId');
      expect(serialized).not.toHaveProperty('expoPushToken');
      expect(serialized).not.toHaveProperty('password');
      expect(serialized).not.toHaveProperty('notificationBody');
    }
  });

  it('does not fabricate correlation metadata for legacy worker events', () => {
    expect(
      serializeCorrelationEvent({
        event: CORRELATION_EVENT_NAMES.notificationDeliverySkipped,
        outboxEventId: 'legacy-event',
        deliveryRecordId: 'legacy-delivery',
        attemptId: 'attempt-legacy',
        attemptNumber: 1,
        reason: 'device_missing',
      }),
    ).toEqual({
      event: 'notification.delivery.skipped',
      outboxEventId: 'legacy-event',
      deliveryRecordId: 'legacy-delivery',
      attemptId: 'attempt-legacy',
      attemptNumber: 1,
      reason: 'device_missing',
    });
  });

  it('rejects invalid worker attempt numbers', () => {
    expect(() => createWorkerAttemptMetadata(0)).toThrow(RangeError);
    expect(() => createWorkerAttemptMetadata(1.5)).toThrow(RangeError);
  });
});
