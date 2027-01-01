import { Writable } from 'node:stream';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { Logger, LoggerModule } from 'nestjs-pino';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { createLoggingConfig } from '../common/logging/logging.config.js';
import { MetricsModule } from './metrics.module.js';
import { MetricsService } from './metrics.service.js';

const metricsToken = 'c'.repeat(64);

class CapturedLogStream extends Writable {
  output = '';

  _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.output += chunk.toString();
    callback();
  }

  records(): Array<Record<string, unknown>> {
    return this.output
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

async function createApp(enabled: string, token: string) {
  const stream = new CapturedLogStream();
  const module = await Test.createTestingModule({
    imports: [
      LoggerModule.forRoot(createLoggingConfig('test', stream)),
      MetricsModule,
    ],
  })
    .overrideProvider(ConfigService)
    .useValue({
      get: (key: string) => (key === 'METRICS_ENABLED' ? enabled : token),
    })
    .compile();
  const app = module.createNestApplication();
  app.useLogger(app.get(Logger));
  await app.init();
  return { app: app as INestApplication<App>, stream };
}

describe('Metrics HTTP endpoint', () => {
  let app: INestApplication<App>;
  let stream: CapturedLogStream;
  let metrics: MetricsService;

  beforeAll(async () => {
    const created = await createApp('true', metricsToken);
    app = created.app;
    stream = created.stream;
    metrics = app.get(MetricsService);
  }, 30_000);

  beforeEach(() => {
    stream.output = '';
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated, malformed, and incorrect credentials without collecting', async () => {
    const collection = vi.spyOn(metrics, 'getMetrics');
    const missing = await request(app.getHttpServer())
      .get('/metrics')
      .expect(401);
    expect(missing.headers['cache-control']).toBe('no-store');
    await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);
    await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', `Basic ${metricsToken}`)
      .expect(401);

    expect(collection).not.toHaveBeenCalled();
    expect(stream.output).not.toContain(metricsToken);
  });

  it('returns Prometheus text with registry content type and no-store cache policy', async () => {
    const response = await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(200);

    expect(response.headers['content-type']).toContain(
      metrics.getContentType().split(';')[0],
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).toContain(
      '# HELP shoppi_process_resident_memory_bytes',
    );
    expect(response.text).toContain('service="shoppi-api"');
    expect(stream.records()).toHaveLength(0);
  });

  it('logs failed authentication without exposing the supplied bearer token', async () => {
    const invalidToken = 'd'.repeat(64);
    const now = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(now + 60_001);
    try {
      await request(app.getHttpServer())
        .get('/metrics')
        .set('Authorization', `Bearer ${invalidToken}`)
        .expect(401);

      await new Promise((resolve) => setImmediate(resolve));
      expect(stream.records()).toContainEqual(
        expect.objectContaining({
          event: 'metrics.authentication.failed',
        }),
      );
      expect(stream.output).not.toContain(invalidToken);
      expect(stream.output).not.toContain(metricsToken);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('returns 404 when disabled without collecting metrics', async () => {
    const disabled = await createApp('false', '');
    const collection = vi.spyOn(disabled.app.get(MetricsService), 'getMetrics');

    try {
      await request(disabled.app.getHttpServer()).get('/metrics').expect(404);
      expect(collection).not.toHaveBeenCalled();
    } finally {
      await disabled.app.close();
    }
  });

  it('fails application startup on enabled but invalid metrics configuration', async () => {
    await expect(createApp('true', 'invalid')).rejects.toThrow(
      'Metrics configuration is invalid.',
    );
  });

  it('sanitizes metrics collection errors', async () => {
    vi.spyOn(metrics, 'getMetrics').mockRejectedValue(
      new Error('synthetic metrics internals'),
    );

    await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(500, {
        error: 'Internal Server Error',
        statusCode: 500,
        message: 'Metrics collection failed',
      });
    expect(stream.output).not.toContain('synthetic metrics internals');
  });
});
