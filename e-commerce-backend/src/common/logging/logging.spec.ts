import type { ArgumentsHost } from '@nestjs/common';
import {
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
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
        { statusCode: 200 },
        { responseTime: 12.5 },
      ),
    ).toEqual({
      requestId: 'request-id',
      method: 'GET',
      routeTemplate: '/orders/:id',
      statusCode: 200,
      responseTime: 12.5,
    });
  });

  it('selects safe log levels and suppresses only successful health checks', () => {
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
        { route: { path: '/orders/:id' } },
        { statusCode: 401 },
      ),
    ).toBe('warn');
    expect(
      classifyHttpLogLevel(
        { route: { path: '/orders/:id' } },
        { statusCode: 200 },
      ),
    ).toBe('info');
  });

  it('uses pretty output only in development', () => {
    expect(createLoggingConfig('development').pinoHttp).toMatchObject({
      transport: { target: 'pino-pretty' },
    });
    expect(createLoggingConfig('production').pinoHttp).not.toHaveProperty(
      'transport',
    );
  });

  it('logs allowlisted metadata for internal exceptions', () => {
    const errorLogger = vi.fn();
    const logger = {
      error: errorLogger,
      warn: vi.fn(),
    } as unknown as PinoLogger;
    const filter = new GlobalExceptionFilter(logger);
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

    expect(errorLogger).toHaveBeenCalledWith(
      { requestId: 'request-id', method: 'POST', statusCode: 500 },
      'HTTP request failed',
    );
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('does not log unhandled exception messages', () => {
    const errorLogger = vi.fn();
    const logger = {
      error: errorLogger,
      warn: vi.fn(),
    } as unknown as PinoLogger;
    const filter = new GlobalExceptionFilter(logger);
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

    expect(errorLogger).toHaveBeenCalledWith(
      { requestId: 'request-id', method: 'POST', statusCode: 500 },
      'HTTP request failed',
    );
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
  });

  it('preserves the safe database readiness response for HTTP 503', () => {
    const logger = {
      error: vi.fn(),
      warn: vi.fn(),
    } as unknown as PinoLogger;
    const filter = new GlobalExceptionFilter(logger);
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
    const logger = {
      error: vi.fn(),
      warn: vi.fn(),
    } as unknown as PinoLogger;
    const filter = new GlobalExceptionFilter(logger);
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
