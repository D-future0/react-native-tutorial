import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import {
  MetricsAuthGuard,
  validateMetricsConfiguration,
} from './metrics-auth.guard.js';

const validToken = 'a'.repeat(64);

function createGuard(
  enabled: string,
  token: string,
  logger = { warn: vi.fn() },
) {
  const config = {
    get: (key: string) => (key === 'METRICS_ENABLED' ? enabled : token),
  } as unknown as ConfigService;
  return new MetricsAuthGuard(config, logger as unknown as PinoLogger);
}

function createContext(authorization?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: authorization === undefined ? {} : { authorization },
      }),
      getResponse: () => ({ setHeader: vi.fn() }),
    }),
  } as ExecutionContext;
}

describe('MetricsAuthGuard', () => {
  it('returns 404 when metrics are disabled', () => {
    const guard = createGuard('false', '');

    expect(() => guard.canActivate(createContext())).toThrow(NotFoundException);
  });

  it('rejects invalid enabled configuration with a sanitized startup error', () => {
    for (const [enabled, token] of [
      ['true', ''],
      ['true', 'not-a-secure-token'],
      ['yes', validToken],
    ]) {
      expect(() => validateMetricsConfiguration(enabled, token)).toThrow(
        'Metrics configuration is invalid.',
      );
    }
  });

  it.each([
    undefined,
    'Basic abc',
    'Bearer',
    `Bearer ${validToken} extra`,
    `Bearer ${'z'.repeat(64)}`,
    `Bearer ${validToken}${'a'.repeat(600)}`,
  ])(
    'rejects absent, malformed, incorrect, or oversized credentials',
    (header) => {
      const guard = createGuard('true', validToken);

      expect(() => guard.canActivate(createContext(header))).toThrow(
        UnauthorizedException,
      );
    },
  );

  it('authorizes a correctly formatted bearer token', () => {
    const guard = createGuard('true', validToken);

    expect(guard.canActivate(createContext(`Bearer ${validToken}`))).toBe(true);
  });

  it('rejects a correctly formatted but incorrect bearer token', () => {
    const guard = createGuard('true', validToken);

    expect(() =>
      guard.canActivate(createContext(`Bearer ${'b'.repeat(64)}`)),
    ).toThrow(UnauthorizedException);
  });

  it('rate-limits sanitized authentication failure diagnostics', () => {
    const logger = { warn: vi.fn() };
    const guard = createGuard('true', validToken, logger);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(() =>
        guard.canActivate(createContext(`Bearer ${'b'.repeat(64)}`)),
      ).toThrow(UnauthorizedException);
    }

    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith({
      event: 'metrics.authentication.failed',
      suppressedAttempts: 0,
    });
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(validToken);
  });
});
