import { describe, expect, it, vi } from 'vitest';
import type { ShoppiNotificationPayload } from '../types/notifications';
import {
  parseNotificationPayload,
  resolveNotificationRoute,
} from './notification-router';

const timestamp = '2026-12-03T11:00:00.000Z';

describe('notification payload validation and routing', () => {
  it.each([
    'ORDER_CONFIRMED',
    'ORDER_PROCESSING',
    'ORDER_SHIPPED',
    'ORDER_DELIVERED',
    'ORDER_CANCELLED',
  ] as const)('accepts and routes %s events', (type) => {
    const payload = {
      version: 1,
      recipientUserId: 'user-123',
      type,
      title: 'Order update',
      message: 'Your order has been updated.',
      timestamp,
      data: { orderId: 'order-123' },
    } satisfies ShoppiNotificationPayload;
    const parsed = parseNotificationPayload(payload);

    expect(parsed).toEqual(payload);
    expect(parsed && resolveNotificationRoute(parsed)).toEqual({
      pathname: '/orders/[id]',
      params: { id: 'order-123' },
    });
  });

  it('rejects promotion notifications until an authoritative promotion API exists', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const payload = {
      version: 1,
      recipientUserId: 'user-123',
      type: 'PROMOTION_AVAILABLE',
      title: 'A new offer',
      message: 'A new offer is available.',
      timestamp,
      data: { promotionId: 'promo-123' },
    };

    expect(parseNotificationPayload(payload)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('rejects unsupported versions, malformed ids, extra fields, and invalid timestamps', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const valid = {
      version: 1,
      recipientUserId: 'user-123',
      type: 'ORDER_SHIPPED',
      title: 'Order update',
      message: 'Your order shipped.',
      timestamp,
      data: { orderId: 'order-123' },
    };

    expect(parseNotificationPayload({ ...valid, version: 2 })).toBeNull();
    expect(
      parseNotificationPayload({
        ...valid,
        data: { ...valid.data, orderId: '../private' },
      }),
    ).toBeNull();
    expect(
      parseNotificationPayload({
        ...valid,
        data: { ...valid.data, orderReference: 'legacy-id' },
      }),
    ).toBeNull();
    expect(parseNotificationPayload({ ...valid, url: 'https://example.com' })).toBeNull();
    expect(parseNotificationPayload({ ...valid, timestamp: 'not-a-date' })).toBeNull();
    expect(warn).toHaveBeenCalledTimes(5);
    warn.mockRestore();
  });

  it('rejects promotion identifiers until promotions are supported', () => {
    expect(
      parseNotificationPayload({
        version: 1,
        recipientUserId: 'user-123',
        type: 'PROMOTION_AVAILABLE',
        title: 'Offer',
        message: 'New offer.',
        timestamp,
        data: { promotionId: '../unsafe' },
      }),
    ).toBeNull();
  });
});
