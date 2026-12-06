import { describe, expect, it, vi } from 'vitest';
import type { RoutableNotificationPayload } from '../types/notifications';
import { createNotificationResponseProcessor } from './notification-response-processor';

const payload: RoutableNotificationPayload = {
  version: 1,
  recipientUserId: 'user-1',
  type: 'ORDER_SHIPPED',
  title: 'Order shipped',
  message: 'Your order is on its way.',
  timestamp: '2026-12-03T11:00:00.000Z',
  data: { orderId: 'order-1' },
};

function createProcessor(
  initialState: {
    accessToken: string | null;
    userId: string | null;
    isHydrated: boolean;
  } = {
    accessToken: null,
    userId: null,
    isHydrated: false,
  },
) {
  let state = initialState;
  const validateSession = vi.fn().mockResolvedValue({ id: 'user-1' });
  const navigate = vi.fn();
  const navigateToAuthentication = vi.fn();
  const clearResponse = vi.fn();
  const onValidationError = vi.fn();
  const processor = createNotificationResponseProcessor({
    getAuthState: () => state,
    validateSession,
    navigate,
    navigateToAuthentication,
    clearResponse,
    onValidationError,
  });
  return {
    processor,
    validateSession,
    navigate,
    navigateToAuthentication,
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

    setState({
      accessToken: 'restored-token',
      userId: 'user-1',
      isHydrated: true,
    });
    await processor.process();

    expect(validateSession).toHaveBeenCalledWith('restored-token');
    expect(navigate).toHaveBeenCalledWith(payload);
    expect(clearResponse).toHaveBeenCalledOnce();
  });

  it('does not carry a pending response into another authenticated account', async () => {
    const context = createProcessor({
      accessToken: 'old-account-token',
      userId: 'user-1',
      isHydrated: true,
    });
    context.validateSession.mockImplementation(async () => {
      context.setState({
        accessToken: 'new-account-token',
        userId: 'user-2',
        isHydrated: true,
      });
      return { id: 'user-1' };
    });

    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.validateSession).toHaveBeenCalledOnce();
    });

    expect(context.validateSession).toHaveBeenCalledWith('old-account-token');
    expect(context.navigate).not.toHaveBeenCalled();
    context.processor.clearAccount('user-1');
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });

  it('keeps the tapped destination pending when session validation fails', async () => {
    const context = createProcessor({
      accessToken: 'expired-token',
      userId: 'user-1',
      isHydrated: true,
    });
    context.validateSession.mockRejectedValueOnce(new Error('Unauthorized'));

    context.processor.enqueue('response-1', payload);
    await vi.waitFor(() => {
      expect(context.onValidationError).toHaveBeenCalledOnce();
    });

    expect(context.navigate).not.toHaveBeenCalled();
    expect(context.clearResponse).not.toHaveBeenCalled();

    context.setState({
      accessToken: 'refreshed-token',
      userId: 'user-1',
      isHydrated: true,
    });
    await context.processor.process();

    expect(context.navigate).toHaveBeenCalledWith(payload);
    expect(context.clearResponse).toHaveBeenCalledOnce();
  });

  it('does not clear the OS response if navigation fails', async () => {
    const context = createProcessor({
      accessToken: 'session-token',
      userId: 'user-1',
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
      userId: 'user-1',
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

  it('keeps logged-out responses pending and routes to authentication without inheriting them', async () => {
    const context = createProcessor({
      accessToken: null,
      userId: null,
      isHydrated: true,
    });

    context.processor.enqueue('response-logged-out', payload);
    await context.processor.process();

    expect(context.navigateToAuthentication).toHaveBeenCalledOnce();
    expect(context.navigate).not.toHaveBeenCalled();
    expect(context.clearResponse).not.toHaveBeenCalled();

    context.setState({
      accessToken: 'user-b-token',
      userId: 'user-b',
      isHydrated: true,
    });
    await context.processor.process();

    expect(context.navigate).not.toHaveBeenCalled();
    expect(context.clearResponse).toHaveBeenCalledOnce();
    expect(context.validateSession).not.toHaveBeenCalled();
  });

  it('clears a pending intent when its account logs out', async () => {
    const context = createProcessor({
      accessToken: 'user-a-token',
      userId: 'user-a',
      isHydrated: true,
    });
    context.validateSession.mockImplementation(
      () => new Promise(() => {}),
    );

    context.processor.enqueue('response-user-a', payload);
    context.processor.clearAccount('user-a');

    expect(context.clearResponse).toHaveBeenCalledOnce();
    context.setState({
      accessToken: 'user-b-token',
      userId: 'user-b',
      isHydrated: true,
    });
    await context.processor.process();
    expect(context.navigate).not.toHaveBeenCalled();
  });
});
