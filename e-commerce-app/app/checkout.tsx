import { router, useFocusEffect } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  KeyboardAvoidingView,
  Linking,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../src/components/Button';
import EmptyState from '../src/components/EmptyState';
import SensitiveScreenFallback from '../src/components/SensitiveScreenFallback';
import { ApiError } from '../src/features/lib/api-client';
import { cartProductsQueryKey } from '../src/features/cart/background-refresh';
import { useCartStore } from '../src/features/cart/store';
import { useCreateOrder } from '../src/features/orders/hooks';
import { useAuthStore } from '../src/features/auth/store';
import { appLifecycleManager } from '../src/features/lib/app-lifecycle';
import { useSensitiveScreenProtection } from '../src/features/lib/sensitive-screen-protection';
import { useNetworkOnline } from '../src/features/lib/network-manager';
import {
  getPendingOrderRequest,
} from '../src/features/orders/pending-order-storage';
import {
  clearPendingOrderWithBackgroundRecovery,
  restorePendingOrderBackgroundTaskRegistration,
  savePendingOrderWithBackgroundRecovery,
} from '../src/features/orders/pending-order-background-task';
import { reconcilePendingOrder } from '../src/features/orders/pending-order-recovery';
import { fetchCurrentUser } from '../src/features/auth/api';
import type { PendingOrderRequest } from '../src/features/orders/pending-order';
import { fetchOrderByIdempotencyKey } from '../src/features/orders/api';
import { formatPrice, theme } from '../src/theme';
import {
  getCurrentAddress,
  LocationLookupError,
} from '../src/services/location.service';

export default function CheckoutScreen() {
  const protectionStatus = useSensitiveScreenProtection('checkout');
  const items = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clearCart);
  const refreshError = useCartStore((state) => state.refreshError);
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const isOnline = useNetworkOnline();
  const { mutateAsync, isPending } = useCreateOrder();
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [locationRetry, setLocationRetry] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const locationRequestId = useRef(0);
  const addressRevision = useRef(0);
  const orderSubmissionInProgress = useRef(false);
  const pendingOrderRequest = useRef<PendingOrderRequest | null>(null);
  const [hasPendingOrder, setHasPendingOrder] = useState(false);
  const [pendingOrderStatus, setPendingOrderStatus] = useState<
    'checking' | 'none' | 'needs-retry' | 'error' | 'account-mismatch'
  >('checking');
  const [checkedAccessToken, setCheckedAccessToken] = useState<string | null>(
    null,
  );
  const effectivePendingOrderStatus =
    checkedAccessToken === accessToken
      ? pendingOrderStatus
      : accessToken
        ? 'checking'
        : 'none';
  const [pendingOrderMessage, setPendingOrderMessage] = useState<string | null>(
    null,
  );
  const isFocused = useRef(false);
  const hasActiveLookup = useRef(false);
  const wasInterrupted = useRef(false);
  const permissionDeniedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (!accessToken) {
      pendingOrderRequest.current = null;
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setHasPendingOrder(false);
        setPendingOrderStatus('none');
        setPendingOrderMessage(null);
        setCheckedAccessToken(null);
      });
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      const pending = await getPendingOrderRequest();
      if (cancelled) return;
      if (!pending) {
        setHasPendingOrder(false);
        setPendingOrderStatus('none');
        setPendingOrderMessage(null);
        setCheckedAccessToken(accessToken);
        return;
      }

      pendingOrderRequest.current = pending;
      setHasPendingOrder(true);
      const recovery = await reconcilePendingOrder({
        accessToken,
        force: true,
      });
      void restorePendingOrderBackgroundTaskRegistration(userId).catch(
        (error: unknown) => {
          console.error(
            'Could not restore pending checkout background recovery after a foreground check.',
            error,
          );
        },
      );
      if (cancelled) return;
      if (recovery.status === 'account-mismatch') {
        setPendingOrderStatus('account-mismatch');
        setPendingOrderMessage(
          'A previous checkout belongs to a different account. Sign in to that account to recover it before placing another order.',
        );
        setCheckedAccessToken(accessToken);
        return;
      }

      if (recovery.status === 'found') {
        await clearPendingOrderWithBackgroundRecovery().catch(
          (error: unknown) => {
            console.error('Could not clear the recovered checkout request.', error);
          },
        );
        if (cancelled) return;
        pendingOrderRequest.current = null;
        clearCart();
        router.replace({ pathname: '/orders', params: { placed: recovery.orderId } });
        return;
      }
      const requiresAuthentication =
        recovery.status === 'no-session' ||
        recovery.status === 'auth-required';
      const recoveryStopped =
        recovery.status === 'retry-exhausted' ||
        recovery.status === 'permanently-unrecoverable';
      setPendingOrderStatus(
        requiresAuthentication || recoveryStopped ? 'error' : 'needs-retry',
      );
      setPendingOrderMessage(
        requiresAuthentication
          ? 'Your session needs attention. Sign in again, then check the order status before retrying.'
          : recoveryStopped
            ? 'Automatic status checks have stopped. Check the order status again before retrying the saved request.'
            : recovery.status === 'not-found'
              ? 'No completed order was found. You can safely retry the saved request with the same idempotency key.'
              : 'Checkout status is pending. You can check again or retry using the same idempotency key.',
      );
      setCheckedAccessToken(accessToken);
    })().catch((error: unknown) => {
      if (cancelled) return;
      setPendingOrderStatus('error');
      setPendingOrderMessage(
        error instanceof Error
          ? `The saved checkout could not be recovered: ${error.message}`
          : 'The saved checkout could not be recovered. Try again before placing another order.',
      );
      setCheckedAccessToken(accessToken);
    });

    return () => {
      cancelled = true;
    };
  }, [accessToken, clearCart, userId]);

  useFocusEffect(
    useCallback(() => {
      isFocused.current = true;
      setLocationLoading(false);
      if (wasInterrupted.current) {
        setLocationRetry(true);
        setLocationNotice(
          'Location lookup was interrupted when checkout lost focus. Retry or enter your address manually.',
        );
        wasInterrupted.current = false;
      }

      return () => {
        isFocused.current = false;
        if (hasActiveLookup.current) {
          locationRequestId.current += 1;
          hasActiveLookup.current = false;
          wasInterrupted.current = true;
        }
      };
    }, []),
  );

  useEffect(() => {
    const unsubscribe = appLifecycleManager.subscribe((event) => {
      if (event.type === 'background' && hasActiveLookup.current) {
        locationRequestId.current += 1;
        hasActiveLookup.current = false;
        wasInterrupted.current = true;
        setLocationLoading(false);
        setLocationRetry(true);
        setLocationNotice(
          'Location lookup was interrupted when the app went into the background. Retry or enter your address manually.',
        );
      } else if (
        event.type === 'stateChange' &&
        event.currentState === 'active' &&
        permissionDeniedRef.current
      ) {
        permissionDeniedRef.current = false;
        setPermissionDenied(false);
      }
    });

    return unsubscribe;
  }, []);

  const totalCents = items.reduce(
    (sum, item) => sum + item.priceCents * item.quantity,
    0,
  );
  const hasUnavailableItems = items.some(
    (item) =>
      item.available === false ||
      (item.stockQuantity !== undefined && item.quantity > item.stockQuantity),
  );

  async function handleUseCurrentLocation() {
    const requestId = ++locationRequestId.current;
    const addressRevisionAtStart = addressRevision.current;
    hasActiveLookup.current = true;
    setLocationLoading(true);
    setLocationRetry(false);
    setLocationNotice(null);

    try {
      const locationResult = await getCurrentAddress();
      if (requestId !== locationRequestId.current || !isFocused.current) return;
      if (addressRevisionAtStart !== addressRevision.current) {
        setLocationNotice(
          'Your address was edited while location was loading, so your changes were kept.',
        );
        return;
      }
      if (!locationResult.formattedAddress) {
        setLocationRetry(
          locationResult.geocodingError === 'reverse-geocoding-failed',
        );
        setLocationNotice(
          locationResult.geocodingError === 'no-address'
            ? 'Your location was found, but no street address was available. Enter it manually.'
            : 'Your location was found, but it could not be converted to an address. Enter it manually or retry.',
        );
        return;
      }
      setDeliveryAddress(locationResult.formattedAddress);
      setAddressError(null);
      setLocationRetry(false);
      setLocationNotice('Address suggested from your current location. Please verify it.');
    } catch (error) {
      if (requestId !== locationRequestId.current || !isFocused.current) return;
      if (error instanceof LocationLookupError) {
        setLocationNotice(error.message);
        setLocationRetry(
          error.code === 'timeout' || error.code === 'services-disabled',
        );
        if (error.code === 'permission-denied') {
          permissionDeniedRef.current = true;
          setPermissionDenied(true);
        }
      } else {
        setLocationRetry(true);
        setLocationNotice(
          error instanceof Error
            ? error.message
            : 'Couldn’t get your location. Enter your address manually or try again.',
        );
      }
    } finally {
      if (requestId === locationRequestId.current) {
        hasActiveLookup.current = false;
        setLocationLoading(false);
      }
    }
  }

  async function openLocationSettings() {
    try {
      await Linking.openSettings();
    } catch {
      setLocationNotice(
        'Couldn’t open device settings. You can still enter your delivery address manually.',
      );
    }
  }

  async function submitPendingOrder(request: PendingOrderRequest) {
    if (orderSubmissionInProgress.current) return;
    orderSubmissionInProgress.current = true;
    setSubmitError(null);
    setPendingOrderStatus('checking');
    setPendingOrderMessage(null);
    if (request.userId !== userId) {
      setPendingOrderStatus('account-mismatch');
      setPendingOrderMessage(
        'A previous checkout belongs to a different account. Sign in to that account to recover it before placing another order.',
      );
      orderSubmissionInProgress.current = false;
      return;
    }
    if (!isOnline) {
      setSubmitError(
        'You’re offline. Your bag is saved, but orders are not queued. Reconnect to place your order.',
      );
      setPendingOrderStatus('needs-retry');
      setPendingOrderMessage(
        'You’re offline. Reconnect, check the order status, then retry the saved request if no order was found.',
      );
      orderSubmissionInProgress.current = false;
      return;
    }
    try {
      const order = await mutateAsync({
        input: request.input,
        idempotencyKey: request.idempotencyKey,
      });
      await finishOrder(order.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try {
          await queryClient.refetchQueries({
            queryKey: cartProductsQueryKey,
            type: 'active',
          });
        } catch (refreshError) {
          console.error('Could not refresh the bag after an order conflict.', refreshError);
        }
      }
      if (error instanceof ApiError && error.status < 500 && accessToken) {
        try {
          const order = await fetchOrderByIdempotencyKey(
            accessToken,
            request.idempotencyKey,
          );
          await finishOrder(order.id);
          return;
        } catch (lookupError) {
          if (!(lookupError instanceof ApiError) || lookupError.status !== 404) {
            setPendingOrderStatus('error');
            setPendingOrderMessage(
              'The server rejected the request, but its final status could not be confirmed. Check its status before trying again.',
            );
            setSubmitError(
              error instanceof Error
                ? error.message
                : 'Your order could not be submitted.',
            );
            return;
          }
        }

        try {
          await clearPendingOrderWithBackgroundRecovery();
          pendingOrderRequest.current = null;
          setHasPendingOrder(false);
          setPendingOrderStatus('none');
          setPendingOrderMessage(null);
        } catch (storageError) {
          console.error('Could not clear the rejected checkout request.', storageError);
          setPendingOrderStatus('error');
          setPendingOrderMessage(
            'The server did not accept this order, but the saved request could not be cleared. Retry the status check before placing another order.',
          );
        }
      } else {
        setPendingOrderStatus('needs-retry');
        setPendingOrderMessage(
          'The response was interrupted. Check the order status or retry the exact saved request; the same key prevents duplicate orders.',
        );
      }
      setSubmitError(
        error instanceof Error ? error.message : 'Your order could not be submitted.',
      );
    } finally {
      orderSubmissionInProgress.current = false;
    }
  }

  async function finishOrder(orderId: string) {
    try {
      await clearPendingOrderWithBackgroundRecovery();
    } catch (error) {
      console.error('Could not clear the completed checkout request.', error);
    }
    pendingOrderRequest.current = null;
    setHasPendingOrder(false);
    setPendingOrderStatus('none');
    setPendingOrderMessage(null);
    clearCart();
    router.replace({ pathname: '/orders', params: { placed: orderId } });
  }

  async function placeOrder() {
    if (
      orderSubmissionInProgress.current ||
      effectivePendingOrderStatus !== 'none'
    ) return;
    setSubmitError(null);
    if (!isOnline) {
      setSubmitError(
        'You’re offline. Your bag is saved, but orders are not queued. Reconnect to place your order.',
      );
      return;
    }
    const confirmedAddress = deliveryAddress.trim();
    if (!confirmedAddress) {
      setAddressError('Enter a delivery address to continue.');
      return;
    }
    if (confirmedAddress.length > 500) {
      setAddressError('The delivery address must be 500 characters or fewer.');
      return;
    }
    setAddressError(null);
    if (!accessToken) return;

    const request: PendingOrderRequest = {
      userId: '',
      idempotencyKey: Crypto.randomUUID(),
      input: {
        items: items.map(({ productId, quantity }) => ({ productId, quantity })),
        expectedTotalCents: totalCents,
        deliveryAddress: confirmedAddress,
      },
    };
    orderSubmissionInProgress.current = true;
    setPendingOrderStatus('checking');
    try {
      const user = await fetchCurrentUser(accessToken);
      request.userId = user.id;
      await savePendingOrderWithBackgroundRecovery(request);
      pendingOrderRequest.current = request;
      setHasPendingOrder(true);
      setCheckedAccessToken(accessToken);
    } catch (error) {
      orderSubmissionInProgress.current = false;
      setPendingOrderStatus('none');
      setSubmitError(
        error instanceof Error
          ? `Could not securely save the pending checkout: ${error.message}`
          : 'Could not securely save the pending checkout. No order was submitted.',
      );
      return;
    }
    orderSubmissionInProgress.current = false;
    await submitPendingOrder(request);
  }

  async function checkPendingOrder() {
    const pending = pendingOrderRequest.current;
    if (!pending || !accessToken || orderSubmissionInProgress.current) return;
    orderSubmissionInProgress.current = true;
    setPendingOrderStatus('checking');
    setPendingOrderMessage(null);
    try {
      const recovery = await reconcilePendingOrder({
        accessToken,
        force: true,
      });
      void restorePendingOrderBackgroundTaskRegistration(userId).catch(
        (error: unknown) => {
          console.error(
            'Could not restore pending checkout background recovery after a foreground check.',
            error,
          );
        },
      );
      if (recovery.status === 'account-mismatch') {
        setPendingOrderStatus('account-mismatch');
        setPendingOrderMessage(
          'A previous checkout belongs to a different account. Sign in to that account to recover it before placing another order.',
        );
        return;
      }
      if (recovery.status === 'found') {
        await finishOrder(recovery.orderId);
      } else if (
        recovery.status === 'auth-required' ||
        recovery.status === 'no-session'
      ) {
        setPendingOrderStatus('error');
        setPendingOrderMessage(
          'Your session needs attention. Sign in again, then check the order status before retrying.',
        );
      } else if (
        recovery.status === 'retry-exhausted' ||
        recovery.status === 'permanently-unrecoverable'
      ) {
        setPendingOrderStatus('error');
        setPendingOrderMessage(
          'Automatic status checks have stopped. Check the order status again before retrying the saved request.',
        );
      } else if (recovery.status === 'not-found') {
        setPendingOrderStatus('needs-retry');
        setPendingOrderMessage(
          'No completed order was found. You can safely retry the saved request with the same idempotency key.',
        );
      } else {
        setPendingOrderStatus('needs-retry');
        setPendingOrderMessage(
          'Checkout status is being reconciled. Retry the status check shortly.',
        );
      }
    } catch (error) {
        setPendingOrderStatus('error');
        setPendingOrderMessage(
          error instanceof Error
            ? `The previous order status could not be checked: ${error.message}`
            : 'The previous order status could not be checked. Try again before placing another order.',
        );
    } finally {
      orderSubmissionInProgress.current = false;
    }
  }

  async function retryPendingOrder() {
    const request = pendingOrderRequest.current;
    if (request) await submitPendingOrder(request);
  }

  if (protectionStatus !== 'protected') {
    return (
      <SensitiveScreenFallback
        status={protectionStatus}
        onExit={() => router.back()}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : Platform.OS === 'android'
              ? 'height'
              : undefined
        }
        style={styles.keyboardAvoiding}
      >
        <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.back}>‹  Your bag</Text>
        </Pressable>
        <Text style={styles.step}>CHECKOUT</Text>
      </View>

      {items.length === 0 ? (
        <EmptyState
          title="Nothing to check out"
          description="Your bag is empty. Find something you love and come back here."
          action={
            <Button title="Back to the collection" onPress={() => router.replace('/')} />
          }
        />
      ) : (
        <>
          <ScrollView
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
          >
            <Text style={styles.eyebrow}>ALMOST YOURS</Text>
            <Text style={styles.title}>A good choice.</Text>
            <Text style={styles.copy}>
              Review your finds and confirm where you’d like them delivered.
            </Text>

            <View style={styles.addressSection}>
              <Text style={styles.addressLabel}>DELIVERY ADDRESS</Text>
              <Text style={styles.addressHint}>
                Your device can suggest an address, or you can enter one manually.
              </Text>
              <TextInput
                accessibilityLabel="Delivery address"
                multiline
                maxLength={500}
                onChangeText={(value) => {
                  addressRevision.current += 1;
                  setDeliveryAddress(value);
                  if (addressError) setAddressError(null);
                }}
                placeholder="Street, city, region, postal code"
                placeholderTextColor={theme.colors.muted}
                returnKeyType="default"
                style={styles.addressInput}
                textAlignVertical="top"
                value={deliveryAddress}
              />
              {addressError ? <Text style={styles.error}>{addressError}</Text> : null}
              {permissionDenied ? (
                <Button
                  title="Open location settings"
                  variant="secondary"
                  onPress={() => void openLocationSettings()}
                  style={styles.locationButton}
                />
              ) : (
                <Button
                  title={
                    locationLoading
                      ? 'Getting your location…'
                      : locationRetry
                        ? 'Retry location'
                        : 'Use my current location'
                  }
                  variant="secondary"
                  loading={locationLoading}
                  disabled={locationLoading}
                  onPress={() => void handleUseCurrentLocation()}
                  style={styles.locationButton}
                />
              )}
              {locationNotice ? (
                <Text accessibilityLiveRegion="polite" style={styles.locationNotice}>
                  {locationNotice}
                </Text>
              ) : null}
              <Text style={styles.addressDisclaimer}>
                Location is only a suggestion. Check the address before placing your order.
              </Text>
            </View>

            <View style={styles.itemList}>
              {items.map((item) => (
                <View key={item.productId} style={styles.itemRow}>
                  <View style={styles.itemInfo}>
                    <Text style={styles.itemName}>{item.name}</Text>
                    <Text style={styles.itemQuantity}>
                      Qty {item.quantity}
                      {item.available === false
                        ? ' · Out of stock'
                        : item.stockQuantity !== undefined &&
                            item.quantity > item.stockQuantity
                          ? ` · Only ${item.stockQuantity} available`
                          : ''}
                    </Text>
                  </View>
                  <Text style={styles.itemPrice}>
                    {formatPrice(item.priceCents * item.quantity)}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Order total</Text>
              <Text style={styles.totalValue}>{formatPrice(totalCents)}</Text>
            </View>

            <View style={styles.notice}>
              <Text style={styles.noticeMark}>i</Text>
              <Text style={styles.noticeText}>
                This demo records your order but does not process a payment.
              </Text>
            </View>

            {effectivePendingOrderStatus !== 'none' ? (
              <View style={styles.refreshWarning}>
                <Text style={styles.refreshText}>
                  {pendingOrderMessage ??
                    (effectivePendingOrderStatus === 'checking'
                      ? 'Checking for an order from an interrupted checkout…'
                      : 'A previous checkout needs to be resolved before placing another order.')}
                </Text>
                {effectivePendingOrderStatus === 'needs-retry' ? (
                  <Button
                    title="Retry previous order"
                    variant="secondary"
                    onPress={() => void retryPendingOrder()}
                    style={styles.locationButton}
                  />
                ) : null}
                {effectivePendingOrderStatus === 'error' && hasPendingOrder ? (
                  <Button
                    title="Check order status"
                    variant="secondary"
                    onPress={() => void checkPendingOrder()}
                    style={styles.locationButton}
                  />
                ) : null}
                {effectivePendingOrderStatus === 'account-mismatch' ? (
                  <Button
                    title="Go to your account"
                    variant="secondary"
                    onPress={() => router.push('/(tabs)/profile')}
                    style={styles.locationButton}
                  />
                ) : null}
              </View>
            ) : null}

            {refreshError ? (
              <View style={styles.refreshWarning}>
                <Text style={styles.refreshText}>
                  Couldn’t refresh product data: {refreshError}. Your saved
                  products and prices remain visible; the server will verify
                  stock before accepting the order.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    void queryClient.refetchQueries({
                      queryKey: cartProductsQueryKey,
                      type: 'active',
                    })
                  }
                >
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : null}
            {!isOnline ? (
              <View style={styles.refreshWarning}>
                <Text style={styles.refreshText}>
                  You’re offline. Your bag stays saved; orders are only submitted online and will not be queued.
                </Text>
              </View>
            ) : null}
            {hasUnavailableItems ? (
              <Text style={styles.unavailableText}>
                Update quantities or remove out-of-stock items before placing the order.
              </Text>
            ) : null}
            {!accessToken ? (
              <View style={styles.signInPrompt}>
                <Text style={styles.unavailableText}>
                  Sign in to place an order and save it to your account.
                </Text>
                <Button
                  title="Go to your account"
                  onPress={() => router.push('/(tabs)/profile')}
                />
              </View>
            ) : null}
            {submitError ? <Text style={styles.error}>{submitError}</Text> : null}
          </ScrollView>

          <View style={styles.footer}>
            <Button
              title={`Place order · ${formatPrice(totalCents)}`}
              onPress={() => void placeOrder()}
              loading={isPending || effectivePendingOrderStatus === 'checking'}
              disabled={
                isPending ||
                effectivePendingOrderStatus !== 'none' ||
                hasUnavailableItems ||
                !accessToken ||
                !isOnline
              }
            />
          </View>
        </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  keyboardAvoiding: { flex: 1 },
  header: {
    minHeight: 54,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  step: { color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  content: { paddingHorizontal: 22, paddingTop: 22, paddingBottom: 28 },
  eyebrow: { color: theme.colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  title: { marginTop: 7, color: theme.colors.ink, fontSize: 31, fontWeight: '700', letterSpacing: -1 },
  copy: { marginTop: 8, color: theme.colors.muted, fontSize: 14, lineHeight: 21 },
  addressSection: { marginTop: 26 },
  addressLabel: { color: theme.colors.ink, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  addressHint: { marginTop: 6, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  addressInput: {
    minHeight: 96,
    marginTop: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.small,
    backgroundColor: theme.colors.surface,
    color: theme.colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  locationButton: { marginTop: 10 },
  locationNotice: { marginTop: 9, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  addressDisclaimer: { marginTop: 8, color: theme.colors.muted, fontSize: 11, lineHeight: 16 },
  itemList: {
    marginTop: 26,
    paddingVertical: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.line,
  },
  itemRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.line,
  },
  itemInfo: { flex: 1 },
  itemName: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  itemQuantity: { marginTop: 4, color: theme.colors.muted, fontSize: 12 },
  itemPrice: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  totalRow: {
    marginTop: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: { color: theme.colors.ink, fontSize: 15, fontWeight: '700' },
  totalValue: { color: theme.colors.primary, fontSize: 22, fontWeight: '800' },
  notice: {
    marginTop: 22,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: theme.radius.small,
    backgroundColor: '#EFEEE7',
  },
  noticeMark: {
    width: 21,
    height: 21,
    borderRadius: theme.radius.pill,
    overflow: 'hidden',
    color: theme.colors.primary,
    backgroundColor: '#DCE4D8',
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  noticeText: { flex: 1, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  refreshWarning: {
    marginTop: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: theme.radius.small,
    backgroundColor: '#EFEEE7',
  },
  refreshText: { flex: 1, color: theme.colors.muted, fontSize: 12, lineHeight: 18 },
  retryText: { color: theme.colors.primary, fontSize: 12, fontWeight: '700' },
  unavailableText: {
    marginTop: 14,
    color: theme.colors.danger,
    fontSize: 12,
    lineHeight: 18,
  },
  signInPrompt: { marginTop: 16 },
  error: { marginTop: 15, color: theme.colors.danger, fontSize: 13, lineHeight: 19 },
  footer: {
    padding: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
});