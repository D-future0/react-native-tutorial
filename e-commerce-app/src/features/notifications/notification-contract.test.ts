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
      type,
      title: 'Order update',
      message: 'Your order has been updated.',
      timestamp,
      data: { orderId: 'order-123', orderReference: 'SHP-123' },
    } satisfies ShoppiNotificationPayload;
    const parsed = parseNotificationPayload(payload);

    expect(parsed).toEqual(payload);
    expect(parsed && resolveNotificationRoute(parsed)).toEqual({
      pathname: '/orders/[id]',
      params: { id: 'order-123' },
    });
  });

  it('accepts and routes promotion events with optional promo codes', () => {
    const payload: ShoppiNotificationPayload = {
      version: 1,
      type: 'PROMOTION_AVAILABLE',
      title: 'A new offer',
      message: 'Use this code at checkout.',
      timestamp,
      data: { promotionId: 'promo-123', promoCode: 'SAVE20' },
    };

    expect(resolveNotificationRoute(payload)).toEqual({
      pathname: '/promotions/[id]',
      params: {
        id: 'promo-123',
        title: 'A new offer',
        message: 'Use this code at checkout.',
        timestamp,
        promoCode: 'SAVE20',
      },
    });
  });

  it('rejects unsupported versions, malformed ids, extra fields, and invalid timestamps', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const valid = {
      version: 1,
      type: 'ORDER_SHIPPED',
      title: 'Order update',
      message: 'Your order shipped.',
      timestamp,
      data: { orderId: 'order-123', orderReference: 'SHP-123' },
    };

    expect(parseNotificationPayload({ ...valid, version: 2 })).toBeNull();
    expect(
      parseNotificationPayload({
        ...valid,
        data: { ...valid.data, orderId: '../private' },
      }),
    ).toBeNull();
    expect(parseNotificationPayload({ ...valid, url: 'https://example.com' })).toBeNull();
    expect(parseNotificationPayload({ ...valid, timestamp: 'not-a-date' })).toBeNull();
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  it('rejects a promotion code with route or markup characters', () => {
    expect(
      parseNotificationPayload({
        version: 1,
        type: 'PROMOTION_AVAILABLE',
        title: 'Offer',
        message: 'Use this code.',
        timestamp,
        data: { promotionId: 'promo-123', promoCode: '../unsafe' },
      }),
    ).toBeNull();
  });
});
