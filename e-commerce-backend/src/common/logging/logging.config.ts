import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Params } from 'nestjs-pino';
import type { DestinationStream } from 'pino';

type RequestWithId = Request & { id: string };
type RequestLogData = {
  id: string;
  method: string;
  route?: { path?: string | string[] };
};

export function serializeRequest(
  request: Pick<RequestLogData, 'id' | 'method'>,
): { requestId: string; method: string } {
  return { requestId: request.id, method: request.method };
}

function getRouteTemplate(request: Pick<RequestLogData, 'route'>): string {
  const path = request.route?.path;
  return Array.isArray(path) ? path.join('|') : (path ?? 'unmatched');
}

export function serializeResponse(
  response: {
    statusCode: number;
  },
  responseTime?: number,
): { statusCode: number; responseTime?: number } {
  return {
    statusCode: response.statusCode,
    ...(responseTime === undefined ? {} : { responseTime }),
  };
}

export function classifyHttpLogLevel(
  request: { route?: { path?: string | string[] } },
  response: { statusCode: number },
  error?: Error,
): 'silent' | 'error' | 'warn' | 'info' {
  const paths = Array.isArray(request.route?.path)
    ? request.route.path
    : [request.route?.path];
  const successfulHealthCheck =
    !error &&
    response.statusCode < 400 &&
    paths.some((path) => path === '/health' || path?.startsWith('/health/'));

  const successfulMetricsScrape =
    !error &&
    response.statusCode < 400 &&
    paths.some((path) => path === '/metrics' || path?.startsWith('/metrics/'));

  if (successfulHealthCheck) {
    return 'silent';
  }
  if (successfulMetricsScrape) {
    return 'silent';
  }
  const metricsAuthenticationFailure =
    response.statusCode === 401 &&
    paths.some((path) => path === '/metrics' || path?.startsWith('/metrics/'));
  if (metricsAuthenticationFailure) {
    return 'silent';
  }
  if (error || response.statusCode >= 500) {
    return 'error';
  }
  if (response.statusCode === 403 || response.statusCode === 429) {
    return 'warn';
  }
  return 'info';
}

export function serializeRequestCompletion(
  request: RequestLogData,
  response: Parameters<typeof serializeResponse>[0] & {
    writableFinished?: boolean;
  },
  completion: { responseTime?: number },
) {
  return {
    ...serializeRequest(request),
    routeTemplate: getRouteTemplate(request),
    ...serializeResponse(response, completion.responseTime),
    outcome: response.writableFinished === false ? 'aborted' : 'completed',
  };
}

export function createLoggingConfig(
  environment = process.env.NODE_ENV,
  destination?: DestinationStream,
): Params<RequestWithId, Response> {
  const usePrettyOutput =
    environment === 'development' || environment === undefined;

  const httpOptions = {
    level: 'info' as const,
    ...(usePrettyOutput
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              singleLine: true,
              translateTime: 'SYS:standard',
            },
          },
        }
      : {}),
    genReqId: (_request: RequestWithId, response: Response) => {
      const requestId = randomUUID();
      response.setHeader('X-Request-ID', requestId);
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
    customLogLevel: classifyHttpLogLevel,
    customSuccessObject: (
      request: RequestWithId,
      response: Response,
      completion: { responseTime: number },
    ) => ({
      ...serializeRequestCompletion(request, response, completion),
    }),
    customErrorObject: (
      request: RequestWithId,
      response: Response,
      _error: Error,
      completion: { responseTime: number },
    ) => ({
      ...serializeRequestCompletion(request, response, completion),
    }),
    customSuccessMessage: (_request: RequestWithId, response: Response) =>
      response.writableFinished
        ? 'HTTP request completed'
        : 'HTTP request aborted',
    customErrorMessage: (_request: RequestWithId, response: Response) =>
      response.writableFinished
        ? 'HTTP request failed'
        : 'HTTP request aborted',
  };
  const pinoHttp: Params<RequestWithId, Response>['pinoHttp'] = destination
    ? [httpOptions, destination]
    : httpOptions;

  return {
    pinoHttp,
  };
}
