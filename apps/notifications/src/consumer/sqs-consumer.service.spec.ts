import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  DeleteMessageCommand,
  Message,
  ReceiveMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { mockClient } from 'aws-sdk-client-mock';
import { PinoLogger } from 'nestjs-pino';
import { MetricsService } from '../metrics/metrics.service';
import { SQS_CLIENT } from '../sqs/sqs.module';
import { NotificationLogRepository } from './notification-log.repository';
import { SqsConsumerService } from './sqs-consumer.service';

describe('SqsConsumerService', () => {
  const sqsMock = mockClient(SQSClient);
  const QUEUE = 'http://localhost:4566/000000000000/products-events';

  const validEvent = {
    type: 'product.created',
    productId: 7,
    occurredAt: '2026-05-01T10:00:00.000Z',
    correlationId: 'corr-1',
    data: {
      id: 7,
      name: 'Laptop',
      description: '<p>x</p>',
      priceCents: 100,
      createdAt: '2026-05-01T10:00:00.000Z',
      updatedAt: '2026-05-01T10:00:00.000Z',
    },
  };

  const buildMessage = (body: unknown, overrides?: Partial<Message>): Message => ({
    MessageId: 'sqs-msg-1',
    ReceiptHandle: 'rh-1',
    Body: typeof body === 'string' ? body : JSON.stringify(body),
    MessageAttributes: { eventId: { StringValue: 'evt-1', DataType: 'String' } },
    ...overrides,
  });

  let service: SqsConsumerService;
  let repo: jest.Mocked<NotificationLogRepository>;
  let metrics: jest.Mocked<MetricsService>;

  // Expose private handleMessage for direct testing — avoids running the long-poll loop.
  const handleMessage = (msg: Message) =>
    (service as unknown as { handleMessage: (m: Message) => Promise<void> }).handleMessage(msg);

  beforeEach(async () => {
    sqsMock.reset();

    const module = await Test.createTestingModule({
      providers: [
        SqsConsumerService,
        { provide: SQS_CLIENT, useValue: new SQSClient({}) },
        { provide: ConfigService, useValue: { get: () => QUEUE } },
        {
          provide: NotificationLogRepository,
          useValue: { add: jest.fn() },
        },
        {
          provide: MetricsService,
          useValue: {
            notificationProcessed: jest.fn(),
            notificationDeduplicated: jest.fn(),
            notificationInvalidPayload: jest.fn(),
          },
        },
        {
          provide: PinoLogger,
          useValue: { setContext: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
        },
      ],
    }).compile();

    service = module.get(SqsConsumerService);
    repo = module.get(NotificationLogRepository);
    metrics = module.get(MetricsService);
    sqsMock.on(DeleteMessageCommand).resolves({});
    sqsMock.on(ReceiveMessageCommand).resolves({ Messages: [] });
  });

  it('processes valid message: writes log + processed counter + delete from SQS', async () => {
    repo.add.mockResolvedValue(true);

    await handleMessage(buildMessage(validEvent));

    expect(repo.add).toHaveBeenCalledWith({
      messageId: 'evt-1',
      eventType: 'product.created',
      payload: validEvent,
    });
    expect(metrics.notificationProcessed).toHaveBeenCalledWith('product.created');
    expect(metrics.notificationDeduplicated).not.toHaveBeenCalled();
    expect(sqsMock.commandCalls(DeleteMessageCommand)).toHaveLength(1);
  });

  it('deduplicates already-seen message: dedup counter, no processed counter, still deletes', async () => {
    repo.add.mockResolvedValue(false);

    await handleMessage(buildMessage(validEvent));

    expect(metrics.notificationDeduplicated).toHaveBeenCalledTimes(1);
    expect(metrics.notificationProcessed).not.toHaveBeenCalled();
    expect(sqsMock.commandCalls(DeleteMessageCommand)).toHaveLength(1);
  });

  it('drops invalid payload: invalid_payload counter + delete, no repo.add', async () => {
    await handleMessage(buildMessage('not json'));

    expect(repo.add).not.toHaveBeenCalled();
    expect(metrics.notificationInvalidPayload).toHaveBeenCalledTimes(1);
    expect(sqsMock.commandCalls(DeleteMessageCommand)).toHaveLength(1);
  });

  it('does NOT delete when repo throws (SQS will retry)', async () => {
    repo.add.mockRejectedValue(new Error('DB down'));

    await handleMessage(buildMessage(validEvent));

    expect(sqsMock.commandCalls(DeleteMessageCommand)).toHaveLength(0);
  });

  it('falls back to SQS MessageId when eventId attribute missing', async () => {
    repo.add.mockResolvedValue(true);

    await handleMessage(buildMessage(validEvent, { MessageAttributes: undefined }));

    expect(repo.add).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: 'sqs-msg-1' }),
    );
  });
});
