import { Injectable } from '@nestjs/common';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Counter, Gauge } from 'prom-client';

@Injectable()
export class MetricsService {
  constructor(
    @InjectMetric('products_created_total') private readonly created: Counter<string>,
    @InjectMetric('products_deleted_total') private readonly deleted: Counter<string>,
    @InjectMetric('outbox_pending_total') private readonly outboxPending: Gauge<string>,
    @InjectMetric('outbox_published_total') private readonly outboxPublishedC: Counter<string>,
    @InjectMetric('outbox_publish_errors_total')
    private readonly outboxPublishErrorsC: Counter<string>,
  ) {}

  productCreated() {
    this.created.inc();
  }

  productDeleted() {
    this.deleted.inc();
  }

  setOutboxPending(count: number) {
    this.outboxPending.set(count);
  }

  outboxPublished() {
    this.outboxPublishedC.inc();
  }

  outboxPublishErrors() {
    this.outboxPublishErrorsC.inc();
  }
}
