import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuthStore } from '../auth/store';
import { createOrder, fetchOrders } from './api';
import type { CreateOrderInput } from '../types';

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