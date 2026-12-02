import { apiRequest } from '../lib/api-client';
import type { CreateOrderInput, Order } from '../types';

export function fetchOrders(
  token: string,
  signal?: AbortSignal,
): Promise<Order[]> {
  return apiRequest<Order[]>('/orders', { token, signal });
}

export function fetchOrderByIdempotencyKey(
  token: string,
  idempotencyKey: string,
): Promise<Order> {
  return apiRequest<Order>(
    `/orders/idempotency/${encodeURIComponent(idempotencyKey)}`,
    { token },
  );
}

export function createOrder(
  token: string,
  input: CreateOrderInput,
  idempotencyKey: string,
): Promise<Order> {
  return apiRequest<Order>('/orders', {
    method: 'POST',
    body: input,
    token,
    idempotencyKey,
  });
}