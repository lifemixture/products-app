import { Injectable } from '@nestjs/common';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Counter } from 'prom-client';

@Injectable()
export class MetricsService {
  constructor(
    @InjectMetric('notifications_processed_total')
    private readonly processed: Counter<string>,
    @InjectMetric('notifications_dedup_total')
    private readonly dedup: Counter<string>,
    @InjectMetric('notifications_invalid_payload_total')
    private readonly invalidPayload: Counter<string>,
  ) {}

  notificationProcessed(eventType: string) {
    this.processed.inc({ type: eventType });
  }

  notificationDeduplicated() {
    this.dedup.inc();
  }

  notificationInvalidPayload() {
    this.invalidPayload.inc();
  }
}
