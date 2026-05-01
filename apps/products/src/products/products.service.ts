import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  Product,
  ProductCreate,
  ProductListResponse,
} from '@app/contracts/products';
import type { ProductCreatedEvent, ProductDeletedEvent } from '@app/contracts/events';
import { DRIZZLE, type Database } from '../db/database.module';
import type { ProductRow } from '../db/schema';
import { MetricsService } from '../metrics/metrics.service';
import { OutboxRepository } from '../outbox/outbox.repository';
import { ProductsRepository } from './products.repository';

@Injectable()
export class ProductsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly repository: ProductsRepository,
    private readonly outbox: OutboxRepository,
    private readonly metrics: MetricsService,
  ) {}

  async create(input: ProductCreate, correlationId: string): Promise<Product> {
    const product = await this.db.transaction(async (tx) => {
      const row = await this.repository.create(input, tx);
      const created = mapToProduct(row);
      const event: ProductCreatedEvent = {
        type: 'product.created',
        productId: created.id,
        occurredAt: new Date().toISOString(),
        correlationId,
        data: created,
      };
      await this.outbox.add(event, tx);
      return created;
    });
    this.metrics.productCreated();
    return product;
  }

  async list(page: number, limit: number): Promise<ProductListResponse> {
    const { items, total } = await this.repository.list(page, limit);
    return {
      items: items.map(mapToProduct),
      total,
      page,
      limit,
    };
  }

  async delete(id: number, correlationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const deleted = await this.repository.softDelete(id, tx);
      if (!deleted) {
        throw new NotFoundException(`Product ${id} not found`);
      }
      const event: ProductDeletedEvent = {
        type: 'product.deleted',
        productId: id,
        occurredAt: new Date().toISOString(),
        correlationId,
      };
      await this.outbox.add(event, tx);
    });
    this.metrics.productDeleted();
  }
}

function mapToProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    priceCents: row.priceCents,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
