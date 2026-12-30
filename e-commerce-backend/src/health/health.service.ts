import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface HealthStatus {
  status: 'ok' | 'unavailable';
  database: 'ok' | 'unavailable';
}

export const HEALTH_DATABASE_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  getLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }

  checkLiveness(): { status: 'ok' } {
    return this.getLiveness();
  }

  async getReadiness(): Promise<HealthStatus> {
    let timeout: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Database health check timed out')),
            HEALTH_DATABASE_TIMEOUT_MS,
          );
        }),
      ]);

      return { status: 'ok', database: 'ok' };
    } catch {
      return { status: 'unavailable', database: 'unavailable' };
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  async checkReadiness(): Promise<HealthStatus> {
    return this.getReadiness();
  }

  async isDatabaseHealthy(): Promise<boolean> {
    const readiness = await this.getReadiness();
    return readiness.status === 'ok';
  }
}
