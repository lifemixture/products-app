import { Global, Module } from '@nestjs/common';
import {
  PrometheusModule,
  makeCounterProvider,
  makeGaugeProvider,
} from '@willsoto/nestjs-prometheus';
import { MetricsService } from './metrics.service';

@Global()
@Module({
  imports: [
    PrometheusModule.register({
      defaultMetrics: { enabled: true },
      defaultLabels: { app: 'products' },
    }),
  ],
  providers: [
    makeCounterProvider({ name: 'products_created_total', help: 'Products created' }),
    makeCounterProvider({ name: 'products_deleted_total', help: 'Products soft-deleted' }),
    makeGaugeProvider({ name: 'outbox_pending_total', help: 'Outbox events pending publish' }),
    makeCounterProvider({
      name: 'outbox_published_total',
      help: 'Outbox events successfully published to SQS',
    }),
    makeCounterProvider({
      name: 'outbox_publish_errors_total',
      help: 'Outbox publish failures',
    }),
    MetricsService,
  ],
  exports: [MetricsService],
})
export class MetricsModule {}
