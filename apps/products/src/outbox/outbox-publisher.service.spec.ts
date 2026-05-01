import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { mockClient } from 'aws-sdk-client-mock';
import { PinoLogger } from 'nestjs-pino';
import { DRIZZLE } from '../db/database.module';
import { MetricsService } from '../metrics/metrics.service';
import { SQS_CLIENT } from '../sqs/sqs.module';
import { OutboxPublisherService } from './outbox-publisher.service';
import { OutboxRepository } from './outbox.repository';

describe('OutboxPublisherService', () => {
  const sqsMock = mockClient(SQSClient);
  const QUEUE = 'http://localhost:4566/000000000000/products-events';

  const row = {
    id: 1,
    eventId: 'evt-123',
    eventType: 'product.created',
    payload: { type: 'product.created', productId: 1 } as unknown,
    createdAt: new Date(),
    publishedAt: null,
    attempts: 0,
    lastError: null,
  };

  let service: OutboxPublisherService;
  let outboxRepo: jest.Mocked<OutboxRepository>;
  let metrics: jest.Mocked<MetricsService>;
  let mockTx: object;

  beforeEach(async () => {
    sqsMock.reset();
    mockTx = { __mock: 'tx' };
    const mockDb = { transaction: jest.fn((cb) => cb(mockTx)) };

    const module = await Test.createTestingModule({
      providers: [
        OutboxPublisherService,
        { provide: DRIZZLE, useValue: mockDb },
        { provide: SQS_CLIENT, useValue: new SQSClient({}) },
        {
          provide: ConfigService,
          useValue: { get: () => QUEUE },
        },
        {
          provide: OutboxRepository,
          useValue: {
            findPending: jest.fn(),
            markPublished: jest.fn(),
            markFailed: jest.fn(),
            countPending: jest.fn(),
          },
        },
        {
          provide: MetricsService,
          useValue: {
            outboxPublished: jest.fn(),
            outboxPublishErrors: jest.fn(),
            setOutboxPending: jest.fn(),
          },
        },
        { provide: PinoLogger, useValue: { setContext: jest.fn(), info: jest.fn(), error: jest.fn() } },
      ],
    }).compile();

    service = module.get(OutboxPublisherService);
    outboxRepo = module.get(OutboxRepository);
    metrics = module.get(MetricsService);
  });

  it('publishes pending row to SQS and marks published', async () => {
    outboxRepo.findPending.mockResolvedValue([row]);
    sqsMock.on(SendMessageCommand).resolves({ MessageId: 'msg-1' });

    await service.publishPending();

    const calls = sqsMock.commandCalls(SendMessageCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.QueueUrl).toBe(QUEUE);
    expect(calls[0].args[0].input.MessageAttributes?.eventId.StringValue).toBe('evt-123');
    expect(outboxRepo.markPublished).toHaveBeenCalledWith(1, mockTx);
    expect(metrics.outboxPublished).toHaveBeenCalledTimes(1);
  });

  it('marks row as failed and increments error counter when SQS rejects', async () => {
    outboxRepo.findPending.mockResolvedValue([row]);
    sqsMock.on(SendMessageCommand).rejects(new Error('network down'));

    await service.publishPending();

    expect(outboxRepo.markPublished).not.toHaveBeenCalled();
    expect(outboxRepo.markFailed).toHaveBeenCalledWith(1, 1, expect.any(Error), mockTx);
    expect(metrics.outboxPublishErrors).toHaveBeenCalledTimes(1);
  });

  it('updatePendingGauge sets gauge from countPending', async () => {
    outboxRepo.countPending.mockResolvedValue(7);
    await service.updatePendingGauge();
    expect(metrics.setOutboxPending).toHaveBeenCalledWith(7);
  });
});
