import type { PrismaService } from '../prisma/prisma.service.js';
import {
  HEALTH_CACHE_TTL_MS,
  HEALTH_DATABASE_TIMEOUT_MS,
  HealthService,
} from './health.service.js';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve();
  }
}

describe('HealthService', () => {
  it('reports liveness without querying the database', () => {
    const prisma = {} as PrismaService;
    const service = new HealthService(prisma);

    expect(service.checkLiveness()).toEqual({ status: 'ok' });
  });

  it('reports readiness when the database query succeeds', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;
    const service = new HealthService(prisma);

    await expect(service.checkReadiness()).resolves.toEqual({
      status: 'ok',
      database: 'ok',
    });
  });

  it('shares one database query across 100 concurrent requests', async () => {
    const pendingQuery = createDeferred<unknown>();
    const queryRaw = vi.fn().mockReturnValue(pendingQuery.promise);
    const service = new HealthService({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);
    const requests = Array.from({ length: 100 }, () =>
      service.checkReadiness(),
    );

    await flushMicrotasks();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    pendingQuery.resolve([{ '?column?': 1 }]);

    await expect(Promise.all(requests)).resolves.toEqual(
      Array.from({ length: 100 }, () => ({
        status: 'ok',
        database: 'ok',
      })),
    );
  });

  it('caches successful results', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const service = new HealthService({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    await service.checkReadiness();
    await service.checkReadiness();

    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('reports unavailable without exposing database errors', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('postgres://secret')),
    } as unknown as PrismaService;
    const service = new HealthService(prisma);

    await expect(service.checkReadiness()).resolves.toEqual({
      status: 'unavailable',
      database: 'unavailable',
    });
  });

  it('caches unsuccessful results', async () => {
    const queryRaw = vi.fn().mockRejectedValue(new Error('postgres://secret'));
    const service = new HealthService({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    await service.checkReadiness();
    await service.checkReadiness();

    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('starts a new probe after the cache expires', async () => {
    vi.useFakeTimers();
    try {
      const queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
      const service = new HealthService({
        $queryRaw: queryRaw,
      } as unknown as PrismaService);

      await service.checkReadiness();
      await vi.advanceTimersByTimeAsync(HEALTH_CACHE_TTL_MS);
      await service.checkReadiness();

      expect(queryRaw).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out slow database checks', async () => {
    vi.useFakeTimers();
    try {
      const prisma = {
        $queryRaw: vi.fn(() => new Promise(() => undefined)),
      } as unknown as PrismaService;
      const service = new HealthService(prisma);

      const readiness = service.checkReadiness();
      await vi.advanceTimersByTimeAsync(HEALTH_DATABASE_TIMEOUT_MS);

      await expect(readiness).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the in-flight lock after timing out until the query settles', async () => {
    vi.useFakeTimers();
    try {
      const pendingQuery = createDeferred<unknown>();
      const queryRaw = vi
        .fn()
        .mockReturnValueOnce(pendingQuery.promise)
        .mockResolvedValue([{ '?column?': 1 }]);
      const service = new HealthService({
        $queryRaw: queryRaw,
      } as unknown as PrismaService);

      const initialReadiness = service.checkReadiness();
      await vi.advanceTimersByTimeAsync(HEALTH_DATABASE_TIMEOUT_MS);
      await expect(initialReadiness).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
      await vi.advanceTimersByTimeAsync(HEALTH_CACHE_TTL_MS);
      await expect(service.checkReadiness()).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
      expect(queryRaw).toHaveBeenCalledTimes(1);

      pendingQuery.resolve([{ '?column?': 1 }]);
      await flushMicrotasks();
      await expect(service.checkReadiness()).resolves.toEqual({
        status: 'ok',
        database: 'ok',
      });
      expect(queryRaw).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not let a late query completion overwrite the timeout result', async () => {
    vi.useFakeTimers();
    try {
      const pendingQuery = createDeferred<unknown>();
      const queryRaw = vi.fn().mockReturnValue(pendingQuery.promise);
      const service = new HealthService({
        $queryRaw: queryRaw,
      } as unknown as PrismaService);

      const readiness = service.checkReadiness();
      await vi.advanceTimersByTimeAsync(HEALTH_DATABASE_TIMEOUT_MS);
      await expect(readiness).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });

      pendingQuery.resolve([{ '?column?': 1 }]);
      await flushMicrotasks();
      await expect(service.checkReadiness()).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
      expect(queryRaw).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('recovers readiness after an unhealthy cache expires', async () => {
    vi.useFakeTimers();
    try {
      const queryRaw = vi
        .fn()
        .mockRejectedValueOnce(new Error('database unavailable'))
        .mockResolvedValueOnce([{ '?column?': 1 }]);
      const service = new HealthService({
        $queryRaw: queryRaw,
      } as unknown as PrismaService);

      await expect(service.checkReadiness()).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
      await vi.advanceTimersByTimeAsync(HEALTH_CACHE_TTL_MS);
      await expect(service.checkReadiness()).resolves.toEqual({
        status: 'ok',
        database: 'ok',
      });
      expect(queryRaw).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
