import { ApiError, setAccessTokenRefresher } from '../lib/api-client';
import { queryClient } from '../lib/query-client';
import { useAuthStore } from './store';
import {
  fetchCurrentUser,
  refreshSession,
  revokeSession,
} from './api';
import {
  getSessionTokens,
  removeSessionTokens,
  saveSessionTokens,
} from './session';
import { prepareDeviceDeactivationForLogout } from '../notifications/push-notification-service';
import { clearPendingOrderLinkIntent } from '../lib/pending-order-link-intent';
import type { AuthResponse } from '../types';

let refreshInFlight: {
  generation: number;
  id: symbol;
  promise: Promise<string>;
} | null = null;
let sessionGeneration = 0;
let logoutOperations = 0;
let tokenStorageQueue: Promise<void> = Promise.resolve();

class SessionOperationCancelledError extends Error {
  constructor() {
    super('The session operation was cancelled.');
    this.name = 'SessionOperationCancelledError';
  }
}

function isSessionCurrent(generation: number): boolean {
  return generation === sessionGeneration && logoutOperations === 0;
}

function withTokenStorage<T>(operation: () => Promise<T>): Promise<T> {
  const result = tokenStorageQueue.then(operation);
  tokenStorageQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function clearAuthenticatedSession(): void {
  queryClient.removeQueries({ queryKey: ['orders'] });
  useAuthStore.getState().setAccessToken(null);
}

async function clearTokensForGeneration(generation: number): Promise<void> {
  await withTokenStorage(async () => {
    if (isSessionCurrent(generation)) {
      await removeSessionTokens();
    }
  });
}

export async function establishSession(
  authRequest: Promise<AuthResponse>,
): Promise<void> {
  const startedDuringLogout = logoutOperations > 0;
  const generation = ++sessionGeneration;
  clearAuthenticatedSession();

  const authResponse = await authRequest;
  await withTokenStorage(async () => {
    if (startedDuringLogout || !isSessionCurrent(generation)) {
      await revokeSession(authResponse.refreshToken);
      throw new SessionOperationCancelledError();
    }

    try {
      await saveSessionTokens(
        authResponse.accessToken,
        authResponse.refreshToken,
      );
    } catch (error) {
      await clearFailedSession(authResponse.refreshToken, error, generation);
    }

    if (!isSessionCurrent(generation)) {
      await clearFailedSession(
        authResponse.refreshToken,
        new SessionOperationCancelledError(),
        generation,
      );
    }
    useAuthStore
      .getState()
      .setAuthenticatedSession(
        authResponse.accessToken,
        authResponse.user.id,
        authResponse.user.role,
      );
  });
}

export async function restoreSession(): Promise<string | null> {
  const generation = sessionGeneration;
  const { accessToken, refreshToken } = await getSessionTokens();
  if (!isSessionCurrent(generation)) return null;
  if (!accessToken && !refreshToken) return null;
  if (!accessToken || !refreshToken) {
    await clearTokensForGeneration(generation);
    return null;
  }

  try {
    const user = await fetchCurrentUser(accessToken, undefined, false);
    if (!isSessionCurrent(generation)) return null;
    useAuthStore
      .getState()
      .setAuthenticatedSession(accessToken, user.id, user.role);
    return isSessionCurrent(generation) ? accessToken : null;
  } catch (error) {
    if (!isSessionCurrent(generation)) return null;
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }
  if (!isSessionCurrent(generation)) return null;

  let refreshedAccessToken: string;
  try {
    refreshedAccessToken = await rotateTokens(
      refreshToken,
      false,
      generation,
    );
  } catch (error) {
    if (error instanceof SessionOperationCancelledError) return null;
    if (error instanceof ApiError && error.status === 401) {
      await clearTokensForGeneration(generation);
      return null;
    }
    throw error;
  }

  try {
    const user = await fetchCurrentUser(
      refreshedAccessToken,
      undefined,
      false,
    );
    if (!isSessionCurrent(generation)) return null;
    useAuthStore
      .getState()
      .setAuthenticatedSession(
        refreshedAccessToken,
        user.id,
        user.role,
      );
  } catch (error) {
    if (error instanceof SessionOperationCancelledError) return null;
    if (error instanceof ApiError && error.status === 401) {
      await clearTokensForGeneration(generation);
      return null;
    }
    if (!isSessionCurrent(generation)) return null;
    throw error;
  }
  return isSessionCurrent(generation) ? refreshedAccessToken : null;
}

export async function validateForegroundSession(
  accessToken: string,
): Promise<void> {
  const generation = sessionGeneration;
  try {
    await fetchCurrentUser(accessToken);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      isSessionCurrent(generation) &&
      useAuthStore.getState().accessToken
    ) {
      await logoutSession();
    }
    throw error;
  }
}

export function refreshAccessToken(expiredAccessToken: string): Promise<string> {
  if (logoutOperations > 0) {
    return Promise.reject(new SessionOperationCancelledError());
  }
  const currentToken = useAuthStore.getState().accessToken;
  if (currentToken && currentToken !== expiredAccessToken) {
    return Promise.resolve(currentToken);
  }
  const generation = sessionGeneration;
  if (refreshInFlight?.generation === generation) {
    return refreshInFlight.promise;
  }

  const operationId = Symbol();
  const refreshPromise = getSessionTokens()
    .catch((error: unknown) => {
      if (isSessionCurrent(generation)) {
        clearAuthenticatedSession();
      }
      throw error;
    })
    .then(({ refreshToken }) => {
      if (!isSessionCurrent(generation)) {
        throw new SessionOperationCancelledError();
      }
      if (!refreshToken) {
        if (isSessionCurrent(generation)) {
          clearAuthenticatedSession();
        }
        return clearTokensForGeneration(generation).then(() => {
          throw new ApiError(
            'Your session expired. Please sign in again.',
            401,
          );
        });
      }
      return rotateTokens(refreshToken, true, generation);
    })
    .catch(async (error: unknown) => {
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        isSessionCurrent(generation)
      ) {
        try {
          await clearTokensForGeneration(generation);
        } finally {
          if (isSessionCurrent(generation)) {
            clearAuthenticatedSession();
          }
        }
      }
      throw error;
    })
    .finally(() => {
      if (refreshInFlight?.id === operationId) {
        refreshInFlight = null;
      }
    });
  refreshInFlight = {
    generation,
    id: operationId,
    promise: refreshPromise,
  };

  return refreshPromise;
}

async function rotateTokens(
  refreshToken: string,
  updateStore: boolean,
  generation: number,
): Promise<string> {
  const authResponse = await refreshSession(refreshToken);
  await withTokenStorage(async () => {
    if (!isSessionCurrent(generation)) {
      await revokeSession(authResponse.refreshToken);
      throw new SessionOperationCancelledError();
    }

    try {
      await saveSessionTokens(
        authResponse.accessToken,
        authResponse.refreshToken,
      );
    } catch (error) {
      await clearFailedSession(authResponse.refreshToken, error, generation);
    }

    if (!isSessionCurrent(generation)) {
      await clearFailedSession(
        authResponse.refreshToken,
        new SessionOperationCancelledError(),
        generation,
      );
    }
    if (updateStore) {
      useAuthStore
        .getState()
        .setAuthenticatedSession(
          authResponse.accessToken,
          authResponse.user.id,
          authResponse.user.role,
        );
    }
  });
  return authResponse.accessToken;
}

async function clearFailedSession(
  refreshToken: string,
  originalError: unknown,
  generation: number,
): Promise<never> {
  if (generation === sessionGeneration) {
    clearAuthenticatedSession();
  }
  const cleanupErrors: unknown[] = [];
  try {
    await removeSessionTokens();
  } catch (cleanupError) {
    cleanupErrors.push(cleanupError);
  }
  try {
    await revokeSession(refreshToken);
  } catch (cleanupError) {
    cleanupErrors.push(cleanupError);
  }
  if (cleanupErrors.length > 0) {
    throw new AggregateError(
      [originalError, ...cleanupErrors],
      'Could not persist the session or complete credential cleanup.',
    );
  }
  throw originalError;
}

export async function logoutSession(): Promise<void> {
  const accessToken = useAuthStore.getState().accessToken;
  clearPendingOrderLinkIntent();
  sessionGeneration += 1;
  logoutOperations += 1;
  clearAuthenticatedSession();

  try {
    await prepareDeviceDeactivationForLogout(accessToken);
  } catch (error) {
    console.error(
      'Could not prepare push-device deactivation before logout.',
      error,
    );
  }

  let storageError: unknown;
  let tokens: Awaited<ReturnType<typeof getSessionTokens>> | null;
  try {
    tokens = await withTokenStorage(async () => {
      let storedTokens: Awaited<ReturnType<typeof getSessionTokens>> | null =
        null;
      try {
        storedTokens = await getSessionTokens();
      } catch (error) {
        storageError = error;
      }

      try {
        await removeSessionTokens();
      } catch (error) {
        storageError ??= error;
      } finally {
        clearAuthenticatedSession();
      }

      return storedTokens;
    });
  } finally {
    logoutOperations -= 1;
  }

  if (tokens?.refreshToken) {
    void revokeSession(tokens.refreshToken).catch((error: unknown) => {
      console.error(
        'You were signed out on this device, but the server could not revoke the session.',
        error,
      );
    });
  }

  if (storageError) throw storageError;
}

export function installSessionRefresh(): void {
  setAccessTokenRefresher(refreshAccessToken);
}
