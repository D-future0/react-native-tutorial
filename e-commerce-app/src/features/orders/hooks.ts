import {
  onlineManager,
  useMutation,
  queryOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuthStore } from '../auth/store';
import {
  createOrder,
  fetchOrder,
  fetchOrders,
  fetchStaffOrders,
  updateOrderStatus,
} from './api';
import type { CreateOrderInput, OrderStatus } from '../types';

export function orderQueryOptions(
  accessToken: string | null,
  userId: string | null,
  orderId?: string,
) {
  return queryOptions({
    queryKey: ['orders', userId ?? 'signed-out', 'detail', orderId ?? 'invalid'],
    queryFn: ({ signal }) => {
      if (!accessToken || !orderId) {
        throw new Error('Sign in to view this order.');
      }
      return fetchOrder(accessToken, orderId, signal);
    },
    enabled: Boolean(accessToken && userId && orderId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

export function useOrder(orderId?: string) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  return useQuery(orderQueryOptions(accessToken, userId, orderId));
}

export function useOrders(focusOrderId?: string) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  return useQuery({
    queryKey: ['orders', userId ?? 'signed-out', focusOrderId ?? 'history'],
    queryFn: ({ signal }) => {
      if (!accessToken) {
        throw new Error('Sign in to view your orders.');
      }
      return fetchOrders(accessToken, signal);
    },
    enabled: Boolean(accessToken && userId),
    staleTime: focusOrderId ? 0 : 30_000,
    refetchOnMount: focusOrderId ? 'always' : true,
  });
}

export function useStaffOrders() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const userRole = useAuthStore((state) => state.userRole);

  return useQuery({
    queryKey: ['staff-orders', userId ?? 'signed-out'],
    queryFn: () => {
      if (!accessToken) {
        throw new Error('Sign in before managing orders.');
      }
      return fetchStaffOrders(accessToken);
    },
    enabled: Boolean(accessToken && userId && userRole === 'staff'),
  });
}

export function useUpdateOrderStatus() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userRole = useAuthStore((state) => state.userRole);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      orderId,
      status,
    }: {
      orderId: string;
      status: OrderStatus;
    }) => {
      if (!accessToken || userRole !== 'staff') {
        throw new Error('Staff access is required to update order status.');
      }
      return updateOrderStatus(accessToken, orderId, status);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['staff-orders'] }),
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
      ]);
    },
  });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);

  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({
      input,
      idempotencyKey,
    }: {
      input: CreateOrderInput;
      idempotencyKey: string;
    }) => {
      if (!onlineManager.isOnline()) {
        throw new Error('You are offline. Orders are not queued for later.');
      }
      if (!accessToken) {
        throw new Error('Sign in before placing an order.');
      }
      return createOrder(accessToken, input, idempotencyKey);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['cart-products'] }),
      ]);
    },
  });
}