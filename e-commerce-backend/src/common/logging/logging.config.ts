import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Params } from 'nestjs-pino';

type RequestWithId = Request & { id: string };

export function serializeRequest(request: {
  id: string;
  method: string;
}): { requestId: string; method: string } {
  return { requestId: request.id, method: request.method };
}

export function serializeResponse(response: {
  statusCode: number;
}): { statusCode: number } {
  return { statusCode: response.statusCode };
}

export function createLoggingConfig(): Params<RequestWithId, Response> {
  return {
    pinoHttp: {
      level: 'info',
      genReqId: (_request, response) => {
        const requestId = randomUUID();
        response.setHeader('X-Request-Id', requestId);
        return requestId;
      },
      serializers: {
        req: serializeRequest,
        res: serializeResponse,
        err: () => ({ type: 'request_error' }),
      },
      redact: {
        paths: [
          'req.headers',
          'req.body',
          'res.headers',
          'res.body',
          'err.message',
          'err.stack',
          'password',
          'accessToken',
          'refreshToken',
          'authorization',
          'cookie',
          'deliveryAddress',
          'email',
          'expoPushToken',
          'deviceRevocationSecret',
          'DATABASE_URL',
          'CLOUDINARY_API_KEY',
          'CLOUDINARY_API_SECRET',
          'FIREBASE_PRIVATE_KEY',
        ],
        remove: true,
      },
      customLogLevel: (_request, response, error) => {
        if (error || response.statusCode >= 500) {
          return 'error';
        }
        if (response.statusCode >= 400) {
          return 'warn';
        }
        return 'info';
      },
      customSuccessObject: (request, response) => ({
        ...serializeRequest(request),
        ...serializeResponse(response),
      }),
      customErrorObject: (request, response) => ({
        ...serializeRequest(request),
        ...serializeResponse(response),
      }),
      customSuccessMessage: () => 'HTTP request completed',
      customErrorMessage: () => 'HTTP request failed',
    },
  };
}
