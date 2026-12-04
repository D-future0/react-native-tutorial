import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api-client';
import type { Order } from '../types';
import { fetchOrder } from './api';
import { orderQueryOptions } from './hooks';

vi.mock('./api', () => ({
  createOrder: vi.fn(),
  fetchOrder: vi.fn(),
  fetchOrders: vi.fn(),
  fetchStaffOrders: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

const fetchOrderMock = vi.mocked(fetchOrder);
const order: Order = {
  id: 'order-1',
  items: [],
  totalCents: 2_500,
  status: 'shipped',
  deliveryAddress: null,
};

describe('notification order detail query', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not expose one account cached order to a different authenticated account', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    fetchOrderMock.mockImplementation(async (token) => {
      if (token === 'account-a-token') return order;
      throw new ApiError('Not found', 404);
    });

    await expect(
      queryClient.fetchQuery(
        orderQueryOptions('account-a-token', 'user-a', order.id),
      ),
    ).resolves.toEqual(order);

    await expect(
      queryClient.fetchQuery(
        orderQueryOptions('account-b-token', 'user-b', order.id),
      ),
    ).rejects.toMatchObject({ status: 404 });

    expect(fetchOrderMock).toHaveBeenNthCalledWith(
      1,
      'account-a-token',
      order.id,
      expect.any(AbortSignal),
    );
    expect(fetchOrderMock).toHaveBeenNthCalledWith(
      2,
      'account-b-token',
      order.id,
      expect.any(AbortSignal),
    );
    expect(
      queryClient.getQueryData([
        'orders',
        'user-b',
        'detail',
        order.id,
      ]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData([
        'orders',
        'user-a',
        'detail',
        order.id,
      ]),
    ).toEqual(order);
    queryClient.clear();
  });
});
