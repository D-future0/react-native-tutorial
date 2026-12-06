import { router } from 'expo-router';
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
import { useAuthStore } from '../../src/features/auth/store';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationInbox,
} from '../../src/features/notifications/inbox-hooks';
import { theme } from '../../src/theme';

export default function NotificationsScreen() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const inbox = useNotificationInbox();
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();
  const items = inbox.data?.pages.flatMap((page) => page.items) ?? [];
  const mutationError = markRead.error ?? markAllRead.error;

  if (!accessToken) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <EmptyState
          title="Sign in to view notifications"
          description="Your order updates are saved to your account."
          action={
            <Button
              title="Go to your account"
              onPress={() => router.navigate('/(tabs)/profile')}
            />
          }
        />
      </SafeAreaView>
    );
  }

  if (inbox.isLoading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <LoadingState label="Loading your notifications…" />
      </SafeAreaView>
    );
  }

  if (inbox.isError) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ErrorState
          message="Your notifications could not be loaded."
          onRetry={() => void inbox.refetch()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate('/(tabs)/profile')}
        >
          <Text style={styles.back}>‹  Account</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={markAllRead.isPending}
          onPress={() => markAllRead.mutate()}
        >
          <Text style={styles.markAll}>Mark all read</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>YOUR UPDATES</Text>
        <Text style={styles.title}>Notifications</Text>
        {mutationError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            Could not update your notifications. Please try again.
          </Text>
        ) : null}
        {items.length === 0 ? (
          <EmptyState
            title="No notifications yet"
            description="Order updates will appear here."
          />
        ) : (
          items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.message}${item.readAt ? '' : '. Unread'}`}
              onPress={() => {
                const openOrder = () =>
                  router.push({
                    pathname: '/orders/[id]',
                    params: { id: item.data.orderId },
                  });
                if (item.readAt === null) {
                  markRead.mutate(item.id, { onSuccess: openOrder });
                } else {
                  openOrder();
                }
              }}
              style={[styles.card, item.readAt === null && styles.unreadCard]}
            >
              <View style={styles.titleRow}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                {item.readAt === null ? <View style={styles.unreadDot} /> : null}
              </View>
              <Text style={styles.message}>{item.message}</Text>
              <Text style={styles.date}>
                {new Date(item.createdAt).toLocaleString()}
              </Text>
            </Pressable>
          ))
        )}
        {inbox.hasNextPage ? (
          <Button
            title="Load more"
            variant="secondary"
            loading={inbox.isFetchingNextPage}
            onPress={() => void inbox.fetchNextPage()}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    minHeight: 56,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  markAll: { color: theme.colors.primary, fontSize: 12, fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36, gap: 12 },
  eyebrow: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  title: {
    marginBottom: 8,
    color: theme.colors.ink,
    fontSize: 28,
    fontWeight: '800',
  },
  card: {
    padding: 16,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  unreadCard: { borderColor: theme.colors.primary },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { flex: 1, color: theme.colors.ink, fontSize: 15, fontWeight: '700' },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
  },
  message: { marginTop: 6, color: theme.colors.muted, fontSize: 13, lineHeight: 19 },
  date: { marginTop: 9, color: theme.colors.muted, fontSize: 11 },
  error: { color: theme.colors.danger, fontSize: 12, lineHeight: 18 },
});
