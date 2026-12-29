import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://store.test:3000');

const { ApiError, apiRequest, setAccessTokenRefresher } = await import(
  './api-client'
);

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('apiRequest access-token refresh', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    setAccessTokenRefresher(null);
  });

  it('retries a protected request once with the rotated access token', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'Expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const refresh = vi.fn().mockResolvedValue('new-access-token');
    setAccessTokenRefresher(refresh);

    await expect(
      apiRequest<{ ok: boolean }>('/orders', { token: 'expired-token' }),
    ).resolves.toEqual({ ok: true });

    expect(refresh).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer new-access-token',
    });
  });

  it('sends an idempotency key with order requests', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(201, { id: 'order-1' }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessTokenRefresher(null);

    await apiRequest('/orders', {
      method: 'POST',
      body: { items: [] },
      token: 'access-token',
      idempotencyKey: '48d7b05e-9543-4f54-b31f-20be1e842a00',
    });

    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      'Idempotency-Key': '48d7b05e-9543-4f54-b31f-20be1e842a00',
    });
  });

  it('shows friendly connectivity guidance without exposing API configuration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValue(
        new TypeError('Network request failed'),
      ),
    );

    const error = await apiRequest('/auth/login').catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : '';
    expect(message).toBe(
      'Shoppi is having trouble connecting right now. Check your internet or mobile data and try again.',
    );
    expect(message).not.toContain('EXPO_PUBLIC_API_URL');
    expect(message).not.toContain('store.test');
  });

  it('replaces internal server error details with a friendly message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(500, { message: 'Prisma connection pool exhausted' }),
      ),
    );

    await expect(apiRequest('/auth/login')).rejects.toThrow(
      'Shoppi is having trouble right now. Please try again shortly.',
    );
  });

  it('shares one rotation across three concurrent protected requests', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      const authorization = new Headers(init?.headers).get('Authorization');
      return Promise.resolve(
        authorization === 'Bearer new-access-token'
          ? jsonResponse(200, { authorization })
          : jsonResponse(401, { message: 'Expired' }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const rotate = vi.fn().mockResolvedValue('new-access-token');
    let refreshInFlight: Promise<string> | null = null;
    const refresh = vi.fn((): Promise<string> => {
      if (refreshInFlight) return refreshInFlight;
      const inFlight = rotate().finally(() => {
        refreshInFlight = null;
      });
      refreshInFlight = inFlight;
      return inFlight;
    });
    setAccessTokenRefresher(refresh);

    await expect(
      Promise.all(
        ['/cart', '/orders', '/profile'].map((path) =>
          apiRequest<{ authorization: string }>(path, {
            token: 'expired-token',
          }),
        ),
      ),
    ).resolves.toEqual(
      Array(3).fill({ authorization: 'Bearer new-access-token' }),
    );

    expect(rotate).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('rejects all waiting requests without retrying when refresh fails', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(401, { message: 'Expired' }));
    vi.stubGlobal('fetch', fetchMock);
    const persistenceError = new Error('Secure storage unavailable');
    let refreshInFlight: Promise<string> | null = null;
    const rotate = vi.fn().mockRejectedValue(persistenceError);
    const refresh = vi.fn((): Promise<string> => {
      if (refreshInFlight) return refreshInFlight;
      const inFlight = rotate().finally(() => {
        refreshInFlight = null;
      });
      refreshInFlight = inFlight;
      return inFlight;
    });
    setAccessTokenRefresher(refresh);

    const results = await Promise.allSettled(
      ['/cart', '/orders', '/profile'].map((path) =>
        apiRequest(path, { token: 'expired-token' }),
      ),
    );

    expect(results).toHaveLength(3);
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(rotate).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a protected request more than once', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(401, { message: 'Still unauthorized' }));
    vi.stubGlobal('fetch', fetchMock);
    const refresh = vi.fn().mockResolvedValue('new-access-token');
    setAccessTokenRefresher(refresh);

    await expect(
      apiRequest('/orders', { token: 'expired-token' }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(refresh).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not refresh login or refresh requests without an access token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(401, { message: 'Unauthorized' }),
      ),
    );
    const refresh = vi.fn().mockResolvedValue('new-access-token');
    setAccessTokenRefresher(refresh);

    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: { email: 'x@example.com', password: 'bad-password' },
        refreshOnUnauthorized: false,
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(refresh).not.toHaveBeenCalled();
  });
});
