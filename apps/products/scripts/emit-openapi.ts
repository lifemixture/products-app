// Set env placeholders before any imports — ConfigService validates at app create.
process.env.NODE_ENV ??= 'production';
process.env.PORT ??= '3001';
process.env.LOG_LEVEL ??= 'info';
process.env.DB_HOST ??= 'localhost';
process.env.DB_USER ??= 'placeholder';
process.env.DB_PASSWORD ??= 'placeholder';
process.env.DB_NAME ??= 'placeholder';
process.env.AWS_ENDPOINT ??= 'http://localhost:4566';
process.env.AWS_ACCESS_KEY_ID ??= 'placeholder';
process.env.AWS_SECRET_ACCESS_KEY ??= 'placeholder';
process.env.SQS_PRODUCTS_EVENTS_URL ??=
  'http://localhost:4566/000000000000/products-events';

import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { dump } from 'js-yaml';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppModule } from '../src/app.module';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });

  const doc = cleanupOpenApiDoc(
    SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Products API').setVersion('0.1.0').build(),
    ),
  );

  const outPath = resolve(__dirname, '../../../packages/contracts/openapi.yaml');
  writeFileSync(outPath, dump(doc));
  console.log(`Wrote ${outPath}`);

  await app.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
