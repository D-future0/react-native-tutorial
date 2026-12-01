import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { Product } from '../types';
import { useCartStore } from '../cart/store';
import { cartProductsQueryKey } from '../cart/query-keys';
import { fetchProduct, fetchProducts } from './api';
import { isConfirmedProductUnavailable } from './product-availability';

export function useProducts() {
  return useQuery({
    queryKey: ['products'],
    queryFn: ({ signal }) => fetchProducts(signal),
  });
}

export async function fetchProductWithAvailability(
  id: string,
  signal: AbortSignal,
  queryClient: QueryClient,
): Promise<Product> {
  try {
    return await fetchProduct(id, signal);
  } catch (error) {
    if (isConfirmedProductUnavailable(error)) {
      queryClient.setQueryData<Product[]>(['products'], (products) =>
        products?.filter((product) => product.id !== id),
      );
      queryClient.setQueryData<Product[]>(cartProductsQueryKey, (products) =>
        products?.filter((product) => product.id !== id),
      );
      useCartStore.getState().markUnavailable(id);
    }

    throw error;
  }
}

export function useProduct(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['products', id],
    queryFn: ({ signal }) =>
      fetchProductWithAvailability(id, signal, queryClient),
    enabled: id.length > 0,
    retry: (failureCount, error) =>
      !isConfirmedProductUnavailable(error) && failureCount < 1,
  });
}