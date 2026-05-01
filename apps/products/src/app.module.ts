import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './db/database.module';
import { HealthModule } from './health/health.module';
import { AppLoggerModule } from './logger/logger.module';
import { MetricsModule } from './metrics/metrics.module';
import { OutboxModule } from './outbox/outbox.module';
import { ProductsModule } from './products/products.module';
import { SqsModule } from './sqs/sqs.module';

@Module({
  imports: [
    AppConfigModule,
    AppLoggerModule,
    ScheduleModule.forRoot(),
    DatabaseModule,
    SqsModule,
    MetricsModule,
    HealthModule,
    OutboxModule,
    ProductsModule,
  ],
})
export class AppModule {}
