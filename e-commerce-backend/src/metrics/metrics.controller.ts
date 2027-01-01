import {
  Controller,
  Get,
  InternalServerErrorException,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { MetricsAuthGuard } from './metrics-auth.guard.js';
import { MetricsService } from './metrics.service.js';

@Controller('metrics')
@UseGuards(MetricsAuthGuard)
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  async getMetrics(@Res() response: Response): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    try {
      const metrics = await this.metrics.getMetrics();
      response
        .status(200)
        .setHeader('Content-Type', this.metrics.getContentType())
        .send(metrics);
    } catch {
      throw new InternalServerErrorException('Metrics collection failed');
    }
  }
}
