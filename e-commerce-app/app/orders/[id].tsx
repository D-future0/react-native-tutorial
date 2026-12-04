import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import EmptyState from '../../src/components/EmptyState';
import ErrorState from '../../src/components/ErrorState';
import LoadingState from '../../src/components/LoadingState';
import SensitiveScreenFallback from '../../src/components/SensitiveScreenFallback';
import { useAuthStore } from '../../src/features/auth/store';
import { ApiError } from '../../src/features/lib/api-client';
import { useSensitiveScreenProtection } from '../../src/features/lib/sensitive-screen-protection';
import { useOrder } from '../../src/features/orders/hooks';
import { ORDER_STATUS_LABELS } from '../../src/features/orders/order-status';
import { formatPrice, theme } from '../../src/theme';

const ORDER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export default function OrderDetailScreen() {
  const { id: rawId } = useLocalSearchParams<{ id?: string | string[] }>();
  const orderId = Array.isArray(rawId) ? rawId[0] : rawId;
  const validOrderId =
    typeof orderId === 'string' && ORDER_ID_PATTERN.test(orderId);
  const protectionStatus = useSensitiveScreenProtection('order-detail');
  const accessToken = useAuthStore((state) => state.accessToken);
  const {
    data: order,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useOrder(validOrderId ? orderId : undefined);

  if (protectionStatus !== 'protected') {
    return (
      <SensitiveScreenFallback
        status={protectionStatus}
        onExit={() => router.back()}
      />
    );
  }

  if (!accessToken) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <EmptyState
          title="Sign in to view this order"
          description="Order details are only available to the account that placed it."
          action={
            <Button
              title="Go to your account"
              onPress={() => router.push('/(tabs)/profile')}
            />
          }
        />
      </SafeAreaView>
    );
  }

  if (!validOrderId || (error instanceof ApiError && error.status === 404)) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <EmptyState
          title="Order unavailable"
          description="This order could not be found in your account."
          action={
            <Button title="View your orders" onPress={() => router.dismissTo('/orders')} />
          }
        />
      </SafeAreaView>
    );
  }

  if (isLoading || isFetching) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <LoadingState label="Loading your order…" />
      </SafeAreaView>
    );
  }

  if (error || !order) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ErrorState
          message="Your order details could not be loaded."
          onRetry={() => void refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.dismissTo('/orders')} accessibilityRole="button">
          <Text style={styles.back}>‹  Your orders</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>ORDER DETAILS</Text>
        <Text style={styles.title}>Order {order.id.slice(0, 12)}</Text>
        <View style={styles.statusCard}>
          <Text style={styles.sectionLabel}>CURRENT STATUS</Text>
          <Text style={styles.status}>{ORDER_STATUS_LABELS[order.status]}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Items</Text>
          {order.items.map((item, index) => (
            <View key={`${item.productId}-${index}`} style={styles.itemRow}>
              <View style={styles.itemCopy}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemQuantity}>Quantity: {item.quantity}</Text>
              </View>
              <Text style={styles.price}>
                {formatPrice(item.priceCents * item.quantity)}
              </Text>
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.total}>{formatPrice(order.totalCents)}</Text>
          </View>
        </View>
        {order.deliveryAddress ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Delivery address</Text>
            <Text style={styles.address}>{order.deliveryAddress}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  back: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36, gap: 16 },
  eyebrow: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  title: { color: theme.colors.ink, fontSize: 28, fontWeight: '800' },
  statusCard: {
    padding: 18,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surfaceMuted,
  },
  sectionLabel: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  status: { color: theme.colors.primary, fontSize: 20, fontWeight: '800', marginTop: 6 },
  card: {
    padding: 18,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  sectionTitle: { color: theme.colors.ink, fontSize: 17, fontWeight: '800' },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.line,
  },
  itemCopy: { flex: 1 },
  itemName: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  itemQuantity: { color: theme.colors.muted, fontSize: 12, marginTop: 4 },
  price: { color: theme.colors.ink, fontSize: 13, fontWeight: '700' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 16,
  },
  totalLabel: { color: theme.colors.ink, fontSize: 15, fontWeight: '700' },
  total: { color: theme.colors.ink, fontSize: 17, fontWeight: '800' },
  address: { color: theme.colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
});
