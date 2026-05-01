import { Inject, Injectable } from '@nestjs/common';
import { DRIZZLE, type Database } from '../db/database.module';
import { notificationLog } from '../db/schema';

interface AddInput {
  messageId: string;
  eventType: string;
  payload: unknown;
}

@Injectable()
export class NotificationLogRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async add(input: AddInput): Promise<boolean> {
    const result = await this.db
      .insert(notificationLog)
      .values({
        messageId: input.messageId,
        eventType: input.eventType,
        payload: input.payload as object,
      })
      .onConflictDoNothing({ target: notificationLog.messageId })
      .returning({ id: notificationLog.id });
    return result.length > 0;
  }
}
