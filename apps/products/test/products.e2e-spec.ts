import { INestApplication } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SQSClient } from '@aws-sdk/client-sqs';
import { mockClient } from 'aws-sdk-client-mock';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { ZodValidationPipe } from 'nestjs-zod';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import request from 'supertest';

jest.setTimeout(60000);

describe('Products (e2e)', () => {
  let container: StartedPostgreSqlContainer;
  let app: INestApplication;
  let pool: Pool;
  let db: NodePgDatabase<typeof import('../src/db/schema')>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16').start();

    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'error';
    process.env.DB_HOST = container.getHost();
    process.env.DB_PORT = String(container.getPort());
    process.env.DB_USER = container.getUsername();
    process.env.DB_PASSWORD = container.getPassword();
    process.env.DB_NAME = container.getDatabase();
    process.env.AWS_ENDPOINT = 'http://localhost:4566';
    process.env.AWS_ACCESS_KEY_ID = 'test';
    process.env.AWS_SECRET_ACCESS_KEY = 'test';
    process.env.SQS_PRODUCTS_EVENTS_URL =
      'http://localhost:4566/000000000000/products-events';

    // Import after env is set: ConfigModule.forRoot validates env at module-decoration time.
    const [
      { AppModule },
      { PgExceptionFilter },
      { OutboxPublisherService },
      { SQS_CLIENT },
      schema,
    ] = await Promise.all([
      import('../src/app.module.js'),
      import('../src/common/filters/pg-exception.filter.js'),
      import('../src/outbox/outbox-publisher.service.js'),
      import('../src/sqs/sqs.module.js'),
      import('../src/db/schema.js'),
    ]);

    pool = new Pool({ connectionString: container.getConnectionUri() });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(__dirname, '../drizzle') });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OutboxPublisherService)
      .useValue({ publishPending: jest.fn(), updatePendingGauge: jest.fn() })
      .overrideProvider(SQS_CLIENT)
      .useValue(new SQSClient({}))
      .compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useGlobalPipes(new ZodValidationPipe());
    const { httpAdapter } = app.get(HttpAdapterHost);
    app.useGlobalFilters(new PgExceptionFilter(httpAdapter));
    app.enableShutdownHooks();
    await app.init();

    mockClient(SQSClient).onAnyCommand().resolves({});
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await container?.stop();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE TABLE products RESTART IDENTITY CASCADE`);
    await db.execute(sql`TRUNCATE TABLE outbox_events RESTART IDENTITY CASCADE`);
  });

  it('POST /products creates a product (201) + writes outbox row in same tx', async () => {
    const res = await request(app.getHttpServer())
      .post('/products')
      .send({ name: 'Laptop', description: '<p>Cool</p>', priceCents: 99900 })
      .expect(201);

    expect(res.body).toMatchObject({
      id: expect.any(Number),
      name: 'Laptop',
      priceCents: 99900,
    });

    const outboxRows = await db.execute(sql`SELECT * FROM outbox_events`);
    expect(outboxRows.rows).toHaveLength(1);
    expect((outboxRows.rows[0] as { event_type: string }).event_type).toBe('product.created');
  });

  it('POST /products with invalid body returns 400 with zod errors', async () => {
    const res = await request(app.getHttpServer())
      .post('/products')
      .send({ name: 'ab', description: '', priceCents: -1 })
      .expect(400);

    expect(res.body.message).toBe('Validation failed');
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ['name'] }),
        expect.objectContaining({ path: ['priceCents'] }),
      ]),
    );
  });

  it('POST /products with duplicate name returns 409', async () => {
    const body = { name: 'Mouse', description: '<p>x</p>', priceCents: 4500 };
    await request(app.getHttpServer()).post('/products').send(body).expect(201);
    const res = await request(app.getHttpServer()).post('/products').send(body).expect(409);

    expect(res.body.message).toMatch(/already exists/i);
  });

  it('GET /products returns paginated list', async () => {
    for (let i = 1; i <= 3; i++) {
      await request(app.getHttpServer())
        .post('/products')
        .send({ name: `Product ${i}`, description: '<p>x</p>', priceCents: i * 100 })
        .expect(201);
    }

    const res = await request(app.getHttpServer()).get('/products?page=1&limit=2').expect(200);
    expect(res.body.total).toBe(3);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(2);
  });

  it('DELETE /products/:id soft-deletes; subsequent GET excludes it', async () => {
    const create = await request(app.getHttpServer())
      .post('/products')
      .send({ name: 'Gone', description: '<p>x</p>', priceCents: 100 })
      .expect(201);

    await request(app.getHttpServer()).delete(`/products/${create.body.id}`).expect(204);

    const list = await request(app.getHttpServer()).get('/products').expect(200);
    expect(list.body.items).toHaveLength(0);
  });

  it('DELETE /products/:id returns 404 for non-existent', async () => {
    await request(app.getHttpServer()).delete('/products/9999').expect(404);
  });
});
