import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthService } from './health.service.js';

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

  it('times out slow database checks', async () => {
    vi.useFakeTimers();
    try {
      const prisma = {
        $queryRaw: vi.fn(
          () => new Promise(() => undefined),
        ),
      } as unknown as PrismaService;
      const service = new HealthService(prisma);

      const readiness = service.checkReadiness();
      await vi.advanceTimersByTimeAsync(2000);

      await expect(readiness).resolves.toEqual({
        status: 'unavailable',
        database: 'unavailable',
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
