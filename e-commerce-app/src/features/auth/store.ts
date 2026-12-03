import { create } from 'zustand';
import type { UserRole } from '../types';

interface AuthStore {
  accessToken: string | null;
  userId: string | null;
  userRole: UserRole | null;
  isHydrated: boolean;
  setAccessToken: (accessToken: string | null) => void;
  setAuthenticatedSession: (
    accessToken: string,
    userId: string,
    userRole: UserRole,
  ) => void;
  setHydrated: (isHydrated: boolean) => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  accessToken: null,
  userId: null,
  userRole: null,
  isHydrated: false,
  setAccessToken: (accessToken) =>
    set((state) => ({
      accessToken,
      userId: accessToken === null ? null : state.userId,
      userRole: accessToken === null ? null : state.userRole,
    })),
  setAuthenticatedSession: (accessToken, userId, userRole) =>
    set({ accessToken, userId, userRole }),
  setHydrated: (isHydrated) => set({ isHydrated }),
}));
