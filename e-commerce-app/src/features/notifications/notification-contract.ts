export type ShoppiNotificationData =
  | {
      version: 1;
      type: 'order.status_changed';
      orderId: string;
      status: 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
    }
  | {
      version: 1;
      type: 'product.back_in_stock';
      productId: string;
    };

export type NotificationDestination =
  | { kind: 'order'; orderId: string }
  | { kind: 'product'; productId: string };

export function resolveNotificationDestination(
  data: unknown,
): NotificationDestination | null {
  if (!isRecord(data) || data.version !== 1) return null;

  if (
    data.type === 'order.status_changed' &&
    isIdentifier(data.orderId)
  ) {
    return { kind: 'order', orderId: data.orderId };
  }
  if (
    data.type === 'product.back_in_stock' &&
    isIdentifier(data.productId)
  ) {
    return { kind: 'product', productId: data.productId };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}
