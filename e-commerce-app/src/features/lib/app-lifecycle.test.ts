import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppStateStatus } from 'react-native';
import {
  AppLifecycleManager,
  type AppLifecycleEvent,
  type AppStateSource,
} from './app-lifecycle';

const appStateMocks = vi.hoisted(() => ({
  addEventListener: vi.fn(),
  currentState: null as string | null,
}));

vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return appStateMocks.currentState;
    },
    addEventListener: appStateMocks.addEventListener,
  },
}));

function createHarness(initialState: AppStateStatus | null, initialTime = 0) {
  let currentTime = initialTime;
  const listeners = new Set<(state: AppStateStatus) => void>();
  const removers: ReturnType<typeof vi.fn>[] = [];
  const source: AppStateSource = {
    currentState: initialState,
    addEventListener: vi.fn((_eventName, listener) => {
      listeners.add(listener);
      const remove = vi.fn(() => listeners.delete(listener));
      removers.push(remove);
      return { remove };
    }),
  };
  const manager = new AppLifecycleManager(source, () => currentTime);

  return {
    manager,
    source,
    removers,
    setTime(time: number) {
      currentTime = time;
    },
    emit(state: AppStateStatus) {
      source.currentState = state;
      for (const listener of listeners) {
        listener(state);
      }
    },
  };
}

describe('AppLifecycleManager', () => {
  beforeEach(() => {
    appStateMocks.currentState = null;
    appStateMocks.addEventListener.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles an unavailable initial state without inventing a background session', () => {
    const harness = createHarness(null);
    const events: AppLifecycleEvent[] = [];
    harness.manager.subscribe((event) => events.push(event));

    expect(harness.manager.getSnapshot()).toEqual({
      currentState: 'unknown',
      backgroundedAt: null,
    });

    harness.setTime(1_000);
    harness.emit('active');

    expect(events).toEqual([
      {
        type: 'stateChange',
        previousState: 'unknown',
        currentState: 'active',
        occurredAt: 1_000,
      },
    ]);
  });

  it('records a single background session and measures return after iOS inactive transitions', () => {
    const harness = createHarness('active');
    const events: AppLifecycleEvent[] = [];
    harness.manager.subscribe((event) => events.push(event));

    harness.setTime(1_000);
    harness.emit('inactive');
    harness.setTime(2_000);
    harness.emit('background');
    harness.setTime(3_000);
    harness.emit('inactive');
    harness.setTime(7_000);
    harness.emit('active');

    expect(events.filter((event) => event.type === 'background')).toEqual([
      { type: 'background', backgroundedAt: 2_000 },
    ]);
    expect(events.filter((event) => event.type === 'foreground')).toEqual([
      {
        type: 'foreground',
        backgroundedAt: 2_000,
        foregroundedAt: 7_000,
        backgroundDurationMs: 5_000,
      },
    ]);
    expect(harness.manager.getSnapshot()).toEqual({
      currentState: 'active',
      backgroundedAt: null,
    });
  });

  it('handles direct background-to-active transitions and ignores duplicate events', () => {
    const harness = createHarness('active');
    const events: AppLifecycleEvent[] = [];
    harness.manager.subscribe((event) => events.push(event));

    harness.setTime(100);
    harness.emit('background');
    harness.setTime(200);
    harness.emit('background');
    harness.setTime(300);
    harness.emit('inactive');
    harness.setTime(400);
    harness.emit('background');
    harness.setTime(700);
    harness.emit('active');
    harness.emit('active');

    expect(events.filter((event) => event.type === 'background')).toHaveLength(
      1,
    );
    expect(events.filter((event) => event.type === 'foreground')).toEqual([
      {
        type: 'foreground',
        backgroundedAt: 100,
        foregroundedAt: 700,
        backgroundDurationMs: 600,
      },
    ]);
    expect(events.filter((event) => event.type === 'stateChange')).toHaveLength(
      4,
    );
  });

  it('shares one native listener and removes it after the last subscriber leaves', () => {
    const harness = createHarness('active');
    const firstListener = vi.fn();
    const secondListener = vi.fn();
    const unsubscribeFirst = harness.manager.subscribe(firstListener);
    const unsubscribeSecond = harness.manager.subscribe(secondListener);

    expect(harness.source.addEventListener).toHaveBeenCalledOnce();

    unsubscribeFirst();
    harness.emit('inactive');
    expect(firstListener).not.toHaveBeenCalled();
    expect(secondListener).toHaveBeenCalledOnce();
    expect(harness.removers[0]).not.toHaveBeenCalled();

    unsubscribeSecond();
    expect(harness.removers[0]).toHaveBeenCalledOnce();

    harness.emit('active');
    expect(secondListener).toHaveBeenCalledOnce();
  });

  it('uses the first observation as the start of an initially backgrounded session', () => {
    const harness = createHarness('background', 500);
    const events: AppLifecycleEvent[] = [];
    harness.manager.subscribe((event) => events.push(event));

    expect(harness.manager.getSnapshot().backgroundedAt).toBe(500);
    harness.setTime(900);
    harness.emit('active');

    expect(events.filter((event) => event.type === 'foreground')).toEqual([
      {
        type: 'foreground',
        backgroundedAt: 500,
        foregroundedAt: 900,
        backgroundDurationMs: 400,
      },
    ]);
  });
});
