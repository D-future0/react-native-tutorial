import {
  environmentManager,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCartStore } from '../cart/store';
import { ApiError } from '../lib/api-client';
import type { Product } from '../types';
import { fetchProduct, fetchProducts } from './api';
import {
  fetchProductWithAvailability,
  PRODUCTS_REFRESH_INTERVAL_MS,
  productsQueryOptions,
} from './hooks';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(undefined),
    removeItem: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('./api', () => ({
  fetchProduct: vi.fn(),
  fetchProducts: vi.fn(),
}));

vi.mock('../lib/network-manager', () => ({
  useNetworkOnline: () => true,
}));

const product: Product = {
  id: 'product-1',
  name: 'Unavailable product',
  description: null,
  priceCents: 1500,
  stockQuantity: 4,
  imageUrl: 'https://store.test/product-1.png',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const anotherProduct: Product = {
  ...product,
  id: 'product-2',
  name: 'Available product',
};

const fetchProductMock = vi.mocked(fetchProduct);
const fetchProductsMock = vi.mocked(fetchProducts);

describe('product availability integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCartStore.setState({
      items: [
        {
          productId: product.id,
          name: product.name,
          priceCents: product.priceCents,
          imageUrl: product.imageUrl,
          quantity: 1,
          available: true,
          stockQuantity: product.stockQuantity,
        },
      ],
      refreshError: null,
    });
  });

  it('removes a confirmed 404 from product caches and marks its cart item unavailable', async () => {
    fetchProductMock.mockRejectedValue(new ApiError('Not found', 404));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['products'], [product, anotherProduct]);
    queryClient.setQueryData(['cart-products'], [product, anotherProduct]);
    queryClient.setQueryData(['products', product.id], product);

    await expect(
      queryClient.fetchQuery({
        queryKey: ['products', product.id],
        queryFn: ({ signal }) =>
          fetchProductWithAvailability(product.id, signal, queryClient),
      }),
    ).rejects.toMatchObject({ status: 404 });

    expect(fetchProductMock).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(['products'])).toEqual([anotherProduct]);
    expect(queryClient.getQueryData(['cart-products'])).toEqual([
      anotherProduct,
    ]);
    expect(queryClient.getQueryData(['products', product.id])).toEqual(product);
    expect(useCartStore.getState().items[0]?.available).toBe(false);
    queryClient.clear();
  });

  it('refreshes the active catalog periodically while online', async () => {
    vi.useFakeTimers();
    environmentManager.setIsServer(() => false);
    fetchProductsMock.mockResolvedValue([product]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const observer = new QueryObserver(
      queryClient,
      productsQueryOptions(true),
    );
    const unsubscribe = observer.subscribe(() => {});

    try {
      await observer.refetch();
      expect(fetchProductsMock).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(PRODUCTS_REFRESH_INTERVAL_MS);

      expect(fetchProductsMock).toHaveBeenCalledTimes(2);
      expect(observer.getCurrentResult().isSuccess).toBe(true);
    } finally {
      unsubscribe();
      queryClient.clear();
      vi.useRealTimers();
      environmentManager.setIsServer(() => true);
    }
  });

  it('does not periodically refresh the catalog while offline', async () => {
    vi.useFakeTimers();
    environmentManager.setIsServer(() => false);
    fetchProductsMock.mockResolvedValue([product]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const observer = new QueryObserver(
      queryClient,
      productsQueryOptions(false),
    );
    const unsubscribe = observer.subscribe(() => {});

    try {
      await observer.refetch();
      expect(fetchProductsMock).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(PRODUCTS_REFRESH_INTERVAL_MS);

      expect(fetchProductsMock).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
      queryClient.clear();
      vi.useRealTimers();
      environmentManager.setIsServer(() => true);
    }
  });
});
