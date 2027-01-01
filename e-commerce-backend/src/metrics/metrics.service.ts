import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';

const HTTP_REQUEST_LABELS = [
  'method',
  'route',
  'status_class',
  'outcome',
] as const;

export type HttpRequestMetricLabels = {
  method: HttpMetricMethod;
  route: string;
  status_class: HttpMetricStatusClass;
  outcome: 'completed' | 'aborted';
};

type HttpRequestMetricLabelName = (typeof HTTP_REQUEST_LABELS)[number];

export type HttpMetricMethod =
  'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'OTHER';
export type HttpMetricStatusClass =
  '1xx' | '2xx' | '3xx' | '4xx' | '5xx' | 'unknown';

@Injectable()
export class MetricsService implements OnModuleDestroy {
  private readonly registry = new Registry();
  private readonly httpRequests = new Counter<HttpRequestMetricLabelName>({
    name: 'shoppi_http_requests_total',
    help: 'Total finalized HTTP requests',
    labelNames: HTTP_REQUEST_LABELS,
    registers: [this.registry],
  });
  private readonly httpRequestDuration =
    new Histogram<HttpRequestMetricLabelName>({
      name: 'shoppi_http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: HTTP_REQUEST_LABELS,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60],
      registers: [this.registry],
    });
  private readonly httpRequestsInFlight = new Gauge({
    name: 'shoppi_http_requests_in_flight',
    help: 'Current number of in-flight HTTP requests',
    registers: [this.registry],
  });

  constructor() {
    this.registry.setDefaultLabels({ service: 'shoppi-api' });
    collectDefaultMetrics({
      register: this.registry,
      prefix: 'shoppi_',
    });
  }

  incrementInFlight(): void {
    this.httpRequestsInFlight.inc();
  }

  decrementInFlight(): void {
    this.httpRequestsInFlight.dec();
  }

  recordHttpRequest(
    labels: HttpRequestMetricLabels,
    durationSeconds: number,
  ): void {
    this.httpRequests.inc(labels);
    this.httpRequestDuration.observe(labels, durationSeconds);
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
