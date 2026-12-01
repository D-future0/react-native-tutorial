import { focusManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppStateStatus } from 'react-native';

const appStateMocks = vi.hoisted(() => ({
  addEventListener: vi.fn(),
  currentState: 'active' as string | null,
}));

vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return appStateMocks.currentState;
    },
    addEventListener: appStateMocks.addEventListener,
  },
  Platform: { OS: 'ios' },
}));

describe('query client lifecycle integration', () => {
  afterEach(() => {
    focusManager.setEventListener(() => () => undefined);
  });

  it('updates TanStack Query focus from app lifecycle changes', async () => {
    let changeListener: ((state: AppStateStatus) => void) | undefined;
    const remove = vi.fn();
    appStateMocks.currentState = 'active';
    appStateMocks.addEventListener.mockImplementation(
      (
        _eventName: 'change',
        listener: (state: AppStateStatus) => void,
      ) => {
        changeListener = listener;
        return { remove };
      },
    );

    await import('./query-client');

    expect(focusManager.isFocused()).toBe(true);
    changeListener?.('background');
    expect(focusManager.isFocused()).toBe(false);
    changeListener?.('inactive');
    expect(focusManager.isFocused()).toBe(false);
    changeListener?.('active');
    expect(focusManager.isFocused()).toBe(true);
    expect(appStateMocks.addEventListener).toHaveBeenCalledOnce();

    focusManager.setEventListener(() => () => undefined);
    expect(remove).toHaveBeenCalledOnce();
  });
});
