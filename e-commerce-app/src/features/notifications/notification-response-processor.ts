import type { ShoppiNotificationPayload } from '../types/notifications';

interface AuthState {
  accessToken: string | null;
  isHydrated: boolean;
}

interface PendingResponse {
  identifier: string;
  payload: ShoppiNotificationPayload;
}

interface NotificationResponseProcessorDependencies {
  getAuthState: () => AuthState;
  validateSession: (accessToken: string) => Promise<unknown>;
  navigate: (payload: ShoppiNotificationPayload) => void;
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
    if (!initialAuth.isHydrated || !initialAuth.accessToken) return;

    processing = true;
    try {
      await dependencies.validateSession(initialAuth.accessToken);
      let currentAuth = dependencies.getAuthState();
      if (
        !currentAuth.isHydrated ||
        currentAuth.accessToken !== initialAuth.accessToken
      ) {
        return;
      }

      while (pending.length > 0) {
        const next = pending[0];
        if (!next) break;
        currentAuth = dependencies.getAuthState();
        if (
          !currentAuth.isHydrated ||
          currentAuth.accessToken !== initialAuth.accessToken
        ) {
          return;
        }

        dependencies.navigate(next.payload);
        pending.shift();
        rememberHandled(next.identifier);
      }

      if (pending.length === 0) dependencies.clearResponse();
    } catch (error) {
      dependencies.onValidationError(error);
    } finally {
      processing = false;
      const currentAuth = dependencies.getAuthState();
      if (
        pending.length > 0 &&
        currentAuth.isHydrated &&
        currentAuth.accessToken &&
        currentAuth.accessToken !== initialAuth.accessToken
      ) {
        void process();
      }
    }
  }

  return {
    enqueue(identifier: string, payload: ShoppiNotificationPayload): void {
      if (
        handled.has(identifier) ||
        pending.some((response) => response.identifier === identifier)
      ) {
        return;
      }
      pending.push({ identifier, payload });
      void process();
    },

    discard(identifier: string): void {
      if (!handled.has(identifier)) {
        rememberHandled(identifier);
        dependencies.clearResponse();
      }
    },

    process,
  };
}
