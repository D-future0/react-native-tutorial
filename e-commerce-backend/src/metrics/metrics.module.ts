import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MetricsAuthGuard } from './metrics-auth.guard.js';
import { MetricsController } from './metrics.controller.js';
import { MetricsService } from './metrics.service.js';

@Module({
  imports: [ConfigModule],
  controllers: [MetricsController],
  providers: [MetricsAuthGuard, MetricsService],
  exports: [MetricsService],
})
export class MetricsModule {}
