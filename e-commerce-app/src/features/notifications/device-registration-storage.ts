import * as SecureStore from 'expo-secure-store';
import { createDeviceRegistrationStorage } from './device-registration-storage-core';

const storage = createDeviceRegistrationStorage({
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
});

export const getDeviceRegistration = storage.getRegistration;
export const saveDeviceRegistration = storage.saveRegistration;
export const clearDeviceRegistration = storage.clearRegistration;
export const getPendingTokenDeactivations = storage.getPendingDeactivations;
export const enqueuePendingTokenDeactivation = storage.enqueueDeactivation;
export const removePendingTokenDeactivation = storage.removeDeactivation;
