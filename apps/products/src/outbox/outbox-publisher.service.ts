import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { DRIZZLE, type Database } from '../db/database.module';
import { MetricsService } from '../metrics/metrics.service';
import { SQS_CLIENT } from '../sqs/sqs.module';
import { OutboxRepository } from './outbox.repository';

const BATCH_SIZE = 50;

@Injectable()
export class OutboxPublisherService {
  private isRunning = false;
  private readonly queueUrl: string;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(SQS_CLIENT) private readonly sqs: SQSClient,
    private readonly config: ConfigService<Env, true>,
    private readonly outboxRepo: OutboxRepository,
    private readonly metrics: MetricsService,
    private readonly logger: PinoLogger,
  ) {
    this.queueUrl = config.get('SQS_PRODUCTS_EVENTS_URL', { infer: true });
    this.logger.setContext(OutboxPublisherService.name);
  }

  @Interval(1000)
  async publishPending(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      await this.db.transaction(async (tx) => {
        const rows = await this.outboxRepo.findPending(tx, BATCH_SIZE);
        for (const row of rows) {
          try {
            await this.sqs.send(
              new SendMessageCommand({
                QueueUrl: this.queueUrl,
                MessageBody: JSON.stringify(row.payload),
                MessageAttributes: {
                  eventId: { StringValue: row.eventId, DataType: 'String' },
                },
              }),
            );
            await this.outboxRepo.markPublished(row.id, tx);
            this.metrics.outboxPublished();
          } catch (err) {
            this.logger.error(
              { err, eventId: row.eventId, attempts: row.attempts + 1 },
              'Outbox publish failed',
            );
            await this.outboxRepo.markFailed(row.id, row.attempts + 1, err, tx);
            this.metrics.outboxPublishErrors();
          }
        }
      });
    } catch (err) {
      this.logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Outbox publisher batch failed',
      );
    } finally {
      this.isRunning = false;
    }
  }

  @Interval(5000)
  async updatePendingGauge(): Promise<void> {
    try {
      const count = await this.outboxRepo.countPending();
      this.metrics.setOutboxPending(count);
    } catch (err) {
      this.logger.error({ err }, 'Failed to update outbox pending gauge');
    }
  }
}
