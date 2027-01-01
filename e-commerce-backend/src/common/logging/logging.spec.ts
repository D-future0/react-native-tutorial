import type { ArgumentsHost } from '@nestjs/common';
import {
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GlobalExceptionFilter } from '../filters/global-exception.filter.js';
import {
  classifyHttpLogLevel,
  createLoggingConfig,
  serializeRequest,
  serializeRequestCompletion,
  serializeResponse,
} from './logging.config.js';

describe('safe logging metadata', () => {
  it('serializes only the request ID and HTTP method', () => {
    const request = {
      id: 'request-id',
      method: 'POST',
      url: '/checkout?token=secret',
      route: { path: '/checkout/:id' },
      headers: { authorization: 'Bearer secret', cookie: 'session-secret' },
      body: {
        password: 'password-secret',
        deliveryAddress: 'private-address',
      },
    };

    expect(serializeRequest(request)).toEqual({
      requestId: 'request-id',
      method: 'POST',
    });
  });

  it('serializes only the response status code', () => {
    const response = {
      statusCode: 201,
      headers: { 'set-cookie': 'session-secret' },
      body: { refreshToken: 'refresh-secret' },
    };

    expect(serializeResponse(response)).toEqual({ statusCode: 201 });
  });

  it('includes route template, status, and response duration in completion metadata', () => {
    expect(
      serializeRequestCompletion(
        {
          id: 'request-id',
          method: 'GET',
          url: '/orders/customer-email@example.com?token=secret',
          route: { path: '/orders/:id' },
        },
        { statusCode: 200, writableFinished: true },
        { responseTime: 12.5 },
      ),
    ).toEqual({
      requestId: 'request-id',
      method: 'GET',
      routeTemplate: '/orders/:id',
      statusCode: 200,
      responseTime: 12.5,
      outcome: 'completed',
    });
  });

  it('classifies status codes according to the HTTP logging policy', () => {
    expect(
      classifyHttpLogLevel(
        { route: { path: '/health/ready' } },
        { statusCode: 200 },
      ),
    ).toBe('silent');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/health/ready' } },
        { statusCode: 503 },
      ),
    ).toBe('error');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/metrics' } },
        { statusCode: 200 },
      ),
    ).toBe('silent');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/metrics' } },
        { statusCode: 401 },
      ),
    ).toBe('silent');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 400 },
      ),
    ).toBe('info');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 401 },
      ),
    ).toBe('info');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 403 },
      ),
    ).toBe('warn');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 404 },
      ),
    ).toBe('info');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 409 },
      ),
    ).toBe('info');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 429 },
      ),
    ).toBe('warn');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 200 },
      ),
    ).toBe('info');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 503 },
      ),
    ).toBe('error');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 200 },
        new Error('synthetic error'),
      ),
    ).toBe('error');
  });

  it('uses pretty output only in development', () => {
    expect(createLoggingConfig('development').pinoHttp).toMatchObject({
      transport: { target: 'pino-pretty' },
    });
    expect(createLoggingConfig('production').pinoHttp).not.toHaveProperty(
      'transport',
    );
  });

  it('returns a generic 500 without exposing unhandled exception details', () => {
    const filter = new GlobalExceptionFilter();
    const response = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          id: 'request-id',
          method: 'POST',
          headers: { authorization: 'Bearer secret' },
          body: { password: 'password-secret' },
        }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new Error('database://private-connection'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('does not expose exception messages or credentials in 500 responses', () => {
    const filter = new GlobalExceptionFilter();
    const response = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          id: 'request-id',
          method: 'POST',
        }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new Error('password-secret and refresh-secret'), host);

    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('preserves the safe database readiness response for HTTP 503', () => {
    const filter = new GlobalExceptionFilter();
    const response = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ id: 'request-id', method: 'GET' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    filter.catch(
      new ServiceUnavailableException({
        status: 'unavailable',
        database: 'unavailable',
      }),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({
      status: 'unavailable',
      database: 'unavailable',
    });
  });

  it('preserves explicit HTTP exception response contracts', () => {
    const filter = new GlobalExceptionFilter();
    const response = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ id: 'request-id', method: 'POST' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    filter.catch(
      new InternalServerErrorException('Could not store the profile image.'),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Could not store the profile image.',
      error: 'Internal Server Error',
    });
  });
});
