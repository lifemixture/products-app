# Products MVP — Implementation Plan

## Context

Implementation guide for the Products MVP described in `PRD.md`. Two NestJS services (`products`, `notifications`) plus a React SPA (`web`), all in a pnpm monorepo with shared zod contracts. Async communication via SQS with transactional outbox.

## Repository Layout

```
ai-products-app/
├── apps/
│   ├── products/          # NestJS — REST + outbox publisher
│   ├── notifications/     # NestJS — SQS consumer
│   └── web/               # Vite + React + MUI SPA
├── packages/
│   └── contracts/         # zod schemas, generated openapi.yaml, shared types
├── docker/
│   └── docker-compose.yml # postgres x2, localstack, prometheus (out of scope for now)
├── docs/
│   └── plans/products-mvp/
├── pnpm-workspace.yaml
├── package.json           # root scripts (dev:all, migrate:all, openapi:gen, ...)
├── tsconfig.base.json
├── .eslintrc.cjs
├── .prettierrc
└── README.md
```

---

## Phase 1: Foundation

### Affected services
Repository root, `packages/contracts`.

### Tasks

- Initialize pnpm workspace at root.
  - `pnpm-workspace.yaml` declaring `apps/*` and `packages/*`.
  - Root `package.json` with workspace scripts:
    - `dev:all` — runs all three apps in parallel.
    - `migrate:all` — runs Drizzle migrations for both services.
    - `openapi:gen` — emits OpenAPI YAML and runs orval.
    - `lint`, `format`, `typecheck` aggregated across workspaces.
- Set up `tsconfig.base.json` with strict settings, `paths` for `@app/contracts` workspace alias.
- Set up shared `.eslintrc.cjs` (typescript-eslint) + `.prettierrc`.
- Create `packages/contracts/` package:
  - `package.json` with name `@app/contracts`, exports map for `./products`, `./events`, `./openapi.yaml`.
  - Initial zod schemas in `src/products.ts` and `src/events.ts`.
  - Build via `tsc` to `dist/` so apps consume compiled output.
- `.env` example files for each service (committed as `.env.example`).
- Root `README.md` skeleton (filled in Phase 8).

### Key Details

`packages/contracts/src/products.ts`:

```ts
import { z } from 'zod';

export const ProductCreateSchema = z.object({
  name: z.string().min(3).max(200),
  description: z.string().min(1),
  priceCents: z.number().int().positive(),
});
export type ProductCreate = z.infer<typeof ProductCreateSchema>;

export const ProductSchema = ProductCreateSchema.extend({
  id: z.number().int().positive(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Product = z.infer<typeof ProductSchema>;

export const ProductListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const ProductListResponseSchema = z.object({
  items: z.array(ProductSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
});
```

`packages/contracts/src/events.ts`:

```ts
import { z } from 'zod';
import { ProductSchema } from './products';

const EventBase = z.object({
  occurredAt: z.string().datetime(),
  correlationId: z.string().uuid(),
});

export const ProductCreatedEventSchema = EventBase.extend({
  type: z.literal('product.created'),
  productId: z.number().int().positive(),
  data: ProductSchema,
});

export const ProductDeletedEventSchema = EventBase.extend({
  type: z.literal('product.deleted'),
  productId: z.number().int().positive(),
});

export const ProductEventSchema = z.discriminatedUnion('type', [
  ProductCreatedEventSchema,
  ProductDeletedEventSchema,
]);
export type ProductEvent = z.infer<typeof ProductEventSchema>;
```

`packages/contracts/src/sanitize.ts` — shared allow-list for HTML sanitization (used by both backend `sanitize-html` pipe and frontend DOMPurify config):

```ts
export const HTML_ALLOWED_TAGS = ['p', 'b', 'i', 'em', 'strong', 'u', 'a', 'ul', 'ol', 'li', 'br', 'h1', 'h2', 'h3'];
export const HTML_ALLOWED_ATTR = { a: ['href', 'rel', 'target'] };
```

### Verification

- `pnpm install` succeeds at root.
- `pnpm --filter @app/contracts build` produces `dist/` with `.d.ts` files.
- `pnpm typecheck` passes.

---

## Phase 2: Products Service

### Affected services
`apps/products`.

### Tasks

- `nest new` scaffold inside `apps/products` (or manual scaffold to control deps).
- Add Drizzle: `drizzle-orm`, `drizzle-kit`, `pg`, `postgres` (or `pg` driver).
- Set up Drizzle config (`drizzle.config.ts`) and migration folder (`drizzle/`).
- Schema: `src/db/schema.ts` with `products` table.
- Initial migration: create `products` table.
- Modules:
  - `ProductsModule` — controller, service, repository.
  - `DatabaseModule` — Drizzle client provider.
  - `ConfigModule` — env-schema validation via zod.
  - `HealthModule` — `@nestjs/terminus` with DB check.
  - `MetricsModule` — `@willsoto/nestjs-prometheus` with custom counters.
  - `LoggerModule` — `pino` via `nestjs-pino`, request ID middleware.
- Validation: `nestjs-zod` with `ProductCreateSchema` from `@app/contracts`.
- Endpoints:
  - `POST /products`
  - `GET /products?page=&limit=`
  - `DELETE /products/:id`
- Sanitize HTML on description in a Nest pipe before persistence using `sanitize-html` and shared allow-list from contracts.
- Soft delete: `deletedAt` column; repository methods filter `IS NULL` by default.
- Strict unique on name → 409 Conflict mapping (Drizzle/pg unique-violation error code → `ConflictException`).
- Swagger: `@nestjs/swagger` + `nestjs-zod` for schema export. `/api/docs` UI.

### Key Details

`apps/products/src/db/schema.ts`:

```ts
import { pgTable, bigserial, text, integer, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const products = pgTable('products', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  priceCents: integer('price_cents').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (t) => ({
  // strict unique on name including soft-deleted records
  nameUq: uniqueIndex('products_name_uq').on(t.name),
}));
```

Env schema (`apps/products/src/config/env.ts`):

```ts
import { z } from 'zod';
export const EnvSchema = z.object({
  PORT: z.coerce.number().int().default(3001),
  DATABASE_URL: z.string().url(),
  AWS_REGION: z.string().default('us-east-1'),
  AWS_ENDPOINT: z.string().url(), // localstack
  AWS_ACCESS_KEY_ID: z.string(),
  AWS_SECRET_ACCESS_KEY: z.string(),
  SQS_PRODUCTS_EVENTS_URL: z.string().url(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});
```

Custom Prometheus counters:
- `products_created_total`
- `products_deleted_total`
- `outbox_pending_total` (gauge, scraped periodically)
- `outbox_published_total`
- `outbox_publish_errors_total`

### Verification

- `pnpm --filter @app/products migrate:up` applies migration.
- `pnpm --filter @app/products dev` starts on `:3001`.
- `curl -X POST localhost:3001/products -d '{...}'` → 201.
- `curl localhost:3001/products?page=1&limit=10` → list.
- `curl -X DELETE localhost:3001/products/1` → 204.
- Swagger UI at `localhost:3001/api/docs`.
- `/health` returns 200, `/metrics` returns Prometheus text format.

---

## Phase 3: Outbox + SQS Publisher

### Affected services
`apps/products`.

### Tasks

- Migration: `outbox_events` table.
- ProductsService writes to `products` and `outbox_events` in the **same transaction** via Drizzle `db.transaction(...)`.
- `OutboxPublisherService`:
  - `@Cron` scheduled task (every 1s) or interval-based loop.
  - Selects up to N (e.g., 50) unpublished events ordered by `created_at`.
  - For each: send to SQS, on success update `published_at`; on failure increment `attempts`, store `last_error`.
  - Use `SELECT ... FOR UPDATE SKIP LOCKED` to make multi-instance safe (note: only one instance in MVP, but pattern is correct).
- AWS SDK v3 (`@aws-sdk/client-sqs`) configured for LocalStack via `endpoint` override.
- LocalStack init script (`docker/init-localstack.sh`) creates queue + DLQ + redrive policy. (Filled in when docker-compose phase happens — TBD.)
- DLQ wiring: SQS queue's `RedrivePolicy` set to `maxReceiveCount: 3` → DLQ.
- SQS message attributes: include `eventId` from outbox row as the dedup key.

### Key Details

`outbox_events` schema:

```ts
import { pgTable, bigserial, text, jsonb, timestamp, integer, uuid } from 'drizzle-orm/pg-core';

export const outboxEvents = pgTable('outbox_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  eventId: uuid('event_id').notNull().unique(),       // → SQS message attribute, used by consumer for dedup
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
});
```

ProductsService.create skeleton:

```ts
async create(input: ProductCreate): Promise<Product> {
  return this.db.transaction(async (tx) => {
    const [row] = await tx.insert(products).values({...}).returning();
    const product = mapRowToProduct(row);
    await tx.insert(outboxEvents).values({
      eventId: randomUUID(),
      eventType: 'product.created',
      payload: {
        type: 'product.created',
        productId: product.id,
        occurredAt: new Date().toISOString(),
        correlationId: this.als.getCorrelationId() ?? randomUUID(),
        data: product,
      } satisfies ProductCreatedEvent,
    });
    return product;
  });
}
```

Publisher poll (pseudocode):

```ts
@Interval(1000)
async publishPending() {
  await this.db.transaction(async (tx) => {
    const batch = await tx.execute(sql`
      SELECT * FROM outbox_events
      WHERE published_at IS NULL AND attempts < 5
      ORDER BY created_at
      LIMIT 50
      FOR UPDATE SKIP LOCKED
    `);
    for (const row of batch) {
      try {
        await this.sqs.send(new SendMessageCommand({
          QueueUrl: this.cfg.SQS_PRODUCTS_EVENTS_URL,
          MessageBody: JSON.stringify(row.payload),
          MessageAttributes: { eventId: { StringValue: row.eventId, DataType: 'String' } },
        }));
        await tx.update(outboxEvents).set({ publishedAt: new Date() }).where(eq(outboxEvents.id, row.id));
        this.metrics.publishedTotal.inc();
      } catch (err) {
        await tx.update(outboxEvents).set({ attempts: row.attempts + 1, lastError: String(err) }).where(eq(outboxEvents.id, row.id));
        this.metrics.publishErrorsTotal.inc();
      }
    }
  });
}
```

### Verification

- Create a product → row appears in `outbox_events` with `published_at IS NULL`.
- Within ~1s, publisher sends to SQS → `published_at` set.
- Inspect LocalStack SQS via `aws --endpoint-url=http://localhost:4566 sqs receive-message`.
- Force a failure (stop LocalStack) → `attempts` increments, no data loss.

---

## Phase 4: Notifications Service

### Affected services
`apps/notifications`.

### Tasks

- `nest new` scaffold.
- Drizzle setup (separate `DATABASE_URL` env, separate Postgres instance).
- Migration: `notification_log` table with `message_id` unique constraint.
- `SqsConsumerService`:
  - Long-poll the queue (`WaitTimeSeconds: 20`).
  - Parse body, validate against `ProductEventSchema` from contracts (drop on parse failure with logged warning).
  - Insert into `notification_log` with `ON CONFLICT (message_id) DO NOTHING` for idempotent dedup.
  - Log structured event with pino (`evt`, `productId`, `correlationId`).
  - Delete message from queue on success.
  - On exception: do NOT delete → SQS retry → eventually DLQ via `maxReceiveCount`.
- Health, Prometheus, pino as in Products.

### Key Details

`notification_log` schema:

```ts
import { pgTable, bigserial, text, jsonb, timestamp } from 'drizzle-orm/pg-core';

export const notificationLog = pgTable('notification_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  messageId: text('message_id').notNull().unique(),  // SQS MessageId or eventId attribute
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});
```

Dedup approach: use SQS `MessageId` as primary dedup key, but prefer the `eventId` MessageAttribute set by the publisher (survives requeues, traceable to outbox row).

Consumer custom metrics:
- `notifications_processed_total{type}`
- `notifications_dedup_total`
- `notifications_invalid_payload_total`

### Verification

- Start both services, create a product on Products → log line in Notifications within 1–2s.
- Replay the same SQS message manually → second attempt is deduped (no second log row), `notifications_dedup_total` increments.
- Send an invalid JSON message → message goes to DLQ after 3 attempts; consumer logs warning and continues.

---

## Phase 5: OpenAPI Pipeline

### Affected services
`apps/products`, `packages/contracts`, `apps/web` (consumer side).

### Tasks

- Build script `apps/products/scripts/emit-openapi.ts`:
  - Boots Nest application in standalone mode (no listen).
  - Reads Swagger document via `SwaggerModule.createDocument`.
  - Writes YAML to `packages/contracts/openapi.yaml`.
- Root script `pnpm openapi:gen`:
  1. Build `@app/contracts`.
  2. Run emit script for `apps/products`.
  3. Run `orval` in `apps/web` to regenerate client.
- `apps/web/orval.config.ts` configured with:
  - `input: '../../packages/contracts/openapi.yaml'`
  - `output.client: '@tanstack/react-query'`
  - `output.target: 'src/api/generated/'`
- `.gitignore` for the generated folder OR commit it (commit recommended for review visibility).

### Key Details

`apps/products/scripts/emit-openapi.ts`:

```ts
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { dump } from 'js-yaml';
import { writeFileSync } from 'node:fs';
import { AppModule } from '../src/app.module';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });
  const config = new DocumentBuilder().setTitle('Products API').setVersion('0.1.0').build();
  const doc = SwaggerModule.createDocument(app, config);
  writeFileSync('../../packages/contracts/openapi.yaml', dump(doc));
  await app.close();
}
main();
```

Orval generates hooks like `useGetProducts`, `useCreateProduct`, `useDeleteProduct` that wrap TanStack Query under the hood.

### Verification

- `pnpm openapi:gen` exits 0.
- `packages/contracts/openapi.yaml` reflects current endpoints.
- `apps/web/src/api/generated/` contains hooks and types.
- TypeScript compiles in `apps/web`.

---

## Phase 6: Frontend

### Affected services
`apps/web`.

### Tasks

- Vite + React + TypeScript scaffold.
- Install MUI (`@mui/material`, `@mui/x-data-grid`, `@emotion/react`, `@emotion/styled`).
- Install: `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers`, `zod`, `@app/contracts`, `@tiptap/react`, `@tiptap/starter-kit`, `dompurify`.
- App shell:
  - `App.tsx` with MUI ThemeProvider, QueryClientProvider, MUI Snackbar provider (or `notistack`).
  - Single page route for products list.
- `ProductsPage`:
  - MUI `<DataGrid />` with server-side pagination wired to `useGetProducts({ page, limit })`.
  - Columns: id, name, description (sanitized HTML preview), priceCents → formatted as currency, createdAt.
  - Toolbar with "Create Product" button.
  - Per-row delete button → opens confirmation dialog.
- `CreateProductDialog`:
  - `useForm({ resolver: zodResolver(ProductCreateSchema) })` — schema imported from `@app/contracts`.
  - Fields: name (TextField), description (TipTap editor wrapper), priceCents (TextField number; UI displays dollars, converts to cents on submit).
  - Submit: `useCreateProduct().mutate(...)` → on success, invalidate `['products']` query key, close dialog, success toast.
- `DeleteProductDialog`:
  - Simple MUI `<Dialog>` with confirm/cancel.
  - Confirm: `useDeleteProduct().mutate(id)` → invalidate list → toast.
- TipTap config: matching allow-list from `@app/contracts/sanitize` (StarterKit minus disallowed nodes).
- Render description with DOMPurify sanitization on output.

### Key Details

QueryClient setup (`src/main.tsx`):

```ts
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
    mutations: { retry: 0 },
  },
});
```

Form skeleton (`CreateProductDialog.tsx`):

```ts
const form = useForm<ProductCreate>({
  resolver: zodResolver(ProductCreateSchema),
  defaultValues: { name: '', description: '', priceCents: 0 },
});
const createMutation = useCreateProduct({
  mutation: {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      enqueueSnackbar('Product created', { variant: 'success' });
      onClose();
    },
    onError: (err) => enqueueSnackbar(err.message, { variant: 'error' }),
  },
});
```

DataGrid pagination integration:

```ts
const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 20 });
const { data, isLoading } = useGetProducts({
  page: paginationModel.page + 1, // DataGrid 0-based, API 1-based
  limit: paginationModel.pageSize,
});
```

### Verification

- `pnpm --filter @app/web dev` boots Vite on `:5173`.
- Create flow works end-to-end: dialog → POST → list refetches → toast.
- Delete flow with confirmation works.
- Pagination changes trigger new query.
- Validation errors from zod surface inline in form (e.g., "name must be at least 3 chars").

---

## Phase 7: Tests

### Affected services
All three apps.

### Tasks

#### Backend unit (Jest, NestJS default)

- `apps/products`:
  - `ProductsService.spec.ts` — mock Drizzle, assert outbox row written in same tx.
  - `OutboxPublisherService.spec.ts` — mock SQSClient, assert retry/error path.
- `apps/notifications`:
  - `SqsConsumerService.spec.ts` — assert dedup behavior, invalid payload skip, unhandled error → no delete.

#### Backend Nest e2e (supertest)

- `apps/products/test/products.e2e-spec.ts`:
  - Spin up Nest app with a test DB (separate `DATABASE_URL` env in `.env.test`).
  - Run migrations against test DB.
  - Test cases:
    - `POST /products` valid → 201 + body matches `ProductSchema`.
    - `POST /products` invalid (missing fields, name < 3) → 400 with zod error format.
    - `POST /products` duplicate name → 409.
    - `GET /products` returns paginated list, respects `limit`.
    - `DELETE /products/:id` → 204; subsequent `GET` does not include it.
    - After create/delete, `outbox_events` has the corresponding row.
- `apps/notifications/test/consumer.e2e-spec.ts`:
  - Mock `SQSClient` to feed messages directly into the consumer.
  - Assert insert into `notification_log`.
  - Assert dedup on duplicate `message_id`.

#### Frontend unit (Vitest + RTL)

- `apps/web/src/components/CreateProductDialog.test.tsx`:
  - Renders fields.
  - Validation errors show on empty submit.
  - Submit calls mutation with correct payload.
- `apps/web/src/pages/ProductsPage.test.tsx`:
  - Renders list rows from mocked query data.
  - Pagination control changes query params.

### Key Details

Test DB strategy: separate Postgres database (`products_test`, `notifications_test`) per service, created by a setup script. Migrations run before suite. Truncate tables between tests.

Mocking SQS: use `aws-sdk-client-mock` for SQS in tests rather than hitting LocalStack.

### Verification

- `pnpm test` runs all suites green.
- Coverage report exists (Jest default).

---

## Phase 8: README and Dev Scripts

### Affected services
Repository root.

### Tasks

- Top-level `package.json` scripts:
  - `dev:all` — `pnpm -r --parallel dev`.
  - `build:all` — `pnpm -r build`.
  - `migrate:all` — runs migrations for both services sequentially.
  - `openapi:gen` — emits YAML and runs orval.
  - `lint`, `format`, `typecheck`, `test`.
- `README.md` sections:
  - **Overview** — what this repo is, link to PRD.
  - **Architecture** — ASCII diagram of services + flows + ports.
  - **Prerequisites** — Node 20+, pnpm 9+, Docker.
  - **Setup** — `pnpm install`, `docker-compose up -d`, `pnpm migrate:all`, `pnpm dev:all`.
  - **Endpoints** — Products: `:3001`, Swagger at `:3001/api/docs`; Notifications: `:3002`; Web: `:5173`; Prometheus: `:9090`; LocalStack: `:4566`.
  - **Project structure** — tree.
  - **How events flow** — short narrative: create product → outbox row → publisher → SQS → notifications consumer → log + DB.
  - **Testing** — `pnpm test`.
  - **Troubleshooting** — common LocalStack issues, port conflicts.
- Confirm `.env.example` files in each app reference the right vars.

### Verification

- Fresh clone → follow README → app runs end-to-end.

---

## Implementation Order

The phases have these dependencies:

```
1 (Foundation)
  └─> 2 (Products service)
        └─> 3 (Outbox + SQS publisher)        ←── needs LocalStack from docker-compose
        └─> 5 (OpenAPI pipeline)
              └─> 6 (Frontend)
  └─> 4 (Notifications service)               ←── parallel with 3 once contracts are stable
                                                   needs LocalStack
7 (Tests)                                     ←── written incrementally alongside 2/3/4/6
8 (README)                                    ←── last
```

Critical path: 1 → 2 → 3 → 4 → 6.

> **Note:** Phases 3 and 4 require infrastructure (Postgres x2, LocalStack) which lives in `docker/docker-compose.yml`. Per current decision, the docker-compose work is deferred. Plan for now: scaffold these phases against assumed env vars, defer end-to-end verification until the docker-compose pass is done.

## Verification (cross-phase)

End-to-end smoke test once all phases land:

1. `docker-compose up -d` — Postgres x2, LocalStack, Prometheus.
2. `pnpm install && pnpm migrate:all`.
3. `pnpm openapi:gen`.
4. `pnpm dev:all`.
5. Open `http://localhost:5173` → click "Create Product" → fill form (incl. rich text in description) → submit.
6. Verify list refreshes with the new product.
7. Verify Notifications log shows `product.created` within 1–2 seconds.
8. Verify `notification_log` has matching row.
9. Delete the product from UI → verify `product.deleted` flow.
10. Visit `http://localhost:9090` → check `products_created_total`, `notifications_processed_total` increased.
11. Visit `http://localhost:3001/api/docs` → Swagger UI live.
12. `pnpm test` — all suites green.
