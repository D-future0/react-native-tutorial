import { get as httpGet, type Server } from 'node:http';
import { Writable } from 'node:stream';
import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { App } from 'supertest/types.js';
import { Logger, LoggerModule, PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { GlobalExceptionFilter } from '../filters/global-exception.filter.js';
import { HealthController } from '../../health/health.controller.js';
import { HealthService } from '../../health/health.service.js';
import { OrdersService } from '../../orders/orders.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { createLoggingConfig } from './logging.config.js';

const forgedRequestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const bodyPassword = 'synthetic-password-DO-NOT-LOG';
const bearerToken = 'synthetic-access-token-DO-NOT-LOG';
const refreshToken = 'synthetic-refresh-token-DO-NOT-LOG';
const cookieSecret = 'synthetic-cookie-DO-NOT-LOG';
const querySecret = 'synthetic-query-secret-DO-NOT-LOG';
const checkoutPersistence: {
  idempotency: Record<string, unknown> | null;
  outbox: Record<string, unknown> | null;
} = { idempotency: null, outbox: null };

function createDeferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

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

let abortStarted: ReturnType<typeof createDeferred>;
let finishAbortedRequest: ReturnType<typeof createDeferred>;
let serverResponseClosed: ReturnType<typeof createDeferred<boolean>>;

@Controller()
class LoggingTestController {
  constructor(private readonly logger: PinoLogger) {}

  @Get('resources/:resourceId')
  async getResource(@Req() request: Request): Promise<{ id: string }> {
    await new Promise((resolve) => setTimeout(resolve, 10));
    this.logger.info(
      {
        eventType: 'request-scoped-test',
        scopeTag: request.query.scopeTag,
      },
      'Scoped test event',
    );
    return { id: request.params.resourceId as string };
  }

  @Get('failure')
  fail(): never {
    throw new Error(`internal ${bodyPassword} ${bearerToken}`);
  }

  @Get('bad-request')
  badRequest(): never {
    throw new BadRequestException('Invalid synthetic request');
  }

  @Post('sensitive')
  @HttpCode(HttpStatus.OK)
  readSensitiveBody(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('abort')
  async abort(@Res() response: Response): Promise<void> {
    response.once('close', () => {
      serverResponseClosed.resolve(!response.writableFinished);
    });
    abortStarted.resolve();
    await finishAbortedRequest.promise;
    if (!response.destroyed) {
      response.end('done');
    }
  }
}

function createCheckoutPrismaStub(): PrismaService {
  const transaction = {
    orderIdempotency: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        checkoutPersistence.idempotency = data;
        return data;
      },
      update: async () => ({}),
    },
    product: {
      findMany: async () => [
        {
          id: 'product-log',
          name: 'Synthetic test product',
          priceCents: 1250,
          stockQuantity: 1,
          imageUrl: 'https://example.test/product.jpg',
        },
      ],
      updateMany: async () => ({ count: 1 }),
    },
    order: {
      create: async ({
        data,
      }: {
        data: {
          items: string;
          totalCents: number;
          deliveryAddress: string;
          userId: string;
        };
      }) => ({
        id: 'order-log-1',
        status: 'confirmed' as const,
        createdAt: new Date(),
        ...data,
      }),
    },
    notificationOutbox: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        checkoutPersistence.outbox = data;
        return { id: 'outbox-log-1' };
      },
    },
    notification: { create: async () => ({}) },
  };
  return {
    $transaction: (
      callback: (tx: typeof transaction) => Promise<unknown>,
    ) => callback(transaction),
  } as unknown as PrismaService;
}

@Controller()
class CheckoutCorrelationTestController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('checkout-correlation')
  async create(@Req() request: Request): Promise<{ id: string }> {
    const order = await this.ordersService.create(
      {
        items: [{ productId: 'product-log', quantity: 1 }],
        expectedTotalCents: 1250,
        deliveryAddress: 'synthetic-private-delivery-address',
      },
      'user-log',
      'synthetic-idempotency-key',
      typeof request.id === 'string' ? request.id : undefined,
    );
    return { id: order.id };
  }
}

describe('Pino HTTP log pipeline', () => {
  let app: INestApplication<App>;
  let logStream: CapturedLogStream;
  const healthService = {
    getLiveness: () => ({ status: 'ok' }),
    checkReadiness: vi.fn(),
  };

  beforeAll(async () => {
    abortStarted = createDeferred();
    finishAbortedRequest = createDeferred();
    serverResponseClosed = createDeferred();
    logStream = new CapturedLogStream();
    healthService.checkReadiness.mockResolvedValue({
      status: 'ok',
      database: 'ok',
    });

    const loggingConfig = createLoggingConfig('test', logStream);
    const module = await Test.createTestingModule({
      imports: [LoggerModule.forRoot(loggingConfig)],
      controllers: [
        LoggingTestController,
        HealthController,
        CheckoutCorrelationTestController,
      ],
      providers: [
        OrdersService,
        {
          provide: PrismaService,
          useValue: createCheckoutPrismaStub(),
        },
        {
          provide: HealthService,
          useValue: healthService,
        },
        {
          provide: APP_FILTER,
          useClass: GlobalExceptionFilter,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useLogger(app.get(Logger));
    await app.init();
  });

  beforeEach(() => {
    logStream.output = '';
    checkoutPersistence.idempotency = null;
    checkoutPersistence.outbox = null;
    healthService.checkReadiness.mockReset();
    healthService.checkReadiness.mockResolvedValue({
      status: 'ok',
      database: 'ok',
    });
    abortStarted = createDeferred();
    finishAbortedRequest = createDeferred();
    serverResponseClosed = createDeferred();
  });

  afterAll(async () => {
    finishAbortedRequest.resolve();
    await app.close();
  });

  it('ignores forged IDs, matches response IDs, logs duration, and uses route templates', async () => {
    const response = await request(app.getHttpServer())
      .get('/resources/real-customer-id?token=' + querySecret)
      .set('X-Request-ID', forgedRequestId)
      .expect(200);

    const requestId = response.headers['x-request-id'] as string;
    expect(requestId).toMatch(/^[\da-f-]{36}$/i);
    expect(requestId).not.toBe(forgedRequestId);

    await new Promise((resolve) => setImmediate(resolve));
    const completion = logStream
      .records()
      .find((record) => record.msg === 'HTTP request completed');
    expect(completion).toMatchObject({
      requestId,
      method: 'GET',
      routeTemplate: '/resources/:resourceId',
      statusCode: 200,
    });
    expect(completion?.responseTime).toEqual(expect.any(Number));
    expect(logStream.output).not.toContain('real-customer-id');
    expect(logStream.output).not.toContain(querySecret);
  });

  it('isolates request-scoped log context across concurrent requests', async () => {
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .get('/resources/first-resource-id')
        .query({ scopeTag: 'request-a' }),
      request(app.getHttpServer())
        .get('/resources/second-resource-id')
        .query({ scopeTag: 'request-b' }),
    ]);
    const firstId = first.headers['x-request-id'] as string;
    const secondId = second.headers['x-request-id'] as string;

    expect(firstId).not.toBe(secondId);
    await new Promise((resolve) => setImmediate(resolve));
    const scopedRecords = logStream
      .records()
      .filter((record) => record.eventType === 'request-scoped-test');
    expect(scopedRecords).toHaveLength(2);
    const requestIdsByTag = Object.fromEntries(
      scopedRecords.map((record) => [
        record.scopeTag,
        (record.req as Record<string, unknown>).requestId,
      ]),
    );
    expect(requestIdsByTag).toEqual({
      'request-a': firstId,
      'request-b': secondId,
    });
    expect(logStream.output).not.toContain('first-resource-id');
    expect(logStream.output).not.toContain('second-resource-id');
  });

  it('never logs request credentials, cookies, passwords, tokens, or query secrets', async () => {
    await request(app.getHttpServer())
      .post('/sensitive?refresh=' + querySecret)
      .set('Authorization', `Bearer ${bearerToken}`)
      .set('Cookie', `session=${cookieSecret}`)
      .send({
        password: bodyPassword,
        accessToken: bearerToken,
        refreshToken,
      })
      .expect(200, { status: 'ok' });

    await new Promise((resolve) => setImmediate(resolve));
    for (const secret of [
      bodyPassword,
      bearerToken,
      refreshToken,
      cookieSecret,
      querySecret,
    ]) {
      expect(logStream.output).not.toContain(secret);
    }
  });

  it('suppresses successful health completion records', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await new Promise((resolve) => setImmediate(resolve));

    expect(logStream.records()).toHaveLength(0);
  });

  it('emits the persisted checkout correlation metadata in actual Pino JSON logs', async () => {
    const response = await request(app.getHttpServer())
      .post('/checkout-correlation')
      .expect(201, { id: 'order-log-1' });
    const requestId = response.headers['x-request-id'] as string;

    await new Promise((resolve) => setImmediate(resolve));
    const checkoutRecords = logStream
      .records()
      .filter((record) => record.event === 'checkout.committed');

    expect(checkoutRecords).toHaveLength(1);
    const record = checkoutRecords[0];
    expect(record).toMatchObject({
      event: 'checkout.committed',
      requestId,
      originRequestId: requestId,
      orderId: 'order-log-1',
      outboxEventId: 'outbox-log-1',
    });
    expect(record?.correlationId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
    expect(checkoutPersistence.idempotency?.correlationId).toBe(
      record?.correlationId,
    );
    expect(checkoutPersistence.outbox?.correlationId).toBe(
      record?.correlationId,
    );
    expect(logStream.output).not.toContain(
      'synthetic-private-delivery-address',
    );
  });

  it('writes one error-level completion record for failed readiness', async () => {
    healthService.checkReadiness.mockResolvedValue({
      status: 'unavailable',
      database: 'unavailable',
    });

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503, { status: 'unavailable', database: 'unavailable' });
    const requestId = response.headers['x-request-id'] as string;

    await new Promise((resolve) => setImmediate(resolve));
    const completions = logStream
      .records()
      .filter((record) => record.requestId === requestId);
    expect(completions).toHaveLength(1);
    expect(completions[0]).toMatchObject({
      level: 50,
      requestId,
      routeTemplate: '/health/ready',
      statusCode: 503,
      msg: 'HTTP request failed',
    });
  });

  it('writes one canonical completion record per failed request', async () => {
    const response = await request(app.getHttpServer())
      .get('/failure')
      .expect(500, {
        statusCode: 500,
        message: 'Internal server error',
      });
    const requestId = response.headers['x-request-id'] as string;

    await new Promise((resolve) => setImmediate(resolve));
    const failures = logStream
      .records()
      .filter(
        (record) =>
          record.requestId === requestId &&
          record.msg === 'HTTP request failed',
      );
    expect(failures).toHaveLength(1);
    expect(logStream.output).not.toContain(bodyPassword);
    expect(logStream.output).not.toContain(bearerToken);
  });

  it('does not emit duplicate completion records for aborted requests', async () => {
    await app.listen(0, '127.0.0.1');
    const server = app.getHttpServer() as Server;
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected the test server to be listening on a TCP port');
    }

    const requestHandle = httpGet(
      `http://127.0.0.1:${address.port}/abort`,
      { headers: { Connection: 'close' } },
      () => undefined,
    );
    requestHandle.on('error', () => undefined);

    await abortStarted.promise;
    requestHandle.destroy();
    await expect(serverResponseClosed.promise).resolves.toBe(true);
    finishAbortedRequest.resolve();
    await new Promise((resolve) => setImmediate(resolve));

    const abortRecords = logStream
      .records()
      .filter(
        (record) =>
          record.msg === 'HTTP request aborted' &&
          record.routeTemplate === '/abort',
      );
    expect(abortRecords).toHaveLength(1);
    expect(abortRecords[0]).toMatchObject({ outcome: 'aborted' });
  });
});
