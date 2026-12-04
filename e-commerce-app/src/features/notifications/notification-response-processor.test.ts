import { describe, expect, it, vi } from 'vitest';
import type { ShoppiNotificationPayload } from '../types/notifications';
import { createNotificationResponseProcessor } from './notification-response-processor';

const payload: ShoppiNotificationPayload = {
  version: 1,
  type: 'ORDER_SHIPPED',
  title: 'Order shipped',
  message: 'Your order is on its way.',
  timestamp: '2026-12-03T11:00:00.000Z',
  data: { orderId: 'order-1', orderReference: 'order-1' },
};

function createProcessor(
  initialState: { accessToken: string | null; isHydrated: boolean } = {
    accessToken: null,
    isHydrated: false,
  },
) {
  let state = initialState;
  const validateSession = vi.fn().mockResolvedValue({});
  const navigate = vi.fn();
  const clearResponse = vi.fn();
  const onValidationError = vi.fn();
  const processor = createNotificationResponseProcessor({
    getAuthState: () => state,
    validateSession,
    navigate,
    clearResponse,
    onValidationError,
  });
  return {
    processor,
    validateSession,
    navigate,
    clearResponse,
    onValidationError,
    setState(next: typeof state) {
      state = next;
    },
  };
}

describe('notification response processor', () => {
  it('retains a cold-start destination until session hydration completes', async () => {
    const {
      processor,
      validateSession,
      navigate,
      clearResponse,
      setState,
    } = createProcessor();

    processor.enqueue('response-1', payload);
    await processor.process();

    expect(validateSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(clearResponse).not.toHaveBeenCalled();

    setState({ accessToken: 'restored-token', isHydrated: true });
    await processor.process();

    expect(validateSession).toHaveBeenCalledWith('restored-token');
    expect(navigate).toHaveBeenCalledWith(payload);
    expect(clearResponse).toHaveBeenCalledOnce();
  });

  it('does not navigate if the authenticated account changes during validation', async () => {
    const context = createProcessor({
      accessToken: 'old-account-token',
      isHydrated: true,
    });
    context.validateSession.mockImplementation(async () => {
      context.setState({
        accessToken: 'new-account-token',
        isHydrated: true,
      });
    });

    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.navigate).toHaveBeenCalledWith(payload);
    });

    expect(context.validateSession).toHaveBeenNthCalledWith(
      1,
      'old-account-token',
    );
    expect(context.validateSession).toHaveBeenNthCalledWith(
      2,
      'new-account-token',
    );
    expect(context.navigate).toHaveBeenCalledOnce();
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });

  it('keeps the tapped destination pending when session validation fails', async () => {
    const context = createProcessor({
      accessToken: 'expired-token',
      isHydrated: true,
    });
    context.validateSession.mockRejectedValueOnce(new Error('Unauthorized'));

    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.onValidationError).toHaveBeenCalledOnce();
    });

    expect(context.navigate).not.toHaveBeenCalled();
    expect(context.clearResponse).not.toHaveBeenCalled();

    context.setState({ accessToken: 'refreshed-token', isHydrated: true });
    await context.processor.process();

    expect(context.navigate).toHaveBeenCalledWith(payload);
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });

  it('does not clear the OS response if navigation fails', async () => {
    const context = createProcessor({
      accessToken: 'session-token',
      isHydrated: true,
    });
    context.navigate.mockImplementationOnce(() => {
      throw new Error('Router is not ready');
    });

    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.onValidationError).toHaveBeenCalledOnce();
    });

    expect(context.clearResponse).not.toHaveBeenCalled();

    await context.processor.process();

    expect(context.navigate).toHaveBeenCalledTimes(2);
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });

  it('deduplicates response identifiers and clears only after navigation', async () => {
    const context = createProcessor({
      accessToken: 'session-token',
      isHydrated: true,
    });

    context.processor.enqueue('response-1', payload);
    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.navigate).toHaveBeenCalledOnce();
    });
    context.processor.enqueue('response-1', payload);
    await context.processor.process();

    expect(context.validateSession).toHaveBeenCalledOnce();
    expect(context.navigate).toHaveBeenCalledOnce();
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });
});
