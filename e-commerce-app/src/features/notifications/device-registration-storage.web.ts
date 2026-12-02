import AsyncStorage from '@react-native-async-storage/async-storage';
import { createDeviceRegistrationStorage } from './device-registration-storage-core';

const storage = createDeviceRegistrationStorage({
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
});

export const getDeviceRegistration = storage.getRegistration;
export const saveDeviceRegistration = storage.saveRegistration;
export const clearDeviceRegistration = storage.clearRegistration;
export const getPendingTokenDeactivations = storage.getPendingDeactivations;
export const enqueuePendingTokenDeactivation = storage.enqueueDeactivation;
export const removePendingTokenDeactivation = storage.removeDeactivation;
