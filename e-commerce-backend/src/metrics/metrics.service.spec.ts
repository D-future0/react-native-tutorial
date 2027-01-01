import { register as defaultRegistry } from 'prom-client';
import { MetricsService } from './metrics.service.js';

describe('MetricsService', () => {
  it('exposes default process metrics from a dedicated registry', async () => {
    const service = new MetricsService();
    const metrics = await service.getMetrics();

    expect(service.getContentType()).toContain('text/plain');
    expect(metrics).toContain('# HELP shoppi_process_resident_memory_bytes');
    expect(metrics).toContain('shoppi_process_start_time_seconds');
    expect(metrics).toContain('shoppi_nodejs_heap_size_used_bytes');
    expect(metrics).toContain('service="shoppi-api"');
  });

  it('creates isolated registries for separate service instances', async () => {
    const first = new MetricsService();
    const second = new MetricsService();

    expect(first).not.toBe(second);
    expect(await first.getMetrics()).toContain(
      '# HELP shoppi_process_cpu_seconds_total',
    );
    expect(await second.getMetrics()).toContain(
      '# HELP shoppi_process_cpu_seconds_total',
    );
    expect(
      (await defaultRegistry.getMetricsAsJSON()).some((metric) =>
        metric.name.startsWith('shoppi_'),
      ),
    ).toBe(false);
  });

  it('clears its registry when the module shuts down', async () => {
    const service = new MetricsService();

    service.onModuleDestroy();

    expect((await service.getMetrics()).trim()).toBe('');
  });
});
