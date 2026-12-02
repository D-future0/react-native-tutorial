import { describe, expect, it, vi } from 'vitest';
import {
  createScreenProtectionManager,
  type ScreenCaptureOperations,
} from './sensitive-screen-protection';

vi.mock('expo-router', () => ({ useFocusEffect: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-screen-capture', () => ({
  allowScreenCaptureAsync: vi.fn(),
  disableAppSwitcherProtectionAsync: vi.fn(),
  enableAppSwitcherProtectionAsync: vi.fn(),
  preventScreenCaptureAsync: vi.fn(),
}));

function createScreenCapture() {
  return {
    preventScreenCaptureAsync: vi.fn().mockResolvedValue(undefined),
    allowScreenCaptureAsync: vi.fn().mockResolvedValue(undefined),
    enableAppSwitcherProtectionAsync: vi.fn().mockResolvedValue(undefined),
    disableAppSwitcherProtectionAsync: vi.fn().mockResolvedValue(undefined),
  } satisfies ScreenCaptureOperations;
}

describe('sensitive screen protection', () => {
  it('prevents iOS screenshots and recordings while a route is focused and releases on blur', async () => {
    const screenCapture = createScreenCapture();
    const protection = createScreenProtectionManager('ios', screenCapture);
    const release = protection.acquireScreenProtection('checkout');

    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledWith(
        'checkout',
      ),
    );
    release();
    await vi.waitFor(() =>
      expect(screenCapture.allowScreenCaptureAsync).toHaveBeenCalledWith(
        'checkout',
      ),
    );
  });

  it('enables native capture prevention while a sensitive screen is focused', async () => {
    const screenCapture = createScreenCapture();
    const protection = createScreenProtectionManager(
      'android',
      screenCapture,
    );
    const release = protection.acquireScreenProtection('checkout');

    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledWith(
        'checkout',
      ),
    );
    release();
    await vi.waitFor(() =>
      expect(screenCapture.allowScreenCaptureAsync).toHaveBeenCalledWith(
        'checkout',
      ),
    );
  });

  it('does not re-enable capture when a screen is reacquired during a pending operation', async () => {
    const screenCapture = createScreenCapture();
    let resolvePrevention!: () => void;
    screenCapture.preventScreenCaptureAsync.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePrevention = resolve;
        }),
    );
    const protection = createScreenProtectionManager(
      'ios',
      screenCapture,
    );
    const releaseFirst = protection.acquireScreenProtection('profile');
    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledOnce(),
    );

    releaseFirst();
    const releaseSecond = protection.acquireScreenProtection('profile');
    resolvePrevention();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();

    releaseSecond();
    await vi.waitFor(() =>
      expect(screenCapture.allowScreenCaptureAsync).toHaveBeenCalledOnce(),
    );
  });

  it('keeps iOS app-switcher protection enabled until the last owner releases it', async () => {
    const screenCapture = createScreenCapture();
    const protection = createScreenProtectionManager(
      'ios',
      screenCapture,
    );
    const releaseFirst = protection.acquireAppSwitcherProtection();
    const releaseSecond = protection.acquireAppSwitcherProtection();

    await vi.waitFor(() =>
      expect(
        screenCapture.enableAppSwitcherProtectionAsync,
      ).toHaveBeenCalledOnce(),
    );
    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      screenCapture.disableAppSwitcherProtectionAsync,
    ).not.toHaveBeenCalled();

    releaseSecond();
    await vi.waitFor(() =>
      expect(
        screenCapture.disableAppSwitcherProtectionAsync,
      ).toHaveBeenCalledOnce(),
    );
  });

  it('does not call native capture APIs on web', async () => {
    const screenCapture = createScreenCapture();
    const protection = createScreenProtectionManager(
      'web',
      screenCapture,
    );
    protection.acquireScreenProtection('cart')();
    protection.acquireAppSwitcherProtection()();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screenCapture.preventScreenCaptureAsync).not.toHaveBeenCalled();
    expect(screenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();
    expect(
      screenCapture.enableAppSwitcherProtectionAsync,
    ).not.toHaveBeenCalled();
    expect(
      screenCapture.disableAppSwitcherProtectionAsync,
    ).not.toHaveBeenCalled();
  });
});
