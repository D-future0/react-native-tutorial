import { get as httpGet } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Controller,
  ForbiddenException,
  Get,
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

let pendingStarted = createDeferred();
let releasePending = createDeferred();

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

function resetPendingRequest(): void {
  pendingStarted = createDeferred();
  releasePending = createDeferred();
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
  async pending(): Promise<{ ok: true }> {
    pendingStarted.resolve();
    await releasePending.promise;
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
    await app.init();
    await app.listen(0, '127.0.0.1');
    metrics = app.get(MetricsService);
  }, 30_000);

  afterAll(async () => {
    releasePending.resolve();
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

    for (const path of [
      '/health',
      '/health/live',
      '/health/liveness',
      '/health/readiness',
    ]) {
      await request(app.getHttpServer()).get(path).expect(200);
    }
    await request(app.getHttpServer()).get('/health/ready').expect(503);

    const beforeMetricsScrape = findMetricLines(await metrics.getMetrics());
    await request(app.getHttpServer()).get('/metrics').expect(401);
    expect(findMetricLines(await metrics.getMetrics())).toEqual(
      beforeMetricsScrape,
    );
    await request(app.getHttpServer())
      .get('/metrics')
      .set('Authorization', `Bearer ${metricsToken}`)
      .expect(200);
    output = await metrics.getMetrics();
    expect(findMetricLines(output)).toEqual(beforeMetricsScrape);
  });

  it('tracks concurrent requests and decrements the gauge after completion', async () => {
    resetPendingRequest();
    const pendingResponse = request(app.getHttpServer())
      .get('/pending')
      .then((response) => response);

    await pendingStarted.promise;
    expect(await metrics.getMetrics()).toContain(
      'shoppi_http_requests_in_flight{service="shoppi-api"} 1',
    );

    releasePending.resolve();
    expect((await pendingResponse).status).toBe(200);
    expect(await metrics.getMetrics()).toContain(
      'shoppi_http_requests_in_flight{service="shoppi-api"} 0',
    );
  });

  it('records a client abort before headers as aborted with unknown status', async () => {
    resetPendingRequest();
    const address = app.getHttpServer().address() as AddressInfo;
    const clientRequest = httpGet({
      hostname: '127.0.0.1',
      port: address.port,
      path: '/pending',
    });
    clientRequest.on('error', () => {});

    try {
      await pendingStarted.promise;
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
      releasePending.resolve();
    }
  });
});
