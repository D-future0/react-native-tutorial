import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HealthService, HealthStatus } from './health.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  getHealth(): { status: 'ok' } {
    return this.healthService.getLiveness();
  }

  @Get('live')
  @HttpCode(HttpStatus.OK)
  getLiveness(): { status: 'ok' } {
    return this.healthService.getLiveness();
  }

  @Get('liveness')
  @HttpCode(HttpStatus.OK)
  getLivenessAlias(): { status: 'ok' } {
    return this.healthService.getLiveness();
  }

  @Get('ready')
  @HttpCode(HttpStatus.OK)
  async getReadiness(): Promise<HealthStatus> {
    const result = await this.healthService.checkReadiness();
    if (result.status !== 'ok') {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        database: 'unavailable',
      });
    }
    return result;
  }

  @Get('readiness')
  @HttpCode(HttpStatus.OK)
  async getReadinessAlias(): Promise<HealthStatus> {
    return this.getReadiness();
  }
}
