import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { ProductEvent } from '@app/contracts/events';
import { DRIZZLE, type Database, type DbHandle } from '../db/database.module';
import { outboxEvents, type OutboxEventRow } from '../db/schema';

const MAX_ATTEMPTS = 5;

@Injectable()
export class OutboxRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async add(event: ProductEvent, db: DbHandle = this.db): Promise<void> {
    await db.insert(outboxEvents).values({
      eventId: randomUUID(),
      eventType: event.type,
      payload: event,
    });
  }

  findPending(tx: DbHandle, limit: number): Promise<OutboxEventRow[]> {
    return tx
      .select()
      .from(outboxEvents)
      .where(and(isNull(outboxEvents.publishedAt), lt(outboxEvents.attempts, MAX_ATTEMPTS)))
      .orderBy(outboxEvents.createdAt)
      .limit(limit)
      .for('update', { skipLocked: true });
  }

  async markPublished(id: number, tx: DbHandle): Promise<void> {
    await tx
      .update(outboxEvents)
      .set({ publishedAt: new Date() })
      .where(eq(outboxEvents.id, id));
  }

  async markFailed(id: number, attempts: number, error: unknown, tx: DbHandle): Promise<void> {
    await tx
      .update(outboxEvents)
      .set({
        attempts,
        lastError: error instanceof Error ? error.message : String(error),
      })
      .where(eq(outboxEvents.id, id));
  }

  async countPending(): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(outboxEvents)
      .where(isNull(outboxEvents.publishedAt));
    return row.count;
  }
}
