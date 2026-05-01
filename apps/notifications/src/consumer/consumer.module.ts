import { Module } from '@nestjs/common';
import { NotificationLogRepository } from './notification-log.repository';
import { SqsConsumerService } from './sqs-consumer.service';

@Module({
  providers: [SqsConsumerService, NotificationLogRepository],
})
export class ConsumerModule {}
