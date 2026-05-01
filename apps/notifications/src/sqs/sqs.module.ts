import { Global, Module, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SQSClient } from '@aws-sdk/client-sqs';
import type { Env } from '../config/env';

export const SQS_CLIENT = Symbol('SQS_CLIENT');

const sqsProvider: Provider = {
  provide: SQS_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>): SQSClient =>
    new SQSClient({
      region: config.get('AWS_REGION', { infer: true }),
      endpoint: config.get('AWS_ENDPOINT', { infer: true }),
      credentials: {
        accessKeyId: config.get('AWS_ACCESS_KEY_ID', { infer: true }),
        secretAccessKey: config.get('AWS_SECRET_ACCESS_KEY', { infer: true }),
      },
    }),
};

@Global()
@Module({
  providers: [sqsProvider],
  exports: [SQS_CLIENT],
})
export class SqsModule {}
