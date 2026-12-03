import { router } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import EmptyState from '../../src/components/EmptyState';
import ErrorState from '../../src/components/ErrorState';
import LoadingState from '../../src/components/LoadingState';
import SensitiveScreenFallback from '../../src/components/SensitiveScreenFallback';
import { useAuthStore } from '../../src/features/auth/store';
import { useSensitiveScreenProtection } from '../../src/features/lib/sensitive-screen-protection';
import {
  useStaffOrders,
  useUpdateOrderStatus,
} from '../../src/features/orders/hooks';
import {
  getAllowedNextOrderStatuses,
  ORDER_STATUS_LABELS,
} from '../../src/features/orders/order-status';
import type { OrderStatus } from '../../src/features/orders/order-status';
import { formatPrice, theme } from '../../src/theme';

export default function StaffOrdersScreen() {
  const protectionStatus = useSensitiveScreenProtection('orders');
  const accessToken = useAuthStore((state) => state.accessToken);
  const userRole = useAuthStore((state) => state.userRole);
  const {
    data: orders,
    isLoading,
    isError,
    error,
    refetch,
  } = useStaffOrders();
  const updateStatus = useUpdateOrderStatus();
  const [updateError, setUpdateError] = useState<string | null>(null);

  async function changeStatus(orderId: string, status: OrderStatus) {
    setUpdateError(null);
    try {
      await updateStatus.mutateAsync({ orderId, status });
    } catch (error) {
      setUpdateError(
        error instanceof Error ? error.message : 'Could not update order status.',
      );
    }
  }

  if (protectionStatus !== 'protected') {
    return (
      <SensitiveScreenFallback
        status={protectionStatus}
        onExit={() => router.back()}
      />
    );
  }

  if (!accessToken || userRole !== 'staff') {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <EmptyState
          title="Staff access required"
          description="Sign in with an authorized staff account to manage orders."
          action={<Button title="Back to account" onPress={() => router.back()} />}
        />
      </SafeAreaView>
    );
  }

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <LoadingState label="Loading customer orders…" />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ErrorState
          message={
            error instanceof Error
              ? error.message
              : 'Customer orders could not be loaded.'
          }
          onRetry={() => void refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.back}>‹  Account</Text>
        </Pressable>
        <Text style={styles.eyebrow}>STAFF</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Manage orders</Text>
        <Text style={styles.subtitle}>
          Review purchases and advance each order through its allowed status.
        </Text>

        {updateError ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {updateError}
          </Text>
        ) : null}

        {!orders?.length ? (
          <EmptyState
            title="No orders to manage"
            description="Customer orders will appear here after checkout."
          />
        ) : (
          orders.map((order, index) => {
            const nextStatuses = getAllowedNextOrderStatuses(order.status);
            return (
              <View
                key={order.id}
                style={[
                  styles.orderCard,
                  index === 0 ? styles.firstOrderCard : styles.nextOrderCard,
                ]}
              >
                <View style={styles.orderHeader}>
                  <View style={styles.orderIdentity}>
                    <Text style={styles.orderLabel}>ORDER</Text>
                    <Text style={styles.orderId}>{order.id.slice(0, 12)}</Text>
                    <Text style={styles.customerEmail}>
                      {order.customerEmail ?? 'Customer account unavailable'}
                    </Text>
                  </View>
                  <Text style={styles.orderTotal}>
                    {formatPrice(order.totalCents)}
                  </Text>
                </View>

                <View style={styles.statusRow}>
                  <Text style={styles.statusLabel}>CURRENT STATUS</Text>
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

                <View style={styles.divider} />
                {order.items.map((item, itemIndex) => (
                  <View
                    key={`${item.productId}-${itemIndex}`}
                    style={styles.itemRow}
                  >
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

                {nextStatuses.length > 0 ? (
                  <View style={styles.actions}>
                    {nextStatuses.map((status) => (
                      <Button
                        key={status}
                        title={
                          status === 'cancelled'
                            ? 'Cancel order'
                            : `Mark ${ORDER_STATUS_LABELS[status].toLowerCase()}`
                        }
                        variant={status === 'cancelled' ? 'quiet' : 'primary'}
                        loading={
                          updateStatus.isPending &&
                          updateStatus.variables?.orderId === order.id &&
                          updateStatus.variables.status === status
                        }
                        disabled={updateStatus.isPending}
                        onPress={() => void changeStatus(order.id, status)}
                        style={styles.actionButton}
                      />
                    ))}
                  </View>
                ) : null}
                <Text style={styles.createdAt}>
                  Placed {new Date(order.createdAt).toLocaleDateString()}
                </Text>
              </View>
            );
          })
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
  eyebrow: {
    color: theme.colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 },
  title: {
    color: theme.colors.ink,
    fontSize: 29,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  subtitle: { marginTop: 6, color: theme.colors.muted, fontSize: 14 },
  error: {
    marginTop: 16,
    color: theme.colors.danger,
    fontSize: 13,
    lineHeight: 19,
  },
  orderCard: {
    padding: 16,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
  },
  firstOrderCard: { marginTop: 23 },
  nextOrderCard: { marginTop: 13 },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  orderIdentity: { flex: 1 },
  orderLabel: {
    color: theme.colors.muted,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  orderId: { marginTop: 4, color: theme.colors.ink, fontSize: 14, fontWeight: '700' },
  customerEmail: { marginTop: 5, color: theme.colors.muted, fontSize: 12 },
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
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 13,
    backgroundColor: theme.colors.line,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  itemName: { flex: 1, color: theme.colors.ink, fontSize: 13 },
  itemQuantity: { color: theme.colors.muted, fontSize: 12 },
  deliveryAddress: {
    marginTop: 11,
    color: theme.colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  actions: { gap: 8, marginTop: 16 },
  actionButton: { minHeight: 44 },
  createdAt: { marginTop: 12, color: theme.colors.muted, fontSize: 11 },
});
