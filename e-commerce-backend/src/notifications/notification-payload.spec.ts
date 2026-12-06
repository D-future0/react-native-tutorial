import {
  createOrderNotificationOutboxInput,
  notificationPayloadSchema,
} from './notification-payload.js';

describe('order notification payloads', () => {
  it.each([
    ['confirmed', 'ORDER_CONFIRMED'],
    ['processing', 'ORDER_PROCESSING'],
    ['shipped', 'ORDER_SHIPPED'],
    ['delivered', 'ORDER_DELIVERED'],
    ['cancelled', 'ORDER_CANCELLED'],
  ] as const)('maps %s order state to %s', (status, type) => {
    const event = createOrderNotificationOutboxInput(
      'order-123',
      'user-1',
      status,
      new Date('2026-12-03T11:00:00.000Z'),
    );

    expect(event.eventKey).toBe(`order:order-123:${status}`);
    expect(event.userId).toBe('user-1');
    expect(event.payload).toMatchObject({
      version: 1,
      type,
      timestamp: '2026-12-03T11:00:00.000Z',
      data: { orderId: 'order-123' },
    });
    expect(event.payload.data).toEqual({ orderId: 'order-123' });
    expect(event.payload.message).not.toContain('order-123');
    expect(notificationPayloadSchema.safeParse(event.payload).success).toBe(
      true,
    );
    expect(
      notificationPayloadSchema.safeParse({
        ...event.payload,
        data: { orderId: 'order-123', orderReference: 'legacy-id' },
      }).success,
    ).toBe(false);
  });
});
