import AsyncStorage from '@react-native-async-storage/async-storage';
import { createPendingOrderStore } from './pending-order';

const PENDING_ORDER_KEY = 'shoppi_pending_order';

const pendingOrderStore = createPendingOrderStore({
  getItem: () => AsyncStorage.getItem(PENDING_ORDER_KEY),
  setItem: (value) => AsyncStorage.setItem(PENDING_ORDER_KEY, value),
  removeItem: () => AsyncStorage.removeItem(PENDING_ORDER_KEY),
});

export const getPendingOrderRequest = pendingOrderStore.get;
export const savePendingOrderRequest = pendingOrderStore.save;
export const clearPendingOrderRequest = pendingOrderStore.clear;
export const resumePendingOrderRecoveryForUser =
  pendingOrderStore.resumeAfterAuthentication;
