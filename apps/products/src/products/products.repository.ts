import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { DRIZZLE, type Database, type DbHandle } from '../db/database.module';
import { products, type ProductInsert, type ProductRow } from '../db/schema';

type CreateInput = Pick<ProductInsert, 'name' | 'description' | 'priceCents'>;

@Injectable()
export class ProductsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async create(input: CreateInput, db: DbHandle = this.db): Promise<ProductRow> {
    const [row] = await db.insert(products).values(input).returning();
    return row;
  }

  // Note: count(*) can become a hotspot on large tables (Postgres MVCC has no O(1) count).
  // Acceptable for MVP — small dataset, page-numbers UI requires total.
  // Production path: cursor-based pagination + approximate count via pg_class.reltuples.
  async list(page: number, limit: number): Promise<{ items: ProductRow[]; total: number }> {
    const offset = (page - 1) * limit;
    const [items, totalRows] = await Promise.all([
      this.db
        .select()
        .from(products)
        .where(isNull(products.deletedAt))
        .orderBy(desc(products.createdAt))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(isNull(products.deletedAt)),
    ]);
    return { items, total: totalRows[0].count };
  }

  async softDelete(id: number, db: DbHandle = this.db): Promise<boolean> {
    const result = await db
      .update(products)
      .set({ deletedAt: new Date() })
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .returning({ id: products.id });
    return result.length > 0;
  }
}
