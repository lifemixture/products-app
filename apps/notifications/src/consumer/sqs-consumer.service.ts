import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteMessageCommand,
  Message,
  ReceiveMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { PinoLogger } from 'nestjs-pino';
import { ProductEventSchema } from '@app/contracts/events';
import type { Env } from '../config/env';
import { MetricsService } from '../metrics/metrics.service';
import { SQS_CLIENT } from '../sqs/sqs.module';
import { NotificationLogRepository } from './notification-log.repository';

@Injectable()
export class SqsConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly queueUrl: string;
  private isShuttingDown = false;

  constructor(
    @Inject(SQS_CLIENT) private readonly sqs: SQSClient,
    private readonly config: ConfigService<Env, true>,
    private readonly repo: NotificationLogRepository,
    private readonly metrics: MetricsService,
    private readonly logger: PinoLogger,
  ) {
    this.queueUrl = config.get('SQS_PRODUCTS_EVENTS_URL', { infer: true });
    this.logger.setContext(SqsConsumerService.name);
  }

  onModuleInit() {
    void this.consumeLoop();
  }

  onModuleDestroy() {
    this.isShuttingDown = true;
  }

  private async consumeLoop(): Promise<void> {
    this.logger.info({ queueUrl: this.queueUrl }, 'Consumer loop started');
    while (!this.isShuttingDown) {
      try {
        const { Messages = [] } = await this.sqs.send(
          new ReceiveMessageCommand({
            QueueUrl: this.queueUrl,
            MaxNumberOfMessages: 10,
            WaitTimeSeconds: 20,
            MessageAttributeNames: ['All'],
          }),
        );
        for (const msg of Messages) {
          await this.handleMessage(msg);
        }
      } catch (err) {
        if (this.isShuttingDown) break;
        this.logger.error(
          { err: err instanceof Error ? err.message : String(err) },
          'Consumer poll failed',
        );
        await sleep(1000);
      }
    }
    this.logger.info('Consumer loop stopped');
  }

  private async handleMessage(msg: Message): Promise<void> {
    const messageId = msg.MessageAttributes?.eventId?.StringValue ?? msg.MessageId;
    if (!messageId || !msg.Body || !msg.ReceiptHandle) {
      this.logger.warn({ msg }, 'Message missing id, body or receiptHandle');
      return;
    }

    const parseResult = parseEvent(msg.Body);
    if (!parseResult.ok) {
      this.logger.warn(
        { messageId, error: parseResult.error, body: msg.Body },
        'Invalid payload — dropping message',
      );
      this.metrics.notificationInvalidPayload();
      await this.deleteMessage(msg.ReceiptHandle);
      return;
    }

    const event = parseResult.event;

    try {
      const inserted = await this.repo.add({
        messageId,
        eventType: event.type,
        payload: event,
      });

      if (inserted) {
        this.metrics.notificationProcessed(event.type);
        this.logger.info(
          {
            eventType: event.type,
            messageId,
            correlationId: event.correlationId,
            productId: event.productId,
          },
          'Notification processed',
        );
      } else {
        this.metrics.notificationDeduplicated();
        this.logger.debug({ messageId }, 'Duplicate — skipped');
      }

      await this.deleteMessage(msg.ReceiptHandle);
    } catch (err) {
      // Do NOT delete — SQS will redeliver after visibility timeout, eventually DLQ.
      this.logger.error(
        {
          err: err instanceof Error ? err.message : String(err),
          messageId,
        },
        'Processing failed — message will be retried by SQS',
      );
    }
  }

  private async deleteMessage(receiptHandle: string): Promise<void> {
    await this.sqs.send(
      new DeleteMessageCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: receiptHandle,
      }),
    );
  }
}

type ParseResult =
  | { ok: true; event: ReturnType<typeof ProductEventSchema.parse> }
  | { ok: false; error: string };

function parseEvent(body: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
  const result = ProductEventSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: result.error.issues.map((i) => i.message).join('; ') };
  }
  return { ok: true, event: result.data };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
