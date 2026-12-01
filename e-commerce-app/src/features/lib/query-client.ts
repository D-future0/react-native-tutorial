import { focusManager, QueryClient } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { appLifecycleManager } from './app-lifecycle';
import { PRODUCT_QUERY_CACHE_MAX_AGE } from './product-query-persistence';

if (Platform.OS !== 'web') {
  focusManager.setEventListener((setFocused) => {
    const unsubscribe = appLifecycleManager.subscribe((event) => {
      if (event.type === 'stateChange' && event.currentState !== 'unknown') {
        setFocused(event.currentState === 'active');
      }
    });
    const currentState = appLifecycleManager.getSnapshot().currentState;
    if (currentState !== 'unknown') {
      setFocused(currentState === 'active');
    }

    return unsubscribe;
  });
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: PRODUCT_QUERY_CACHE_MAX_AGE,
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});