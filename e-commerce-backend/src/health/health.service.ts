import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface HealthStatus {
  status: 'ok' | 'unavailable';
  database: 'ok' | 'unavailable';
}

export const HEALTH_DATABASE_TIMEOUT_MS = 1000;
export const HEALTH_CACHE_TTL_MS = 3000;

const HEALTHY: HealthStatus = { status: 'ok', database: 'ok' };
const UNHEALTHY: HealthStatus = {
  status: 'unavailable',
  database: 'unavailable',
};

interface ReadinessProbe {
  response: Promise<HealthStatus>;
  timedOut: boolean;
}

interface CachedReadiness {
  result: HealthStatus;
  expiresAt: number;
}

@Injectable()
export class HealthService {
  private cachedReadiness?: CachedReadiness;
  private inFlightProbe?: ReadinessProbe;

  constructor(private readonly prisma: PrismaService) {}

  getLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }

  checkLiveness(): { status: 'ok' } {
    return this.getLiveness();
  }

  getReadiness(): Promise<HealthStatus> {
    if (
      this.cachedReadiness &&
      this.cachedReadiness.expiresAt > Date.now()
    ) {
      return Promise.resolve(this.cachedReadiness.result);
    }

    return (this.inFlightProbe ?? this.startProbe()).response;
  }

  async checkReadiness(): Promise<HealthStatus> {
    return this.getReadiness();
  }

  async isDatabaseHealthy(): Promise<boolean> {
    const readiness = await this.getReadiness();
    return readiness.status === 'ok';
  }

  private startProbe(): ReadinessProbe {
    const probe: ReadinessProbe = {
      response: Promise.resolve(UNHEALTHY),
      timedOut: false,
    };
    const query = Promise.resolve()
      .then(() => this.prisma.$queryRaw`SELECT 1`)
      .then(
        () => HEALTHY,
        () => UNHEALTHY,
      );

    probe.response = new Promise<HealthStatus>((resolve) => {
      const timeout = setTimeout(() => {
        probe.timedOut = true;
        this.cacheReadiness(UNHEALTHY);
        resolve(UNHEALTHY);
      }, HEALTH_DATABASE_TIMEOUT_MS);

      void query.then((result) => {
        clearTimeout(timeout);
        if (!probe.timedOut) {
          this.cacheReadiness(result);
        }
        if (this.inFlightProbe === probe) {
          this.inFlightProbe = undefined;
        }
        resolve(result);
      });
    });

    this.inFlightProbe = probe;
    return probe;
  }

  private cacheReadiness(result: HealthStatus): void {
    this.cachedReadiness = {
      result,
      expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
    };
  }
}
