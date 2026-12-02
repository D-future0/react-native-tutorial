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

  it('reports protection failure so routes can keep sensitive content hidden', async () => {
    const screenCapture = createScreenCapture();
    const reportError = vi.fn();
    const onStatus = vi.fn();
    screenCapture.preventScreenCaptureAsync.mockRejectedValueOnce(
      new Error('Native protection unavailable'),
    );
    const protection = createScreenProtectionManager(
      'ios',
      screenCapture,
      reportError,
    );

    protection.acquireScreenProtection('checkout', onStatus);

    await vi.waitFor(() => expect(onStatus).toHaveBeenLastCalledWith('failed'));
    expect(reportError).toHaveBeenCalledWith(
      'Could not protect sensitive screen "checkout".',
      expect.any(Error),
    );
  });

  it('re-enables capture protection after a failed release instead of assuming it stayed active', async () => {
    const screenCapture = createScreenCapture();
    screenCapture.allowScreenCaptureAsync.mockRejectedValueOnce(
      new Error('Native release failed'),
    );
    const protection = createScreenProtectionManager('ios', screenCapture);
    const release = protection.acquireScreenProtection('orders');

    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledOnce(),
    );
    release();
    await vi.waitFor(() =>
      expect(screenCapture.allowScreenCaptureAsync).toHaveBeenCalledOnce(),
    );

    const onStatus = vi.fn();
    protection.acquireScreenProtection('orders', onStatus);
    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledTimes(2),
    );
    expect(onStatus).toHaveBeenLastCalledWith('protected');
  });

  it('keeps a reacquired screen hidden while native capture protection is being released', async () => {
    const screenCapture = createScreenCapture();
    let resolveRelease!: () => void;
    screenCapture.allowScreenCaptureAsync.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRelease = resolve;
        }),
    );
    const protection = createScreenProtectionManager('ios', screenCapture);
    const releaseFirst = protection.acquireScreenProtection('profile');

    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledOnce(),
    );
    releaseFirst();
    await vi.waitFor(() =>
      expect(screenCapture.allowScreenCaptureAsync).toHaveBeenCalledOnce(),
    );

    const onStatus = vi.fn();
    protection.acquireScreenProtection('profile', onStatus);
    expect(onStatus).toHaveBeenLastCalledWith('pending');
    resolveRelease();
    await vi.waitFor(() =>
      expect(screenCapture.preventScreenCaptureAsync).toHaveBeenCalledTimes(2),
    );
    expect(onStatus).toHaveBeenLastCalledWith('protected');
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

  it('exposes app-switcher protection failure for fail-closed sensitive routes', async () => {
    const screenCapture = createScreenCapture();
    const reportError = vi.fn();
    screenCapture.enableAppSwitcherProtectionAsync.mockRejectedValueOnce(
      new Error('Native preview protection unavailable'),
    );
    const protection = createScreenProtectionManager(
      'ios',
      screenCapture,
      reportError,
    );

    protection.acquireAppSwitcherProtection();

    await vi.waitFor(() =>
      expect(protection.getAppSwitcherProtectionStatus()).toBe('failed'),
    );
    expect(reportError).toHaveBeenCalledWith(
      'Could not protect the app-switcher preview.',
      expect.any(Error),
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
