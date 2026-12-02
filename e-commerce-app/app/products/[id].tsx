import { router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import ErrorState from '../../src/components/ErrorState';
import LoadingState from '../../src/components/LoadingState';
import ProductImage from '../../src/components/ProductImage';
import { useCartStore } from '../../src/features/cart/store';
import { useAddedFeedback } from '../../src/features/cart/use-added-feedback';
import { useNetworkOnline } from '../../src/features/lib/network-manager';
import { useProduct } from '../../src/features/products/hooks';
import { isConfirmedProductUnavailable } from '../../src/features/products/product-availability';
import type { Product } from '../../src/features/types';
import { formatPrice, theme } from '../../src/theme';

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const productId = Array.isArray(id) ? id[0] : id;
  const {
    data: product,
    isLoading,
    isFetching,
    isStale,
    isRefetchError,
    error,
    refetch,
  } = useProduct(productId ?? '');
  const isUnavailable = isConfirmedProductUnavailable(error);
  const isOnline = useNetworkOnline();
  const addItem = useCartStore((state) => state.addItem);
  const quantityInCart = useCartStore(
    (state) =>
      state.items.find((item) => item.productId === productId)?.quantity ?? 0,
  );
  const { isAdded, showAdded } = useAddedFeedback();

  if (isLoading && !product) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <LoadingState
          label={
            isOnline
              ? 'Opening this find…'
              : 'You’re offline and this product is not saved on this device.'
          }
        />
      </SafeAreaView>
    );
  }

  if (!product) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.backRow}>
          <Pressable onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.backText}>‹  Back</Text>
          </Pressable>
        </View>
        <ErrorState
          message={
            isUnavailable
              ? 'This product is no longer available.'
              : error instanceof Error
                ? error.message
                : 'This product could not be found.'
          }
          onRetry={() => void refetch()}
        />
      </SafeAreaView>
    );
  }

  function handleAdd(productToAdd: Product) {
    if (!isUnavailable && addItem(productToAdd)) {
      showAdded();
    }
  }

  const outOfStock = product.stockQuantity <= 0;
  const stockLimitReached = quantityInCart >= product.stockQuantity;
  const cacheNoticeText = !isOnline
    ? 'Offline—showing saved details. Stock may have changed.'
    : 'Showing saved details that may be out of date.';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.backRow}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={16} color={theme.colors.ink} />
          <Text style={styles.backText}>Back to shop</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open your bag"
          onPress={() => router.push('/(tabs)/cart')}
          style={styles.bagButton}
        >
          <Feather name="shopping-bag" size={20} color={theme.colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <ProductImage
          imageUrl={product.imageUrl}
          name={product.name}
          style={styles.image}
        />
        <Text style={styles.eyebrow}>THE GOOD STUFF</Text>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{product.name}</Text>
          <Text style={styles.price}>{formatPrice(product.priceCents)}</Text>
        </View>
        <Text style={styles.description}>
          {product.description ?? 'Thoughtfully chosen for everyday use and made to be kept.'}
        </Text>
        <Text style={styles.stock}>
          {isUnavailable
            ? 'No longer available'
            : outOfStock
              ? 'Out of stock'
              : `${product.stockQuantity} available`}
        </Text>
        {!isRefetchError && (!isOnline || (isStale && !isFetching)) ? (
          <View
            accessible
            accessibilityLabel={cacheNoticeText}
            accessibilityLiveRegion="polite"
            style={styles.cacheNotice}
          >
            <Feather
              name={isOnline ? 'info' : 'wifi-off'}
              size={15}
              accessible={false}
              color={isOnline ? theme.colors.muted : theme.colors.primary}
            />
            <Text style={styles.cacheNoticeText}>
              {cacheNoticeText}
            </Text>
          </View>
        ) : null}
        {isUnavailable ? (
          <View accessibilityLiveRegion="polite" style={styles.refreshWarning}>
            <Text style={styles.refreshText}>
              This product is no longer available. Saved details are shown for
              reference only.
            </Text>
          </View>
        ) : isRefetchError ? (
          <View style={styles.refreshWarning}>
            <Text style={styles.refreshText}>
              Couldn’t refresh this product. Showing saved details; current
              availability could not be confirmed.
            </Text>
            <Pressable onPress={() => void refetch()} accessibilityRole="button">
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.detailCard}>
          <Text style={styles.detailTitle}>Good things, considered</Text>
          <Text style={styles.detailCopy}>
            A practical, considered pick from our everyday collection. Add it to
            your bag whenever you’re ready.
          </Text>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Button
          title={
            isUnavailable
              ? 'No longer available'
              : isAdded
              ? 'Added to bag ✓'
              : outOfStock
                ? 'Out of stock'
                : stockLimitReached
                  ? 'Stock limit reached'
                  : 'Add to bag'
          }
          accessibilityLabel={
            isUnavailable
              ? `${product.name} is no longer available`
              : isAdded
                ? `${product.name} added to bag`
                : `Add ${product.name} to bag`
          }
          accessibilityLiveRegion="polite"
          onPress={() => handleAdd(product)}
          disabled={isUnavailable || outOfStock || stockLimitReached}
          style={styles.addButton}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/(tabs)/cart')}
          style={styles.viewBag}
        >
          <Text style={styles.viewBagText}>View bag</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  backRow: {
    minHeight: 56,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backText: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  bagButton: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { paddingHorizontal: 20, paddingBottom: 22 },
  image: {
    width: '100%',
    height: 350,
    borderRadius: theme.radius.large,
    marginBottom: 24,
  },
  eyebrow: { color: theme.colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  titleRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { flex: 1, color: theme.colors.ink, fontSize: 27, fontWeight: '700', letterSpacing: -0.8 },
  price: { paddingTop: 5, color: theme.colors.primary, fontSize: 18, fontWeight: '800' },
  description: { marginTop: 14, color: theme.colors.muted, fontSize: 15, lineHeight: 23 },
  stock: { marginTop: 10, color: theme.colors.primary, fontSize: 12, fontWeight: '700' },
  refreshWarning: {
    marginTop: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: theme.radius.small,
    backgroundColor: '#EFEEE7',
  },
  refreshText: { flex: 1, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  retryText: { color: theme.colors.primary, fontSize: 12, fontWeight: '700' },
  cacheNotice: {
    marginTop: 12,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: theme.radius.small,
    backgroundColor: '#EFEEE7',
  },
  cacheNoticeText: { color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  detailCard: {
    marginTop: 22,
    padding: 18,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surfaceMuted,
  },
  detailTitle: { color: theme.colors.ink, fontSize: 14, fontWeight: '700' },
  detailCopy: { marginTop: 7, color: theme.colors.muted, fontSize: 13, lineHeight: 20 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.line,
    backgroundColor: theme.colors.background,
  },
  addButton: { flex: 1 },
  viewBag: { paddingHorizontal: 7, paddingVertical: 12 },
  viewBagText: { color: theme.colors.primary, fontSize: 13, fontWeight: '700' },
});