import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { LoggerModule } from 'nestjs-pino';
import { createLoggingConfig } from '../common/logging/logging.config.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

describe('Health HTTP endpoints', () => {
  let app: INestApplication<App>;
  const healthService = {
    getLiveness: vi.fn(),
    checkReadiness: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    healthService.getLiveness.mockReturnValue({ status: 'ok' });
    healthService.checkReadiness.mockResolvedValue({
      status: 'ok',
      database: 'ok',
    });

    const module = await Test.createTestingModule({
      imports: [LoggerModule.forRoot(createLoggingConfig())],
      controllers: [HealthController],
      providers: [
        {
          provide: HealthService,
          useValue: healthService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns a unique server request ID for unauthenticated liveness requests', async () => {
    const firstResponse = await request(app.getHttpServer())
      .get('/health/live')
      .expect(200)
      .expect('x-request-id', /^[\da-f-]{36}$/i)
      .expect({ status: 'ok' });
    const secondResponse = await request(app.getHttpServer())
      .get('/health/live')
      .expect(200)
      .expect('x-request-id', /^[\da-f-]{36}$/i);

    expect(firstResponse.headers['x-request-id']).not.toBe(
      secondResponse.headers['x-request-id'],
    );
  });

  it('allows unauthenticated ready requests with HTTP 200 when healthy', async () => {
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect({ status: 'ok', database: 'ok' });
  });

  it('returns HTTP 503 when readiness is unavailable', async () => {
    healthService.checkReadiness.mockResolvedValue({
      status: 'unavailable',
      database: 'unavailable',
    });

    await request(app.getHttpServer()).get('/health/ready').expect(503).expect({
      status: 'unavailable',
      database: 'unavailable',
    });
  });
});
