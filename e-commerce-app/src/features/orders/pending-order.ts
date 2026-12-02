import type { CreateOrderInput } from '../types';

export interface PendingOrderRequest {
  userId: string;
  idempotencyKey: string;
  input: CreateOrderInput;
}

interface PendingOrderStorage {
  getItem: () => Promise<string | null>;
  setItem: (value: string) => Promise<void>;
  removeItem: () => Promise<void>;
}

export function createPendingOrderStore(storage: PendingOrderStorage) {
  return {
    async get(): Promise<PendingOrderRequest | null> {
      const value = await storage.getItem();
      if (value === null) return null;

      const parsed: unknown = JSON.parse(value);
      if (!isPendingOrderRequest(parsed)) {
        throw new Error('The saved checkout request is invalid.');
      }
      return parsed;
    },

    async save(request: PendingOrderRequest): Promise<void> {
      await storage.setItem(JSON.stringify(request));
    },

    async clear(): Promise<void> {
      await storage.removeItem();
    },
  };
}

function isPendingOrderRequest(value: unknown): value is PendingOrderRequest {
  if (typeof value !== 'object' || value === null) return false;
  if (
    !('userId' in value) ||
    typeof value.userId !== 'string' ||
    !value.userId ||
    !('idempotencyKey' in value) ||
    typeof value.idempotencyKey !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.idempotencyKey,
    ) ||
    !('input' in value) ||
    typeof value.input !== 'object' ||
    value.input === null
  ) {
    return false;
  }
  const input = value.input;
  return (
    'items' in input &&
    Array.isArray(input.items) &&
    input.items.length > 0 &&
    input.items.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        'productId' in item &&
        typeof item.productId === 'string' &&
        Boolean(item.productId.trim()) &&
        'quantity' in item &&
        typeof item.quantity === 'number' &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0,
    ) &&
    'expectedTotalCents' in input &&
    typeof input.expectedTotalCents === 'number' &&
    Number.isSafeInteger(input.expectedTotalCents) &&
    input.expectedTotalCents >= 0 &&
    'deliveryAddress' in input &&
    typeof input.deliveryAddress === 'string' &&
    input.deliveryAddress.trim().length > 0 &&
    input.deliveryAddress.length <= 500
  );
}
