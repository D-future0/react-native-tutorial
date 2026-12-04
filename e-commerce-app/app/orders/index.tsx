import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import EmptyState from '../../src/components/EmptyState';
import ErrorState from '../../src/components/ErrorState';
import LoadingState from '../../src/components/LoadingState';
import SensitiveScreenFallback from '../../src/components/SensitiveScreenFallback';
import { useAuthStore } from '../../src/features/auth/store';
import { useSensitiveScreenProtection } from '../../src/features/lib/sensitive-screen-protection';
import { useOrders } from '../../src/features/orders/hooks';
import {
  ORDER_PROGRESS_STATUSES,
  ORDER_STATUS_LABELS,
} from '../../src/features/orders/order-status';
import { formatPrice, theme } from '../../src/theme';

export default function OrdersScreen() {
  const protectionStatus = useSensitiveScreenProtection('orders');
  const { placed, focusOrderId: rawFocusOrderId } = useLocalSearchParams<{
    placed?: string;
    focusOrderId?: string;
  }>();
  const focusOrderId =
    typeof rawFocusOrderId === 'string' ? rawFocusOrderId : undefined;
  const accessToken = useAuthStore((state) => state.accessToken);
  const {
    data: orders,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useOrders(focusOrderId);
  const scrollViewRef = useRef<ScrollViewInstance | null>(null);
  const scrolledOrderId = useRef<string | null>(null);
  const focusedOrderExists = Boolean(
    focusOrderId && orders?.some((order) => order.id === focusOrderId),
  );
  const focusOrderUnavailable = Boolean(
    focusOrderId && orders && !focusedOrderExists,
  );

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
          title="Sign in to see your orders"
          description="Your order history is saved to your account."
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

  if (isLoading || (focusOrderId && isFetching)) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <LoadingState label="Gathering your orders…" />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ErrorState
          message={error instanceof Error ? error.message : 'Your orders could not be loaded.'}
          onRetry={() => void refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.back}>‹  Back</Text>
        </Pressable>
        <Text style={styles.eyebrow}>YOUR Shoppi HISTORY</Text>
      </View>

      <ScrollView ref={scrollViewRef} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Your orders</Text>
        <Text style={styles.subtitle}>Every good find, all in one place.</Text>

        {placed ? (
          <View style={styles.confirmation}>
            <Text style={styles.confirmationMark}>✓</Text>
            <View style={styles.confirmationTextWrap}>
              <Text style={styles.confirmationTitle}>Order placed</Text>
              <Text style={styles.confirmationCopy}>
                Your order {placed.slice(0, 8)} is now in your list.
              </Text>
            </View>
          </View>
        ) : null}

        {focusOrderUnavailable ? (
          <View style={styles.unavailableNotice} accessibilityLiveRegion="polite">
            <Text style={styles.unavailableTitle}>Order unavailable</Text>
            <Text style={styles.unavailableCopy}>
              This order may no longer exist or may belong to another account.
            </Text>
          </View>
        ) : null}

        {!orders?.length ? (
          focusOrderUnavailable ? null : (
            <EmptyState
              mark="↗"
              title="No orders yet"
              description="Your next favorite thing is waiting in the collection."
              action={
                <Button title="Explore the collection" onPress={() => router.replace('/')} />
              }
            />
          )
        ) : (
          orders.map((order, index) => (
              <Pressable
                key={order.id}
                accessibilityRole="button"
                accessibilityLabel={`View order ${order.id.slice(0, 12)} details`}
                accessibilityHint="Opens the order items and delivery details."
                onPress={() =>
                  router.push({
                    pathname: '/orders/[id]',
                    params: { id: order.id },
                  })
                }
                onLayout={(event) => {
                  if (
                    order.id === focusOrderId &&
                    scrolledOrderId.current !== focusOrderId
                  ) {
                    scrolledOrderId.current = focusOrderId;
                    scrollViewRef.current?.scrollTo({
                      y: event.nativeEvent.layout.y,
                      animated: true,
                    });
                  }
                }}
                style={[
                  styles.orderCard,
                  index === 0 ? styles.firstOrderCard : styles.nextOrderCard,
                  order.id === focusOrderId && styles.focusedOrderCard,
                ]}
              >
                <View style={styles.orderHeader}>
                  <View>
                    <Text style={styles.orderLabel}>ORDER</Text>
                    <Text style={styles.orderId}>{order.id.slice(0, 12)}</Text>
                  </View>
                  <Text style={styles.orderTotal}>{formatPrice(order.totalCents)}</Text>
                </View>
                <View style={styles.statusRow}>
                  <Text style={styles.statusLabel}>ORDER STATUS</Text>
                  <View
                    style={[
                      styles.statusBadge,
                      order.status === 'cancelled'
                        ? styles.cancelledBadge
                        : styles.activeBadge,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        order.status === 'cancelled'
                          ? styles.cancelledText
                          : styles.activeText,
                      ]}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </Text>
                  </View>
                </View>
                {order.status === 'cancelled' ? (
                  <Text style={styles.cancelledNote}>
                    This order was cancelled.
                  </Text>
                ) : (
                  <View
                    accessibilityLabel={`Order status: ${ORDER_STATUS_LABELS[order.status]}`}
                    accessibilityRole="progressbar"
                    accessibilityValue={{
                      min: 0,
                      max: 100,
                      now:
                        ((ORDER_PROGRESS_STATUSES.indexOf(order.status) +
                          1) /
                          ORDER_PROGRESS_STATUSES.length) *
                        100,
                    }}
                    style={styles.progressTrack}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${
                            ((ORDER_PROGRESS_STATUSES.indexOf(order.status) +
                              1) /
                              ORDER_PROGRESS_STATUSES.length) *
                            100
                          }%`,
                        },
                      ]}
                    />
                  </View>
                )}
                <View style={styles.divider} />
                {order.items.map((item, index) => (
                  <View key={`${item.productId}-${index}`} style={styles.itemRow}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.itemQuantity}>× {item.quantity}</Text>
                  </View>
                ))}
                {order.deliveryAddress ? (
                  <Text style={styles.deliveryAddress}>
                    Deliver to: {order.deliveryAddress}
                  </Text>
                ) : null}
                <View style={styles.detailsLink}>
                  <Text style={styles.detailsLinkText}>View details</Text>
                  <Text style={styles.detailsLinkArrow}>›</Text>
                </View>
              </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    minHeight: 52,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  eyebrow: { color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.4 },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 },
  title: { color: theme.colors.ink, fontSize: 29, fontWeight: '700', letterSpacing: -0.8 },
  subtitle: { marginTop: 6, color: theme.colors.muted, fontSize: 14 },
  confirmation: {
    marginTop: 21,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: theme.radius.medium,
    backgroundColor: '#E8EFE7',
  },
  confirmationMark: { color: theme.colors.success, fontSize: 20, fontWeight: '800' },
  confirmationTextWrap: { flex: 1 },
  confirmationTitle: { color: theme.colors.ink, fontSize: 14, fontWeight: '700' },
  confirmationCopy: { marginTop: 3, color: theme.colors.muted, fontSize: 12 },
  unavailableNotice: {
    marginTop: 20,
    padding: 14,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  unavailableTitle: { color: theme.colors.ink, fontSize: 14, fontWeight: '700' },
  unavailableCopy: { marginTop: 4, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  orderCard: {
    padding: 16,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
  },
  firstOrderCard: { marginTop: 23 },
  nextOrderCard: { marginTop: 13 },
  focusedOrderCard: {
    borderWidth: 2,
    borderColor: theme.colors.primary,
  },
  orderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderLabel: { color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.3 },
  orderId: { marginTop: 4, color: theme.colors.ink, fontSize: 14, fontWeight: '700' },
  orderTotal: { color: theme.colors.primary, fontSize: 15, fontWeight: '800' },
  statusRow: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusLabel: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill },
  activeBadge: { backgroundColor: '#E8EFE7' },
  cancelledBadge: { backgroundColor: '#FBE9E7' },
  statusText: { fontSize: 11, fontWeight: '700' },
  activeText: { color: theme.colors.success },
  cancelledText: { color: theme.colors.danger },
  progressTrack: {
    height: 5,
    marginTop: 10,
    overflow: 'hidden',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.line,
  },
  progressFill: {
    height: '100%',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.success,
  },
  cancelledNote: { marginTop: 8, color: theme.colors.danger, fontSize: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 13, backgroundColor: theme.colors.line },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  itemName: { flex: 1, color: theme.colors.ink, fontSize: 13 },
  itemQuantity: { color: theme.colors.muted, fontSize: 12 },
  deliveryAddress: {
    marginTop: 11,
    color: theme.colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  detailsLink: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  detailsLinkText: {
    color: theme.colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  detailsLinkArrow: {
    color: theme.colors.primary,
    fontSize: 18,
    lineHeight: 18,
  },
});