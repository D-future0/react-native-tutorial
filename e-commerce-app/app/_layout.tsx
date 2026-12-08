import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ErrorState from '../src/components/ErrorState';
import LoadingState from '../src/components/LoadingState';
import {
  installSessionRefresh,
  restoreSession as restoreStoredSession,
} from '../src/features/auth/session-manager';
import { useAuthStore } from '../src/features/auth/store';
import CartBackgroundRefresh from '../src/features/cart/background-refresh';
import { installForegroundRecovery } from '../src/features/lib/foreground-recovery';
import { installAppSwitcherProtection } from '../src/features/lib/sensitive-screen-protection';
import { queryClient } from '../src/features/lib/query-client';
import { installNetworkManager } from '../src/features/lib/network-manager';
import {
  installPushNotificationLifecycle,
  registerDeviceOnAuthenticatedStartup,
} from '../src/features/notifications/push-notification-service';
import { restorePendingOrderBackgroundTaskRegistration } from '../src/features/orders/pending-order-background-task';
import {
  isPersistableProductQuery,
  PRODUCT_QUERY_CACHE_KEY,
  PRODUCT_QUERY_CACHE_MAX_AGE,
} from '../src/features/lib/product-query-persistence';
import { usePreferencesStore } from '../src/features/preferences/store';
import { theme } from '../src/theme';

const productQueryPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: PRODUCT_QUERY_CACHE_KEY,
  throttleTime: 1000,
});

export default function RootLayout() {
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const setAccessToken = useAuthStore((state) => state.setAccessToken);
  const setHydrated = useAuthStore((state) => state.setHydrated);
  const loadTheme = usePreferencesStore((state) => state.loadTheme);
  const themePreference = usePreferencesStore((state) => state.theme);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const startupRegistrationStarted = useRef(false);

  const restoreSession = useCallback(async () => {
    setHydrated(false);
    setSessionError(null);
    queryClient.removeQueries({ queryKey: ['orders'] });
    setAccessToken(null);
    void loadTheme().catch((error: unknown) => {
      console.error('Could not load the saved theme preference.', error);
    });
    try {
      const accessToken = await restoreStoredSession();
      setAccessToken(accessToken);
    } catch (error) {
      setSessionError(
        error instanceof Error ? error.message : 'Could not restore your session.',
      );
    } finally {
      setHydrated(true);
    }
  }, [loadTheme, setAccessToken, setHydrated]);

  useEffect(() => {
    installNetworkManager();
    installSessionRefresh();
    const uninstallForegroundRecovery =
      installForegroundRecovery(queryClient);
    void Promise.resolve().then(restoreSession);
    return uninstallForegroundRecovery;
  }, [restoreSession]);

  useEffect(() => installAppSwitcherProtection(), []);

  useEffect(() => {
    if (!isHydrated) return;
    void restorePendingOrderBackgroundTaskRegistration(
      accessToken ? userId : null,
    ).catch(
      (error: unknown) => {
        console.error(
          'Could not restore pending checkout background recovery.',
          error,
        );
      },
    );
  }, [accessToken, isHydrated, userId]);

  useEffect(() => {
    if (!isHydrated) return;
    return installPushNotificationLifecycle();
  }, [isHydrated]);

  useEffect(() => {
    if (!isHydrated || !accessToken) {
      if (!accessToken) startupRegistrationStarted.current = false;
      return;
    }
    if (startupRegistrationStarted.current) return;
    startupRegistrationStarted.current = true;
    void registerDeviceOnAuthenticatedStartup(accessToken).catch(
      (error: unknown) => {
        console.error(
          'Could not verify push registration for the signed-in device.',
          error,
        );
      },
    );
  }, [accessToken, isHydrated]);

  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: productQueryPersister,
          maxAge: PRODUCT_QUERY_CACHE_MAX_AGE,
          buster: PRODUCT_QUERY_CACHE_KEY,
          dehydrateOptions: {
            shouldDehydrateQuery: (query) =>
              isPersistableProductQuery(
                query.queryKey,
                query.state.data !== undefined,
              ),
          },
        }}
      >
        <CartBackgroundRefresh />
        <StatusBar barStyle={themePreference === 'dark' ? 'light-content' : 'dark-content'} />
        {!isHydrated ? (
          <View style={styles.loading}>
            <LoadingState label="Getting your store ready…" />
          </View>
        ) : sessionError ? (
          <View style={styles.loading}>
            <ErrorState message={sessionError} onRetry={() => void restoreSession()} />
          </View>
        ) : (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="products/[id]" />
            <Stack.Screen name="orders/[id]" />
            <Stack.Screen name="promotions/[id]" />
            <Stack.Screen name="deep-link" />
            <Stack.Screen name="checkout" />
            <Stack.Screen name="orders/index" />
            <Stack.Screen name="staff/orders" />
          </Stack>
        )}
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: theme.colors.background },
});