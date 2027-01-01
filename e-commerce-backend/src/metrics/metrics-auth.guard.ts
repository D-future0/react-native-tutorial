import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';

const METRICS_TOKEN_PATTERN = /^[\da-f]{64}$/i;
const MAX_AUTHORIZATION_LENGTH = 512;
const AUTH_FAILURE_LOG_INTERVAL_MS = 60_000;

export interface MetricsConfiguration {
  enabled: boolean;
  token?: string;
}

export function validateMetricsConfiguration(
  enabledValue: unknown,
  tokenValue: unknown,
): MetricsConfiguration {
  if (
    enabledValue !== undefined &&
    enabledValue !== 'true' &&
    enabledValue !== 'false'
  ) {
    throw new Error('Metrics configuration is invalid.');
  }

  const enabled = enabledValue === 'true';
  if (!enabled) return { enabled: false };

  if (
    typeof tokenValue !== 'string' ||
    !METRICS_TOKEN_PATTERN.test(tokenValue)
  ) {
    throw new Error('Metrics configuration is invalid.');
  }

  return { enabled: true, token: tokenValue };
}

@Injectable()
export class MetricsAuthGuard implements CanActivate {
  private readonly configuration: MetricsConfiguration;
  private readonly logger: PinoLogger;
  private lastFailureLogAt = 0;
  private suppressedFailureCount = 0;

  constructor(config: ConfigService, logger: PinoLogger) {
    this.logger = logger;
    this.configuration = validateMetricsConfiguration(
      config.get<unknown>('METRICS_ENABLED'),
      config.get<unknown>('METRICS_AUTH_TOKEN'),
    );
  }

  canActivate(context: ExecutionContext): boolean {
    const response = context.switchToHttp().getResponse<Response>();
    response.setHeader('Cache-Control', 'no-store');

    if (!this.configuration.enabled) {
      throw new NotFoundException();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    if (
      typeof authorization !== 'string' ||
      authorization.length > MAX_AUTHORIZATION_LENGTH
    ) {
      this.logAuthenticationFailure();
      throw new UnauthorizedException('Invalid metrics credentials');
    }

    const match = /^Bearer ([\da-f]{64})$/i.exec(authorization);
    if (!match || !this.configuration.token) {
      this.logAuthenticationFailure();
      throw new UnauthorizedException('Invalid metrics credentials');
    }

    const suppliedHash = createHash('sha256').update(match[1]).digest();
    const expectedHash = createHash('sha256')
      .update(this.configuration.token)
      .digest();
    if (!timingSafeEqual(suppliedHash, expectedHash)) {
      this.logAuthenticationFailure();
      throw new UnauthorizedException('Invalid metrics credentials');
    }

    return true;
  }

  private logAuthenticationFailure(): void {
    this.suppressedFailureCount += 1;
    const now = Date.now();
    if (now - this.lastFailureLogAt < AUTH_FAILURE_LOG_INTERVAL_MS) return;

    this.logger.warn({
      event: 'metrics.authentication.failed',
      suppressedAttempts: this.suppressedFailureCount - 1,
    });
    this.lastFailureLogAt = now;
    this.suppressedFailureCount = 0;
  }
}
