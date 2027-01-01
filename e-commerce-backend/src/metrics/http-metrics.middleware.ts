import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { getRouteTemplate } from '../common/http/route-template.js';
import { MetricsService } from './metrics.service.js';
import type {
  HttpMetricMethod,
  HttpMetricStatusClass,
} from './metrics.service.js';

const EXCLUDED_PATHS = new Set([
  '/metrics',
  '/health',
  '/health/live',
  '/health/liveness',
  '/health/ready',
  '/health/readiness',
]);

type HttpMetricOutcome = 'completed' | 'aborted';

function normalizeMethod(method: string): HttpMetricMethod {
  const normalizedMethod = method.toUpperCase();
  switch (normalizedMethod) {
    case 'GET':
    case 'POST':
    case 'PATCH':
    case 'PUT':
    case 'DELETE':
    case 'HEAD':
    case 'OPTIONS':
      return normalizedMethod;
    default:
      return 'OTHER';
  }
}

function getStatusClass(
  statusCode: number,
  outcome: HttpMetricOutcome,
  headersSent: boolean,
): HttpMetricStatusClass {
  if (outcome === 'aborted' && !headersSent) return 'unknown';
  if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
    return 'unknown';
  }

  switch (Math.floor(statusCode / 100)) {
    case 1:
      return '1xx';
    case 2:
      return '2xx';
    case 3:
      return '3xx';
    case 4:
      return '4xx';
    case 5:
      return '5xx';
    default:
      return 'unknown';
  }
}

@Injectable()
export class HttpMetricsMiddleware implements NestMiddleware {
  private readonly logger = new Logger(HttpMetricsMiddleware.name);

  constructor(private readonly metrics: MetricsService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const normalizedPath =
      request.path.toLowerCase().replace(/\/+$/, '') || '/';
    if (EXCLUDED_PATHS.has(normalizedPath)) {
      next();
      return;
    }

    const startedAt = process.hrtime.bigint();
    try {
      this.metrics.incrementInFlight();
    } catch {
      this.reportMetricFailure();
      next();
      return;
    }

    let finalized = false;
    const finalize = (outcome: HttpMetricOutcome): void => {
      if (finalized) return;
      finalized = true;

      const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
      try {
        this.metrics.decrementInFlight();
      } catch {
        this.reportMetricFailure();
      }

      try {
        this.metrics.recordHttpRequest(
          {
            method: normalizeMethod(request.method),
            route: getRouteTemplate(request),
            status_class: getStatusClass(
              response.statusCode,
              outcome,
              response.headersSent,
            ),
            outcome,
          },
          durationSeconds,
        );
      } catch {
        this.reportMetricFailure();
      }
    };

    response.once('finish', () => finalize('completed'));
    response.once('close', () =>
      finalize(response.writableFinished ? 'completed' : 'aborted'),
    );

    next();
  }

  private reportMetricFailure(): void {
    try {
      this.logger.error('Failed to update HTTP request metrics.');
    } catch {
      // Telemetry failures must not change the outcome of a customer request.
    }
  }
}
