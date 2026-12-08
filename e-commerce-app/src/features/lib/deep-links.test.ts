import { describe, expect, it } from 'vitest';
import {
  parseShoppiDeepLink,
  parseShoppiPath,
  shoppiRouteToPath,
} from './deep-links';

describe('Shoppi deep links', () => {
  it('accepts allowlisted universal links and custom-scheme URLs', () => {
    expect(
      parseShoppiDeepLink('https://shoppi.textnstation.com/orders/order_123'),
    ).toEqual({
      pathname: '/orders/[id]',
      params: { id: 'order_123' },
    });
    expect(parseShoppiDeepLink('shoppi://products/product-123')).toEqual({
      pathname: '/products/[id]',
      params: { id: 'product-123' },
    });
    expect(parseShoppiDeepLink('shoppi:///promotions/promo-123')).toEqual({
      pathname: '/promotions/[id]',
      params: { id: 'promo-123' },
    });
  });

  it('rejects external hosts, unsafe IDs, extra path segments, and URL parameters', () => {
    expect(parseShoppiDeepLink('https://evil.example/orders/order-1')).toBeNull();
    expect(
      parseShoppiDeepLink('https://shoppi.textnstation.com/orders/%2F..'),
    ).toBeNull();
    expect(
      parseShoppiDeepLink('https://shoppi.textnstation.com/orders/order-1?next=/'),
    ).toBeNull();
    expect(
      parseShoppiDeepLink('https://shoppi.textnstation.com/orders/order-1/extra'),
    ).toBeNull();
    expect(parseShoppiDeepLink('javascript:alert(1)')).toBeNull();
  });

  it('round-trips only canonical in-app paths', () => {
    const route = parseShoppiPath('/orders/order-1');
    expect(route && shoppiRouteToPath(route)).toBe('/orders/order-1');
    expect(parseShoppiPath('/orders/order-1?next=/')).toBeNull();
  });
});
