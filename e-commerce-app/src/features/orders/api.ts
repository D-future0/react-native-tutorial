import { apiRequest } from '../lib/api-client';
import type {
  CreateOrderInput,
  Order,
  OrderStatus,
  StaffOrder,
} from '../types';

export function fetchOrders(
  token: string,
  signal?: AbortSignal,
): Promise<Order[]> {
  return apiRequest<Order[]>('/orders', { token, signal });
}

export function fetchOrder(
  token: string,
  orderId: string,
  signal?: AbortSignal,
): Promise<Order> {
  return apiRequest<Order>(`/orders/${encodeURIComponent(orderId)}`, {
    token,
    signal,
  });
}

export function fetchStaffOrders(token: string): Promise<StaffOrder[]> {
  return apiRequest<StaffOrder[]>('/orders/manage', { token });
}

export function updateOrderStatus(
  token: string,
  orderId: string,
  status: OrderStatus,
): Promise<Order> {
  return apiRequest<Order>(`/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    token,
    body: { status },
  });
}

export function fetchOrderByIdempotencyKey(
  token: string,
  idempotencyKey: string,
  refreshOnUnauthorized = true,
): Promise<Order> {
  return apiRequest<Order>(
    `/orders/idempotency/${encodeURIComponent(idempotencyKey)}`,
    { token, refreshOnUnauthorized },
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