import * as SecureStore from 'expo-secure-store';
import { createPendingOrderStore } from './pending-order';

const PENDING_ORDER_KEY = 'shoppi_pending_order';

const pendingOrderStore = createPendingOrderStore({
  getItem: () => SecureStore.getItemAsync(PENDING_ORDER_KEY),
  setItem: (value) => SecureStore.setItemAsync(PENDING_ORDER_KEY, value),
  removeItem: () => SecureStore.deleteItemAsync(PENDING_ORDER_KEY),
});

export const getPendingOrderRequest = pendingOrderStore.get;
export const savePendingOrderRequest = pendingOrderStore.save;
export const clearPendingOrderRequest = pendingOrderStore.clear;
export const resumePendingOrderRecoveryForUser =
  pendingOrderStore.resumeAfterAuthentication;
export { pendingOrderStore };
