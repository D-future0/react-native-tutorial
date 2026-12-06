import type { RoutableNotificationPayload } from '../types/notifications';

interface AuthState {
  accessToken: string | null;
  userId: string | null;
  isHydrated: boolean;
}

interface PendingResponse {
  identifier: string;
  userId: string | null;
  payload: RoutableNotificationPayload;
}

interface NotificationResponseProcessorDependencies {
  getAuthState: () => AuthState;
  validateSession: (accessToken: string) => Promise<{ id: string }>;
  navigate: (payload: RoutableNotificationPayload) => void;
  navigateToAuthentication: () => void;
  clearResponse: () => void;
  onValidationError: (error: unknown) => void;
}

const MAX_HANDLED_RESPONSE_IDS = 100;

export function createNotificationResponseProcessor(
  dependencies: NotificationResponseProcessorDependencies,
) {
  const pending: PendingResponse[] = [];
  const handled = new Set<string>();
  let processing = false;
  let authenticationRouteRequestedFor: string | null = null;

  function rememberHandled(identifier: string): void {
    handled.add(identifier);
    if (handled.size > MAX_HANDLED_RESPONSE_IDS) {
      const oldest = handled.values().next().value;
      if (oldest) handled.delete(oldest);
    }
  }

  async function process(): Promise<void> {
    if (processing || pending.length === 0) return;
    const initialAuth = dependencies.getAuthState();
    if (!initialAuth.isHydrated) return;
    const next = pending[0];
    if (!next) return;
    if (!initialAuth.accessToken || !initialAuth.userId) {
      if (initialAuth.accessToken) return;
      if (authenticationRouteRequestedFor !== next.identifier) {
        try {
          dependencies.navigateToAuthentication();
          authenticationRouteRequestedFor = next.identifier;
        } catch (error) {
          dependencies.onValidationError(error);
        }
      }
      return;
    }

    if (next.userId === null) {
      pending.shift();
      rememberHandled(next.identifier);
      dependencies.clearResponse();
      authenticationRouteRequestedFor = null;
      return;
    }
    if (next.userId !== initialAuth.userId) {
      pending.shift();
      rememberHandled(next.identifier);
      dependencies.clearResponse();
      authenticationRouteRequestedFor = null;
      return;
    }

    processing = true;
    try {
      const validatedUser = await dependencies.validateSession(
        initialAuth.accessToken,
      );
      if (validatedUser.id !== next.userId) {
        pending.shift();
        rememberHandled(next.identifier);
        dependencies.clearResponse();
        return;
      }
      let currentAuth = dependencies.getAuthState();
      if (
        !currentAuth.isHydrated ||
        currentAuth.accessToken !== initialAuth.accessToken ||
        currentAuth.userId !== initialAuth.userId
      ) {
        return;
      }

      while (pending.length > 0) {
        const response = pending[0];
        if (!response) break;
        currentAuth = dependencies.getAuthState();
        if (
          !currentAuth.isHydrated ||
          currentAuth.accessToken !== initialAuth.accessToken ||
          currentAuth.userId !== initialAuth.userId
        ) {
          return;
        }

        if (response.userId !== initialAuth.userId) {
          pending.shift();
          rememberHandled(response.identifier);
          continue;
        }

        dependencies.navigate(response.payload);
        pending.shift();
        rememberHandled(response.identifier);
      }

      if (pending.length === 0) {
        dependencies.clearResponse();
        authenticationRouteRequestedFor = null;
      }
    } catch (error) {
      dependencies.onValidationError(error);
    } finally {
      processing = false;
      const currentAuth = dependencies.getAuthState();
      if (
        pending.length > 0 &&
        currentAuth.isHydrated &&
        currentAuth.accessToken &&
        currentAuth.accessToken !== initialAuth.accessToken &&
        currentAuth.userId === initialAuth.userId
      ) {
        void process();
      }
    }
  }

  return {
    enqueue(identifier: string, payload: RoutableNotificationPayload): void {
      if (
        handled.has(identifier) ||
        pending.some((response) => response.identifier === identifier)
      ) {
        return;
      }
      pending.push({
        identifier,
        userId: payload.recipientUserId,
        payload,
      });
      void process();
    },

    discard(identifier: string): void {
      if (!handled.has(identifier)) {
        rememberHandled(identifier);
        dependencies.clearResponse();
      }
    },

    clearAccount(userId: string): void {
      const remaining = pending.filter((response) => response.userId !== userId);
      if (remaining.length === pending.length) return;
      pending.splice(0, pending.length, ...remaining);
      authenticationRouteRequestedFor = null;
      dependencies.clearResponse();
    },

    process,
  };
}
