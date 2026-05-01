import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { ConsumerModule } from './consumer/consumer.module';
import { DatabaseModule } from './db/database.module';
import { HealthModule } from './health/health.module';
import { AppLoggerModule } from './logger/logger.module';
import { MetricsModule } from './metrics/metrics.module';
import { SqsModule } from './sqs/sqs.module';

@Module({
  imports: [
    AppConfigModule,
    AppLoggerModule,
    DatabaseModule,
    SqsModule,
    MetricsModule,
    HealthModule,
    ConsumerModule,
  ],
})
export class AppModule {}
