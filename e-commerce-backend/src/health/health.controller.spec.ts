import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import type { HealthService } from './health.service.js';

describe('HealthController', () => {
  it('returns liveness as public endpoint data', () => {
    const service = {
      getLiveness: vi.fn().mockReturnValue({ status: 'ok' }),
    } as unknown as HealthService;
    const controller = new HealthController(service);

    expect(controller.getLiveness()).toEqual({ status: 'ok' });
  });

  it('returns readiness when the database is available', async () => {
    const service = {
      checkReadiness: vi
        .fn()
        .mockResolvedValue({ status: 'ok', database: 'ok' }),
    } as unknown as HealthService;
    const controller = new HealthController(service);

    await expect(controller.getReadiness()).resolves.toEqual({
      status: 'ok',
      database: 'ok',
    });
  });

  it('throws a 503 for unavailable readiness', async () => {
    const service = {
      checkReadiness: vi.fn().mockResolvedValue({
        status: 'unavailable',
        database: 'unavailable',
      }),
    } as unknown as HealthService;
    const controller = new HealthController(service);

    await expect(controller.getReadiness()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
