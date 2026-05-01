import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DRIZZLE } from '../db/database.module';
import { MetricsService } from '../metrics/metrics.service';
import { OutboxRepository } from '../outbox/outbox.repository';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  const dbRow = {
    id: 1,
    name: 'Laptop',
    description: '<p>nice</p>',
    priceCents: 99900,
    createdAt: new Date('2026-05-01T10:00:00Z'),
    updatedAt: new Date('2026-05-01T10:00:00Z'),
    deletedAt: null,
  };

  let service: ProductsService;
  let productsRepo: jest.Mocked<ProductsRepository>;
  let outboxRepo: jest.Mocked<OutboxRepository>;
  let metrics: jest.Mocked<MetricsService>;
  let mockTx: object;

  beforeEach(async () => {
    mockTx = { __mock: 'tx' };
    const mockDb = { transaction: jest.fn((cb) => cb(mockTx)) };

    const module = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: DRIZZLE, useValue: mockDb },
        {
          provide: ProductsRepository,
          useValue: { create: jest.fn(), softDelete: jest.fn(), list: jest.fn() },
        },
        { provide: OutboxRepository, useValue: { add: jest.fn() } },
        {
          provide: MetricsService,
          useValue: { productCreated: jest.fn(), productDeleted: jest.fn() },
        },
      ],
    }).compile();

    service = module.get(ProductsService);
    productsRepo = module.get(ProductsRepository);
    outboxRepo = module.get(OutboxRepository);
    metrics = module.get(MetricsService);
  });

  describe('create', () => {
    it('writes product and outbox event in same transaction', async () => {
      productsRepo.create.mockResolvedValue(dbRow);

      const result = await service.create(
        { name: 'Laptop', description: '<p>nice</p>', priceCents: 99900 },
        'corr-123',
      );

      expect(productsRepo.create).toHaveBeenCalledWith(
        { name: 'Laptop', description: '<p>nice</p>', priceCents: 99900 },
        mockTx,
      );
      expect(outboxRepo.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'product.created',
          productId: 1,
          correlationId: 'corr-123',
          data: expect.objectContaining({ id: 1, name: 'Laptop' }),
        }),
        mockTx,
      );
      expect(metrics.productCreated).toHaveBeenCalledTimes(1);
      expect(result.createdAt).toBe('2026-05-01T10:00:00.000Z');
    });

    it('does not increment counter if repository throws', async () => {
      productsRepo.create.mockRejectedValue(new Error('boom'));

      await expect(
        service.create({ name: 'X', description: 'x', priceCents: 1 }, 'corr'),
      ).rejects.toThrow('boom');
      expect(metrics.productCreated).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('marks deleted, writes outbox event, increments counter', async () => {
      productsRepo.softDelete.mockResolvedValue(true);

      await service.delete(42, 'corr-del');

      expect(productsRepo.softDelete).toHaveBeenCalledWith(42, mockTx);
      expect(outboxRepo.add).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'product.deleted', productId: 42, correlationId: 'corr-del' }),
        mockTx,
      );
      expect(metrics.productDeleted).toHaveBeenCalledTimes(1);
    });

    it('throws NotFoundException when nothing was deleted', async () => {
      productsRepo.softDelete.mockResolvedValue(false);

      await expect(service.delete(999, 'c')).rejects.toThrow(NotFoundException);
      expect(outboxRepo.add).not.toHaveBeenCalled();
      expect(metrics.productDeleted).not.toHaveBeenCalled();
    });
  });
});
