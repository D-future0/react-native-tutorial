import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { collectDefaultMetrics, Registry } from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly registry = new Registry();

  constructor() {
    this.registry.setDefaultLabels({ service: 'shoppi-api' });
    collectDefaultMetrics({
      register: this.registry,
      prefix: 'shoppi_',
    });
  }

  getContentType(): string {
    return this.registry.contentType;
  }

  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  onModuleDestroy(): void {
    this.registry.clear();
  }
}
