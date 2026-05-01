import { Global, Module } from '@nestjs/common';
import { PrometheusModule, makeCounterProvider } from '@willsoto/nestjs-prometheus';
import { MetricsService } from './metrics.service';

@Global()
@Module({
  imports: [
    PrometheusModule.register({
      defaultMetrics: { enabled: true },
      defaultLabels: { app: 'notifications' },
    }),
  ],
  providers: [
    makeCounterProvider({
      name: 'notifications_processed_total',
      help: 'Notifications successfully processed',
      labelNames: ['type'],
    }),
    makeCounterProvider({
      name: 'notifications_dedup_total',
      help: 'Duplicate messages skipped via ON CONFLICT',
    }),
    makeCounterProvider({
      name: 'notifications_invalid_payload_total',
      help: 'Messages that failed schema validation',
    }),
    MetricsService,
  ],
  exports: [MetricsService],
})
export class MetricsModule {}
