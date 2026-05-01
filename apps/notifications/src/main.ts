import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import type { Env } from './config/env';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));

  const config = app.get(ConfigService<Env, true>);
  const logger = app.get(Logger);

  const port = config.get('PORT', { infer: true });
  await app.listen(port);
  logger.log(`Notifications service listening on http://localhost:${port}`);
}

void bootstrap();
