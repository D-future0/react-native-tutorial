import { describe, expect, it } from 'vitest';
import { resolveNotificationDestination } from './notification-contract';

describe('notification destinations', () => {
  it('routes order updates to the order history destination', () => {
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'order.status_changed',
        orderId: 'order-123',
        status: 'shipped',
      }),
    ).toEqual({ kind: 'order', orderId: 'order-123' });
  });

  it('routes back-in-stock events to the product detail destination', () => {
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'product.back_in_stock',
        productId: 'product-123',
      }),
    ).toEqual({ kind: 'product', productId: 'product-123' });
  });

  it('rejects unknown event versions and untrusted destinations', () => {
    expect(
      resolveNotificationDestination({
        version: 2,
        type: 'order.status_changed',
        orderId: 'order-123',
      }),
    ).toBeNull();
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'navigate',
        url: 'https://example.com',
      }),
    ).toBeNull();
  });

  it('rejects order events with missing or unsupported status values', () => {
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'order.status_changed',
        orderId: 'order-123',
      }),
    ).toBeNull();
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'order.status_changed',
        orderId: 'order-123',
        status: 'pending',
      }),
    ).toBeNull();
  });

  it('rejects malformed or unexpected event fields', () => {
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'order.status_changed',
        orderId: 'order-123',
        status: 'shipped',
        url: 'https://example.com',
      }),
    ).toBeNull();
    expect(
      resolveNotificationDestination({
        version: 1,
        type: 'product.back_in_stock',
        productId: '',
      }),
    ).toBeNull();
  });
});
