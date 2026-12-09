import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import LoadingState from '../src/components/LoadingState';
import { useAuthStore } from '../src/features/auth/store';
import {
  parseShoppiPath,
  shoppiRouteToPath,
} from '../src/features/lib/deep-links';
import {
  clearPendingOrderLinkIntent,
  setPendingOrderLinkIntent,
} from '../src/features/lib/pending-order-link-intent';

export default function DeepLinkScreen() {
  const { target: rawTarget } = useLocalSearchParams<{
    target?: string | string[];
  }>();
  const target = Array.isArray(rawTarget) ? rawTarget[0] : rawTarget;
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const handledTarget = useRef<string | null>(null);

  useEffect(() => {
    if (!isHydrated || !target || handledTarget.current === target) return;
    const route = parseShoppiPath(target);
    if (!route || route.pathname !== '/orders/[id]') {
      handledTarget.current = target;
      router.replace('/');
      return;
    }

    handledTarget.current = target;
    if (!accessToken || !userId) {
      if (!setPendingOrderLinkIntent(shoppiRouteToPath(route))) {
        clearPendingOrderLinkIntent();
        router.replace('/');
        return;
      }
      router.replace({
        pathname: '/(tabs)/profile',
      });
      return;
    }
    clearPendingOrderLinkIntent();
    router.replace(route);
  }, [accessToken, isHydrated, target, userId]);

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <LoadingState label="Opening Shoppi link…" />
    </SafeAreaView>
  );
}
