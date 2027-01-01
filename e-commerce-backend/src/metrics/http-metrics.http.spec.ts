import { get as httpGet } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Controller,
  ForbiddenException,
  Get,
  Query,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { Logger, LoggerModule } from 'nestjs-pino';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { createLoggingConfig } from '../common/logging/logging.config.js';
import { MetricsModule } from './metrics.module.js';
import { MetricsService } from './metrics.service.js';

const metricsToken = 'f'.repeat(64);

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

type PendingRequestGate = {
  started: ReturnType<typeof createDeferred>;
  release: ReturnType<typeof createDeferred>;
};

let pendingRequests = new Map<string, PendingRequestGate>();

class UnauthorizedTestGuard {
  canActivate(): boolean {
    throw new UnauthorizedException();
  }
}

class ForbiddenTestGuard {
  canActivate(): boolean {
    throw new ForbiddenException();
  }
}

function configurePendingRequests(...slots: string[]): void {
  pendingRequests = new Map(
    slots.map((slot) => [
      slot,
      { started: createDeferred(), release: createDeferred() },
    ]),
  );
}

function getInFlightCount(metrics: string): number {
  const gauge = metrics
    .split('\n')
    .find((line) => line.startsWith('shoppi_http_requests_in_flight{'));
  if (!gauge) throw new Error('In-flight HTTP gauge is missing.');
  return Number(gauge.split(' ').at(-1));
}

@Controller()
class HttpMetricsTestController {
  @Get('products/:id')
  getProduct(): { ok: true } {
    return { ok: true };
  }

  @Get('unauthorized')
  @UseGuards(UnauthorizedTestGuard)
  unauthorized(): string {
    return 'not authorized';
  }

  @Get('forbidden')
  @UseGuards(ForbiddenTestGuard)
  forbidden(): string {
    return 'not allowed';
  }

  @Get('failure')
  failure(): never {
    throw new Error('private internal failure');
  }

  @Get('pending')
  async pending(@Query('slot') slot: string): Promise<{ ok: true }> {
    const gate = pendingRequests.get(slot);
    if (!gate) throw new Error('No pending request gate configured.');
    gate.started.resolve();
    await gate.release.promise;
    return { ok: true };
  }

  @Get('health')
  getHealth(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('health/live')
  getLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('health/liveness')
  getLivenessAlias(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('health/ready')
  getReadiness(): never {
    throw new ServiceUnavailableException();
  }

  @Get('health/readiness')
  getReadinessAlias(): { status: 'ok' } {
    return { status: 'ok' };
  }
}

function findMetricLines(metrics: string): string[] {
  return metrics.split('\n').filter((line) => line.startsWith('shoppi_http_'));
}

function hasCounter(
  metrics: string,
  labels: {
    method: string;
    route: string;
    statusClass: string;
    outcome: string;
  },
): boolean {
  const labelText = [
    `method="${labels.method}"`,
    `route="${labels.route}"`,
    `status_class="${labels.statusClass}"`,
    `outcome="${labels.outcome}"`,
  ].join(',');
  return metrics
    .split('\n')
    .some(
      (line) =>
        line.startsWith('shoppi_http_requests_total{') &&
        line.includes(labelText),
    );
}

async function waitForMetric(
  metrics: MetricsService,
  predicate: (output: string) => boolean,
): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const output = await metrics.getMetrics();
    if (predicate(output)) return output;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Expected HTTP metric was not recorded.');
}

describe('HTTP metrics integration', () => {
  let app: INestApplication<App>;
  let metrics: MetricsService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot(createLoggingConfig('test')),
        MetricsModule,
      ],
      controllers: [HttpMetricsTestController],
      providers: [UnauthorizedTestGuard, ForbiddenTestGuard],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) =>
          key === 'METRICS_ENABLED' ? 'true' : metricsToken,
      })
      .compile();

    app = module.createNestApplication();
    app.useLogger(app.get(Logger));
    app.enableCors({
      origin: ['https://shoppi.example'],
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Accept', 'Authorization', 'Content-Type'],
      exposedHeaders: ['X-Request-ID'],
    });
    await app.init();
    await app.listen(0, '127.0.0.1');
    metrics = app.get(MetricsService);
  }, 30_000);

  afterAll(async () => {
    for (const gate of pendingRequests.values()) gate.release.resolve();
    await app.close();
  });

  it('records bounded completed request labels and excludes infrastructure traffic', async () => {
    await request(app.getHttpServer())
      .get('/products/product-id-one?email=private@example.com')
      .expect(200);
    await request(app.getHttpServer())
      .get('/products/product-id-two?token=private-query-value')
      .expect(200);
    await request(app.getHttpServer()).get('/unauthorized').expect(401);
    await request(app.getHttpServer()).get('/forbidden').expect(403);
    await request(app.getHttpServer())
      .get('/unknown/random-private-value?email=private@example.com')
      .expect(404);
    await request(app.getHttpServer()).get('/failure').expect(500);

    let output = await metrics.getMetrics();
    expect(
      output.match(
        /shoppi_http_requests_total\{method="GET",route="\/products\/:id",status_class="2xx",outcome="completed",service="shoppi-api"\} 2/,
      ),
    ).not.toBeNull();
    expect(
      hasCounter(output, {
        method: 'GET',
        route: '/unauthorized',
        statusClass: '4xx',
        outcome: 'completed',
      }),
    ).toBe(true);
    expect(
      hasCounter(output, {
        method: 'GET',
        route: '/forbidden',
        statusClass: '4xx',
        outcome: 'completed',
      }),
    ).toBe(true);
    expect(
      hasCounter(output, {
        method: 'GET',
        route: 'unmatched',
        statusClass: '4xx',
        outcome: 'completed',
      }),
    ).toBe(true);
    expect(
      hasCounter(output, {
        method: 'GET',
        route: '/failure',
        statusClass: '5xx',
        outcome: 'completed',
      }),
    ).toBe(true);
    expect(output).not.toContain('product-id-one');
    expect(output).not.toContain('product-id-two');
    expect(output).not.toContain('private@example.com');
    expect(output).not.toContain('private-query-value');
    expect(output).not.toContain('random-private-value');

    const infrastructureBaseline = findMetricLines(await metrics.getMetrics());

    for (const path of [
      '/health',
      '/health/live',
      '/health/liveness',
      '/health/readiness',
      '/health/live/',
      '/health/live?probe=true',
      '/HEALTH/LIVE',
    ]) {
      await request(app.getHttpServer()).get(path).expect(200);
    }
    await request(app.getHttpServer()).get('/health/ready').expect(503);

    await request(app.getHttpServer()).get('/metrics').expect(401);
    await request(app.getHttpServer())
      .get('/metrics/')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/METRICS')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .options('/products/product-id')
      .set('Origin', 'https://shoppi.example')
      .set('Access-Control-Request-Method', 'GET')
      .expect(204);
    await request(app.getHttpServer())
      .post('/products/product-id')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);

    expect(findMetricLines(await metrics.getMetrics())).toEqual(
      infrastructureBaseline,
    );
  });

  it('tracks concurrent requests and decrements the gauge after completion', async () => {
    configurePendingRequests('one', 'two', 'three');
    const responses: Array<Promise<request.Response>> = [];

    for (const [index, slot] of ['one', 'two', 'three'].entries()) {
      responses.push(
        request(app.getHttpServer())
          .get(`/pending?slot=${slot}`)
          .then((response) => response),
      );
      await pendingRequests.get(slot)!.started.promise;
      expect(getInFlightCount(await metrics.getMetrics())).toBe(index + 1);
    }

    for (const [index, slot] of ['one', 'two', 'three'].entries()) {
      pendingRequests.get(slot)!.release.resolve();
      expect((await responses[index]).status).toBe(200);
      const remaining = 2 - index;
      const count = getInFlightCount(await metrics.getMetrics());
      expect(count).toBe(remaining);
      expect(count).toBeGreaterThanOrEqual(0);
    }
  });

  it('records a client abort before headers as aborted with unknown status', async () => {
    configurePendingRequests('abort');
    const address = app.getHttpServer().address() as AddressInfo;
    const clientRequest = httpGet({
      hostname: '127.0.0.1',
      port: address.port,
      path: '/pending?slot=abort',
    });
    clientRequest.on('error', () => {});

    try {
      await pendingRequests.get('abort')!.started.promise;
      clientRequest.destroy();

      const output = await waitForMetric(metrics, (current) =>
        hasCounter(current, {
          method: 'GET',
          route: '/pending',
          statusClass: 'unknown',
          outcome: 'aborted',
        }),
      );
      expect(
        hasCounter(output, {
          method: 'GET',
          route: '/pending',
          statusClass: 'unknown',
          outcome: 'aborted',
        }),
      ).toBe(true);
      expect(output).toContain(
        'shoppi_http_requests_in_flight{service="shoppi-api"} 0',
      );
    } finally {
      pendingRequests.get('abort')!.release.resolve();
    }
  });
});
