import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, User } from '../types';
import { ApiError } from '../lib/api-client';
import { queryClient } from '../lib/query-client';
import {
  fetchCurrentUser,
  refreshSession,
  revokeSession,
} from './api';
import { prepareDeviceDeactivationForLogout } from '../notifications/push-notification-service';
import {
  getSessionTokens,
  removeSessionTokens,
  saveSessionTokens,
} from './session';
import { useAuthStore } from './store';
import {
  establishSession,
  logoutSession,
  refreshAccessToken,
  restoreSession,
  validateForegroundSession,
} from './session-manager';

vi.mock('../lib/api-client', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  },
  setAccessTokenRefresher: vi.fn(),
}));

vi.mock('./api', () => ({
  fetchCurrentUser: vi.fn(),
  refreshSession: vi.fn(),
  revokeSession: vi.fn(),
}));

vi.mock('./session', () => ({
  getSessionTokens: vi.fn(),
  removeSessionTokens: vi.fn(),
  saveSessionTokens: vi.fn(),
}));

vi.mock('../lib/query-client', () => ({
  queryClient: { removeQueries: vi.fn() },
}));

vi.mock('../notifications/push-notification-service', () => ({
  prepareDeviceDeactivationForLogout: vi.fn(),
}));

const user: User = {
  id: 'user-1',
  email: 'customer@example.com',
  createdAt: '2026-11-24T00:00:00.000Z',
  role: 'customer',
};

const authResponse: AuthResponse = {
  accessToken: 'new-access-token',
  refreshToken: 'new-refresh-token',
  tokenType: 'Bearer',
  expiresIn: 3600,
  user,
};

const fetchUserMock = vi.mocked(fetchCurrentUser);
const refreshMock = vi.mocked(refreshSession);
const revokeMock = vi.mocked(revokeSession);
const getTokensMock = vi.mocked(getSessionTokens);
const removeTokensMock = vi.mocked(removeSessionTokens);
const saveTokensMock = vi.mocked(saveSessionTokens);
const prepareDeviceDeactivationMock = vi.mocked(
  prepareDeviceDeactivationForLogout,
);
const removeQueriesMock = vi.mocked(queryClient.removeQueries);

describe('auth session lifecycle', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.getState().setAccessToken(null);
    getTokensMock.mockResolvedValue({
      accessToken: 'stored-access-token',
      refreshToken: 'stored-refresh-token',
    });
    fetchUserMock.mockResolvedValue(user);
    refreshMock.mockResolvedValue(authResponse);
    revokeMock.mockResolvedValue();
    prepareDeviceDeactivationMock.mockResolvedValue();
    removeQueriesMock.mockClear();
    removeTokensMock.mockResolvedValue();
    saveTokensMock.mockResolvedValue();
  });

  it('restores a valid stored session', async () => {
    await expect(restoreSession()).resolves.toBe('stored-access-token');
    expect(useAuthStore.getState().userId).toBe(user.id);
    expect(fetchUserMock).toHaveBeenCalledWith(
      'stored-access-token',
      undefined,
      false,
    );
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('logs out when foreground validation rejects the current session', async () => {
    useAuthStore.getState().setAccessToken('stored-access-token');
    fetchUserMock.mockRejectedValueOnce(new ApiError('Unauthorized', 401));

    await expect(
      validateForegroundSession('stored-access-token'),
    ).rejects.toMatchObject({ status: 401 });

    expect(fetchUserMock).toHaveBeenCalledWith('stored-access-token');
    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(revokeMock).toHaveBeenCalledWith('stored-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('does not log out a newer session after stale foreground validation fails', async () => {
    let rejectValidation!: (error: Error) => void;
    fetchUserMock.mockReturnValueOnce(
      new Promise<User>((_resolve, reject) => {
        rejectValidation = reject;
      }),
    );
    useAuthStore.getState().setAccessToken('stored-access-token');
    const validation = validateForegroundSession('stored-access-token');
    await vi.waitFor(() => expect(fetchUserMock).toHaveBeenCalledOnce());

    await establishSession(
      Promise.resolve({
        ...authResponse,
        accessToken: 'newer-access-token',
        refreshToken: 'newer-refresh-token',
      }),
    );
    rejectValidation(new ApiError('Unauthorized', 401));

    await expect(validation).rejects.toMatchObject({ status: 401 });
    expect(removeTokensMock).not.toHaveBeenCalled();
    expect(revokeMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState().accessToken).toBe('newer-access-token');
  });

  it('returns signed out when neither token exists', async () => {
    getTokensMock.mockResolvedValue({
      accessToken: null,
      refreshToken: null,
    });

    await expect(restoreSession()).resolves.toBeNull();
    expect(fetchUserMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('clears and rejects an incomplete persisted token pair', async () => {
    getTokensMock.mockResolvedValue({
      accessToken: 'stored-access-token',
      refreshToken: null,
    });

    await expect(restoreSession()).resolves.toBeNull();
    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(fetchUserMock).not.toHaveBeenCalled();
  });

  it('refreshes an expired access token and persists the rotated token pair', async () => {
    fetchUserMock
      .mockRejectedValueOnce(new ApiError('Access token expired', 401))
      .mockResolvedValueOnce(user);

    await expect(restoreSession()).resolves.toBe('new-access-token');
    expect(refreshMock).toHaveBeenCalledWith('stored-refresh-token');
    expect(saveTokensMock).toHaveBeenCalledWith(
      'new-access-token',
      'new-refresh-token',
    );
  });

  it('clears tokens and restores signed out when refresh is rejected', async () => {
    fetchUserMock.mockRejectedValue(new ApiError('Access token expired', 401));
    refreshMock.mockRejectedValue(new ApiError('Refresh token expired', 401));

    await expect(restoreSession()).resolves.toBeNull();
    expect(removeTokensMock).toHaveBeenCalledOnce();
  });

  it('does not keep an access token in memory when secure storage fails', async () => {
    useAuthStore.getState().setAccessToken('expired-access-token');
    getTokensMock.mockRejectedValue(new Error('Secure storage unavailable'));

    await expect(refreshAccessToken('expired-access-token')).rejects.toThrow(
      'Secure storage unavailable',
    );
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('shares one token rotation across concurrent refresh requests', async () => {
    let resolveRefresh!: (response: AuthResponse) => void;
    refreshMock.mockReturnValue(
      new Promise<AuthResponse>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const firstRefresh = refreshAccessToken('expired-access-token');
    const secondRefresh = refreshAccessToken('expired-access-token');
    const thirdRefresh = refreshAccessToken('expired-access-token');
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledOnce());

    resolveRefresh(authResponse);

    await expect(
      Promise.all([firstRefresh, secondRefresh, thirdRefresh]),
    ).resolves.toEqual([
      'new-access-token',
      'new-access-token',
      'new-access-token',
    ]);
    expect(saveTokensMock).toHaveBeenCalledOnce();
    expect(refreshMock).toHaveBeenCalledWith('stored-refresh-token');
  });

  it('does not authenticate if saving rotated tokens fails', async () => {
    fetchUserMock
      .mockRejectedValueOnce(new ApiError('Access token expired', 401))
      .mockResolvedValueOnce(user);
    saveTokensMock.mockRejectedValue(new Error('Secure storage unavailable'));

    await expect(restoreSession()).rejects.toThrow(
      'Secure storage unavailable',
    );
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(revokeMock).toHaveBeenCalledWith('new-refresh-token');
  });

  it('clears local credentials and revokes a new session if token persistence fails', async () => {
    saveTokensMock.mockRejectedValue(new Error('Secure storage unavailable'));

    await expect(
      establishSession(Promise.resolve(authResponse)),
    ).rejects.toThrow('Secure storage unavailable');

    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(revokeMock).toHaveBeenCalledWith('new-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('sets the access token only after storing the new session', async () => {
    saveTokensMock.mockImplementation(async () => {
      expect(useAuthStore.getState().accessToken).toBeNull();
    });

    await establishSession(Promise.resolve(authResponse));

    expect(useAuthStore.getState().accessToken).toBe('new-access-token');
    expect(useAuthStore.getState().userId).toBe(user.id);
  });

  it('does not let a refresh started before logout restore authentication', async () => {
    let resolveRefresh!: (response: AuthResponse) => void;
    refreshMock.mockReturnValue(
      new Promise<AuthResponse>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    const pendingRefresh = refreshAccessToken('expired-access-token');
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledOnce());

    await logoutSession();
    resolveRefresh(authResponse);

    await expect(pendingRefresh).rejects.toThrow(
      'The session operation was cancelled.',
    );
    expect(saveTokensMock).not.toHaveBeenCalled();
    expect(revokeMock).toHaveBeenCalledWith('new-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('keeps a newer refresh in flight when an older generation finishes', async () => {
    let resolveOldRefresh!: (response: AuthResponse) => void;
    let resolveNewRefresh!: (response: AuthResponse) => void;
    refreshMock
      .mockReturnValueOnce(
        new Promise<AuthResponse>((resolve) => {
          resolveOldRefresh = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<AuthResponse>((resolve) => {
          resolveNewRefresh = resolve;
        }),
      );

    const oldRefresh = refreshAccessToken('old-access-token');
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledOnce());
    await establishSession(Promise.resolve(authResponse));
    const newRefresh = refreshAccessToken('new-access-token');
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(2));

    resolveOldRefresh({
      ...authResponse,
      accessToken: 'old-generation-access-token',
      refreshToken: 'old-generation-refresh-token',
    });
    await expect(oldRefresh).rejects.toThrow(
      'The session operation was cancelled.',
    );

    const waitingRefresh = refreshAccessToken('new-access-token');
    expect(refreshMock).toHaveBeenCalledTimes(2);

    resolveNewRefresh({
      ...authResponse,
      accessToken: 'latest-access-token',
      refreshToken: 'latest-refresh-token',
    });
    await expect(Promise.all([newRefresh, waitingRefresh])).resolves.toEqual([
      'latest-access-token',
      'latest-access-token',
    ]);
  });

  it('clears and revokes a refresh that was saving when logout began', async () => {
    let resolveSave!: () => void;
    saveTokensMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSave = resolve;
      }),
    );
    const pendingRefresh = refreshAccessToken('expired-access-token');
    await vi.waitFor(() => expect(saveTokensMock).toHaveBeenCalledOnce());

    const pendingLogout = logoutSession();
    resolveSave();
    await pendingLogout;

    await expect(pendingRefresh).rejects.toThrow(
      'The session operation was cancelled.',
    );
    expect(removeTokensMock).toHaveBeenCalled();
    expect(revokeMock).toHaveBeenCalledWith('new-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('revokes and clears the session on logout', async () => {
    useAuthStore.getState().setAccessToken('stored-access-token');

    await logoutSession();

    expect(prepareDeviceDeactivationMock).toHaveBeenCalledWith(
      'stored-access-token',
    );
    expect(removeQueriesMock).toHaveBeenCalledWith({
      queryKey: ['orders'],
    });
    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(revokeMock).toHaveBeenCalledWith('stored-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('does not wait for server revocation before completing local logout', async () => {
    let resolveRevocation!: () => void;
    revokeMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveRevocation = resolve;
      }),
    );
    useAuthStore.getState().setAccessToken('stored-access-token');

    await logoutSession();

    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(revokeMock).toHaveBeenCalledWith('stored-refresh-token');
    expect(useAuthStore.getState().accessToken).toBeNull();
    resolveRevocation();
  });

  it('still clears local authentication if push deactivation queueing fails', async () => {
    prepareDeviceDeactivationMock.mockRejectedValue(
      new Error('Secure storage unavailable'),
    );
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    useAuthStore.getState().setAccessToken('stored-access-token');

    await logoutSession();

    expect(removeTokensMock).toHaveBeenCalledOnce();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(consoleError).toHaveBeenCalledWith(
      'Could not prepare push-device deactivation before logout.',
      expect.any(Error),
    );
    consoleError.mockRestore();
  });

  it('clears in-memory authentication even when logout storage fails', async () => {
    useAuthStore.getState().setAccessToken('stored-access-token');
    removeTokensMock.mockRejectedValue(new Error('Secure storage unavailable'));

    await expect(logoutSession()).rejects.toThrow('Secure storage unavailable');
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(revokeMock).toHaveBeenCalledWith('stored-refresh-token');
  });
});
