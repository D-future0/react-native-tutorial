import { create } from 'zustand';

interface AuthStore {
  accessToken: string | null;
  userId: string | null;
  isHydrated: boolean;
  setAccessToken: (accessToken: string | null) => void;
  setAuthenticatedSession: (accessToken: string, userId: string) => void;
  setHydrated: (isHydrated: boolean) => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  accessToken: null,
  userId: null,
  isHydrated: false,
  setAccessToken: (accessToken) =>
    set((state) => ({
      accessToken,
      userId: accessToken === null ? null : state.userId,
    })),
  setAuthenticatedSession: (accessToken, userId) =>
    set({ accessToken, userId }),
  setHydrated: (isHydrated) => set({ isHydrated }),
}));
