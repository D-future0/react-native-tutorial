import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import { HttpMetricsMiddleware } from './http-metrics.middleware.js';
import type { MetricsService } from './metrics.service.js';

function createMiddleware() {
  const metrics = {
    incrementInFlight: vi.fn(),
    decrementInFlight: vi.fn(),
    recordHttpRequest: vi.fn(),
  };
  return {
    middleware: new HttpMetricsMiddleware(metrics as unknown as MetricsService),
    metrics,
  };
}

function createRequest(path: string, routePath?: string, method = 'GET') {
  return {
    path,
    method,
    route: routePath === undefined ? undefined : { path: routePath },
  } as Request;
}

function createResponse() {
  return Object.assign(new EventEmitter(), {
    statusCode: 200,
    headersSent: false,
    writableFinished: false,
  }) as unknown as Response;
}

describe('HttpMetricsMiddleware', () => {
  it('records a completed request once when finish and close both fire', () => {
    const { middleware, metrics } = createMiddleware();
    const request = createRequest('/products/id', '/products/:id');
    const response = createResponse();
    const next = vi.fn() as NextFunction;

    middleware.use(request, response, next);
    expect(next).toHaveBeenCalledOnce();
    response.statusCode = 200;
    response.headersSent = true;
    response.writableFinished = true;
    response.emit('finish');
    response.emit('close');

    expect(metrics.incrementInFlight).toHaveBeenCalledOnce();
    expect(metrics.decrementInFlight).toHaveBeenCalledOnce();
    expect(metrics.recordHttpRequest).toHaveBeenCalledOnce();
    expect(metrics.recordHttpRequest).toHaveBeenCalledWith(
      {
        method: 'GET',
        route: '/products/:id',
        status_class: '2xx',
        outcome: 'completed',
      },
      expect.any(Number),
    );
  });

  it('marks an aborted response without sent headers as unknown', () => {
    const { middleware, metrics } = createMiddleware();
    const response = createResponse();

    middleware.use(
      createRequest('/unmatched/private-value'),
      response,
      vi.fn() as NextFunction,
    );
    response.emit('close');

    expect(metrics.recordHttpRequest).toHaveBeenCalledWith(
      {
        method: 'GET',
        route: 'unmatched',
        status_class: 'unknown',
        outcome: 'aborted',
      },
      expect.any(Number),
    );
    expect(metrics.decrementInFlight).toHaveBeenCalledOnce();
  });

  it('normalizes unsupported methods to OTHER', () => {
    const { middleware, metrics } = createMiddleware();
    const response = createResponse();

    middleware.use(
      createRequest('/products', '/products', 'TRACE'),
      response,
      vi.fn() as NextFunction,
    );
    response.headersSent = true;
    response.writableFinished = true;
    response.emit('finish');

    expect(metrics.recordHttpRequest).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'OTHER' }),
      expect.any(Number),
    );
  });

  it('excludes infrastructure paths and continues when metric collection fails', () => {
    const { middleware, metrics } = createMiddleware();
    const excludedNext = vi.fn() as NextFunction;
    middleware.use(
      createRequest('/health/ready'),
      createResponse(),
      excludedNext,
    );
    expect(excludedNext).toHaveBeenCalledOnce();
    expect(metrics.incrementInFlight).not.toHaveBeenCalled();

    vi.mocked(metrics.incrementInFlight).mockImplementation(() => {
      throw new Error('metrics unavailable');
    });
    const next = vi.fn() as NextFunction;

    expect(() =>
      middleware.use(createRequest('/products'), createResponse(), next),
    ).not.toThrow();
    expect(next).toHaveBeenCalledOnce();
  });
});
