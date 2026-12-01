import { AppState } from 'react-native';
import type { AppStateStatus } from 'react-native';

export type AppLifecycleState =
  | 'active'
  | 'inactive'
  | 'background'
  | 'unknown';

export interface AppLifecycleSnapshot {
  currentState: AppLifecycleState;
  backgroundedAt: number | null;
}

export type AppLifecycleEvent =
  | {
      type: 'stateChange';
      previousState: AppLifecycleState;
      currentState: AppLifecycleState;
      occurredAt: number;
    }
  | {
      type: 'background';
      backgroundedAt: number;
    }
  | {
      type: 'foreground';
      backgroundedAt: number;
      foregroundedAt: number;
      backgroundDurationMs: number;
    };

export interface AppStateSource {
  currentState: string | null | undefined;
  addEventListener(
    eventName: 'change',
    listener: (state: AppStateStatus) => void,
  ): { remove(): void };
}

type AppLifecycleListener = (event: AppLifecycleEvent) => void;

function normalizeState(
  state: string | null | undefined,
): AppLifecycleState {
  if (
    state === 'active' ||
    state === 'inactive' ||
    state === 'background'
  ) {
    return state;
  }
  return 'unknown';
}

export class AppLifecycleManager {
  private currentState: AppLifecycleState;
  private backgroundedAt: number | null;
  private readonly listeners = new Set<{
    listener: AppLifecycleListener;
  }>();
  private subscription: { remove(): void } | null = null;

  constructor(
    private readonly source: AppStateSource,
    private readonly now: () => number = Date.now,
  ) {
    this.currentState = normalizeState(source.currentState);
    this.backgroundedAt =
      this.currentState === 'background' ? this.now() : null;
  }

  getSnapshot(): AppLifecycleSnapshot {
    return {
      currentState: this.currentState,
      backgroundedAt: this.backgroundedAt,
    };
  }

  subscribe(listener: AppLifecycleListener): () => void {
    const entry = { listener };
    this.listeners.add(entry);

    if (!this.subscription) {
      this.subscription = this.source.addEventListener(
        'change',
        this.handleStateChange,
      );
      this.transitionTo(normalizeState(this.source.currentState));
    }

    return () => {
      this.listeners.delete(entry);
      if (this.listeners.size === 0) {
        this.subscription?.remove();
        this.subscription = null;
      }
    };
  }

  private readonly handleStateChange = (nativeState: AppStateStatus): void => {
    this.transitionTo(normalizeState(nativeState));
  };

  private transitionTo(nextState: AppLifecycleState): void {
    if (nextState === this.currentState) {
      return;
    }

    const previousState = this.currentState;
    const occurredAt = this.now();
    this.currentState = nextState;
    this.emit({
      type: 'stateChange',
      previousState,
      currentState: nextState,
      occurredAt,
    });

    if (nextState === 'background' && this.backgroundedAt === null) {
      this.backgroundedAt = occurredAt;
      this.emit({ type: 'background', backgroundedAt: occurredAt });
    } else if (nextState === 'active' && this.backgroundedAt !== null) {
      const backgroundedAt = this.backgroundedAt;
      this.backgroundedAt = null;
      this.emit({
        type: 'foreground',
        backgroundedAt,
        foregroundedAt: occurredAt,
        backgroundDurationMs: Math.max(0, occurredAt - backgroundedAt),
      });
    }
  };

  private emit(event: AppLifecycleEvent): void {
    for (const { listener } of this.listeners) {
      listener(event);
    }
  }
}

export const appLifecycleManager = new AppLifecycleManager(AppState);
