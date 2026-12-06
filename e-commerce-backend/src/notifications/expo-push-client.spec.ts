import { ExpoPushClient, ExpoPushHttpError } from './expo-push-client.js';
import type { ExpoPushMessage } from './expo-push-client.js';

const payload = {
  version: 1 as const,
  type: 'ORDER_CONFIRMED' as const,
  title: 'Order confirmed',
  message: 'Your order has been confirmed.',
  timestamp: '2026-12-03T11:00:00.000Z',
  data: { orderId: 'order-1' },
};

describe('ExpoPushClient', () => {
  const originalFetch = globalThis.fetch;
  const originalAccessToken = process.env.EXPO_ACCESS_TOKEN;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalAccessToken === undefined) {
      delete process.env.EXPO_ACCESS_TOKEN;
    } else {
      process.env.EXPO_ACCESS_TOKEN = originalAccessToken;
    }
    vi.restoreAllMocks();
  });

  it('sends a push batch and validates matching Expo tickets', async () => {
    const response = {
      data: [{ status: 'ok', id: 'ticket-1' }],
    };
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(response), { status: 200 }),
      );
    globalThis.fetch = fetch;
    process.env.EXPO_ACCESS_TOKEN = 'expo-access-token';
    const message: ExpoPushMessage = {
      to: 'ExponentPushToken[test-device]',
      title: payload.title,
      body: payload.message,
      sound: 'default',
      channelId: 'default',
      data: { ...payload, recipientUserId: 'user-1' },
    };

    await expect(new ExpoPushClient().send([message])).resolves.toEqual(
      response.data,
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://exp.host/--/api/v2/push/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer expo-access-token',
        }),
        body: JSON.stringify([message]),
      }),
    );
  });

  it('rejects invalid Expo ticket responses', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ status: 'ok' }] }), {
        status: 200,
      }),
    );

    await expect(
      new ExpoPushClient().send([
        {
          to: 'ExponentPushToken[test-device]',
          title: payload.title,
          body: payload.message,
          sound: 'default',
          channelId: 'default',
          data: { ...payload, recipientUserId: 'user-1' },
        },
      ]),
    ).rejects.toThrow('Expo Push API returned an invalid ticket response.');
  });

  it('surfaces Expo HTTP errors without reading response bodies', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 503 }));

    await expect(new ExpoPushClient().send([])).resolves.toEqual([]);
    await expect(
      new ExpoPushClient().getReceipts(['ticket-1']),
    ).rejects.toBeInstanceOf(ExpoPushHttpError);
  });

  it('validates Expo receipts and preserves ticket IDs', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            'ticket-1': {
              status: 'error',
              details: { error: 'DeviceNotRegistered' },
            },
          },
        }),
        { status: 200 },
      ),
    );

    await expect(
      new ExpoPushClient().getReceipts(['ticket-1']),
    ).resolves.toEqual({
      'ticket-1': {
        status: 'error',
        details: { error: 'DeviceNotRegistered' },
      },
    });
  });
});
