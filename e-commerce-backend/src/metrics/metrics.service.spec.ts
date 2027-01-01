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

  it('records HTTP counters, histogram observations, and in-flight requests', async () => {
    const service = new MetricsService();
    const labels = {
      method: 'GET',
      route: '/products/:id',
      status_class: '2xx',
      outcome: 'completed',
    } as const;

    service.incrementInFlight();
    service.recordHttpRequest(labels, 0.075);
    service.decrementInFlight();

    const metrics = await service.getMetrics();
    expect(metrics).toContain(
      'shoppi_http_requests_total{method="GET",route="/products/:id",status_class="2xx",outcome="completed",service="shoppi-api"} 1',
    );
    expect(metrics).toMatch(
      /shoppi_http_request_duration_seconds_bucket\{le="0\.1",service="shoppi-api",method="GET",route="\/products\/:id",status_class="2xx",outcome="completed"\} 1/,
    );
    expect(metrics).toContain(
      'shoppi_http_requests_in_flight{service="shoppi-api"} 0',
    );
  });

  it('clears its registry when the module shuts down', async () => {
    const service = new MetricsService();

    service.onModuleDestroy();

    expect((await service.getMetrics()).trim()).toBe('');
  });
});
