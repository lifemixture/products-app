# Products MVP — Implementation Plan

## Context

Implementation guide for the Products MVP described in `PRD.md`. Two NestJS services (`products`, `notifications`) plus a React SPA (`web`), all in a pnpm monorepo with shared zod contracts. Async communication via SQS with transactional outbox.

## Repository Layout

```
products-app/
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
- Set up `tsconfig.base.json` with strict settings (`module: NodeNext`, `moduleResolution: NodeNext`, `target: ES2022`).
- Set up shared **`eslint.config.mjs`** (flat config, ESLint 9) using `defineConfig` from `eslint/config` + `typescript-eslint` extends; legacy `.eslintrc.cjs` is deprecated. Add `.prettierrc.json`.
- Create `packages/contracts/` package:
  - `package.json` with name `@app/contracts`, granular `exports` map (`./products`, `./events`, `./sanitize`) — no root barrel.
  - Initial zod schemas in `src/products.ts`, `src/events.ts`, `src/sanitize.ts`.
  - **Dual-build via `tsup`** (CJS `.js` + ESM `.mjs` + `.d.ts` / `.d.mts`) so Nest (CJS) and Vite (ESM) both consume via standard `exports` map without alias hacks.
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

- Manual NestJS 11 scaffold inside `apps/products` (consistent monorepo control vs `nest new` which creates a separate root).
- Add Drizzle: `drizzle-orm`, `drizzle-kit`, `pg`, `@types/pg`.
- Set up Drizzle config (`drizzle.config.ts` — uses discrete `host/port/user/password/database` fields, not connection string) and migration folder (`drizzle/`).
- Schema: `src/db/schema.ts` with `products` table.
- Initial migration: create `products` table.
- Modules (each `@Global()` where infra-shared):
  - `ProductsModule` — controller, service, repository.
  - `DatabaseModule` (`@Global`) — split into `PG_POOL` provider (Pool) + `DRIZZLE` provider (drizzle client). Implements `OnApplicationShutdown` to call `pool.end()` on app close — required for clean test shutdown and for graceful k8s termination.
  - `AppConfigModule` (`@Global`) — wraps `@nestjs/config` with zod-based `validate` callback (`fail-fast` at startup if any var missing or malformed).
  - `HealthModule` — `@nestjs/terminus` with custom `DatabaseHealthIndicator` (drizzle has no built-in indicator) using **new terminus v11 API** (`HealthIndicatorService.check(key).up()/.down()` instead of deprecated `HealthIndicator extends`); `/health/live` (no checks) and `/health/ready` (DB ping via `SELECT 1`).
  - `MetricsModule` (`@Global`) — `@willsoto/nestjs-prometheus` with `defaultMetrics: { enabled: true }` and `defaultLabels: { app: 'products' }`; thin `MetricsService` wrapping counters so `ProductsService` doesn't depend on `prom-client` directly.
  - `AppLoggerModule` — `pino` via `nestjs-pino`. **Minimal config**: `level` from env, `transport: pino-pretty` only in dev, custom `genReqId` reading/setting `X-Request-Id`, `autoLogging.ignore` for `/metrics` and `/health/*` to avoid log spam from Prometheus scrapes and k8s probes.
  - `SqsModule` (`@Global`) — `SQS_CLIENT` provider configured for LocalStack via `endpoint` override.
- Env split into discrete fields (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `AWS_*`, `SQS_*`) — explicit credential management is a clearer review signal than a single `DATABASE_URL`. `Pool` and `dbCredentials` accept both styles.
- Validation: `nestjs-zod` with `ProductCreateSchema` from `@app/contracts` — `createZodDto(schema)` returns a Nest DTO class; global `ZodValidationPipe` validates at every controller param with metatype that's a zod-DTO (`@Body`, `@Query`).
- Endpoints:
  - `POST /products`
  - `GET /products?page=&limit=` — uses `ListProductsQueryDto` (zod-DTO) so Swagger sees query params and orval generates `ProductsControllerListParams`.
  - `DELETE /products/:id`
- Sanitize HTML on description via Nest `SanitizeHtmlPipe` (param-level, runs after global ZodValidationPipe) using `sanitize-html` and shared allow-list from `@app/contracts/sanitize`.
- Soft delete: `deletedAt` column; repository methods filter `IS NULL` by default.
- Strict unique on name → 409 Conflict mapping handled by **global `PgExceptionFilter` extending `BaseExceptionFilter`** (cross-cutting; service stays pure). Filter unwraps `DrizzleQueryError.cause` to find the original pg error, maps **only `23505`** to `ConflictException` with a safe message keyed off `err.constraint` name (no `err.detail` leak — it contains raw column names and conflicting values). Other pg codes (`23502`/`23503`) intentionally fall through to default 500 — they signal application bugs (validation gaps, schema drift), not user-fixable errors.
- correlationId for events comes from `@Req() req: { id?: string }` → `req.id` (set by pino-http `genReqId`) with `randomUUID()` fallback. Schema uses `z.string().min(1)` (not `.uuid()`) so upstream gateway IDs in any format propagate.
- Swagger: `@nestjs/swagger` + `nestjs-zod` v5 — uses **`cleanupOpenApiDoc(doc)`** (the deprecated `patchNestjsSwagger()` no longer exists in v5). Live `/api/docs` UI.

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

- Migration: `outbox_events` table (with unique `event_id` UUID for consumer-side dedup).
- Repositories accept optional `db: DbHandle` (`Database | NodePgTransaction`) parameter so service can wrap calls in `this.db.transaction(async (tx) => { ... })` while reusing the same repo methods.
- ProductsService writes to `products` and `outbox_events` in the **same transaction** via `db.transaction(...)`. Metrics counters increment **after** commit, never inside the tx (rollback would leave wrong counts).
- `OutboxPublisherService`:
  - `@Interval(1000)` from `@nestjs/schedule` (registered via `ScheduleModule.forRoot()` in AppModule).
  - `isRunning` flag prevents overlapping invocations if a batch takes >1s.
  - Selects up to 50 unpublished events ordered by `created_at` using **drizzle's `.for('update', { skipLocked: true })`** — typed equivalent of `SELECT ... FOR UPDATE SKIP LOCKED` for multi-instance safety.
  - For each: send to SQS, on success update `published_at`; on failure increment `attempts`, store `last_error`.
  - Stops retrying after `attempts >= 5` (prevents infinite retries on poison payloads; reviewer should alert on `attempts >= 5` count > 0 in production).
  - Outer try/catch around the whole transaction so DB-down errors don't spam stack traces every second; logged once per tick.
  - Separate `@Interval(5000)` for `updatePendingGauge` to keep `outbox_pending_total` fresh without overloading the per-batch path.
- AWS SDK v3 (`@aws-sdk/client-sqs`) configured for LocalStack via `endpoint` override.
- LocalStack init script (`docker/init-localstack.sh`) creates DLQ first, fetches its ARN, then creates main queue with `RedrivePolicy → DLQ` and `maxReceiveCount: 3`.
- SQS message attributes: include `eventId` (UUID generated in `OutboxRepository.add`) as the dedup key. Consumer prefers this over SQS `MessageId` because it survives publisher re-runs (publisher could re-send the same outbox row if `UPDATE published_at` failed after `SQSClient.send` succeeded).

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

- Manual NestJS scaffold mirroring `apps/products` patterns (ConfigModule, AppLoggerModule, DatabaseModule, SqsModule, MetricsModule, HealthModule). Different `PORT=3002`, `DB_PORT=5433`, `DB_NAME=notifications` defaults.
- Drizzle setup with own Postgres instance — schema, migration, separate dist.
- Migration: `notification_log` table with `message_id` unique constraint.
- `SqsConsumerService` implements `OnModuleInit` (starts background `consumeLoop`) + `OnModuleDestroy` (sets `isShuttingDown = true`). The loop is fire-and-forget — Nest doesn't await it during init.
  - Long-poll the queue (`WaitTimeSeconds: 20`, `MaxNumberOfMessages: 10`).
  - Parse body, validate against `ProductEventSchema` from contracts. **Invalid payloads are deleted immediately** (don't let poison messages cycle until DLQ catches them — drop fast, log once, increment `notifications_invalid_payload_total`).
  - Insert into `notification_log` with `ON CONFLICT (message_id) DO NOTHING`. `RETURNING { id }` empty result → duplicate → increment `notifications_dedup_total`.
  - Log structured event with pino (`eventType`, `messageId`, `correlationId`, `productId`).
  - Delete message from queue on success.
  - On exception: do NOT delete → SQS retry → eventually DLQ via `maxReceiveCount`.
  - 1s backoff between failed receive polls (network hiccup recovery).
- Health, Prometheus, pino as in Products. Notifications-specific counters: `notifications_processed_total{type}`, `notifications_dedup_total`, `notifications_invalid_payload_total`.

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
  - Sets env placeholders **before importing `AppModule`** (ConfigModule's `validate` runs at module decoration time, not at `compile()`).
  - Boots Nest application via `NestFactory.create` (lifecycle hooks fire but app closes within ~1s, before `@Interval` timers actually tick).
  - Reads Swagger document via `SwaggerModule.createDocument`, then runs **`cleanupOpenApiDoc(doc)` from nestjs-zod v5** before serialising to YAML.
  - Writes YAML to `packages/contracts/openapi.yaml`.
- Root script `pnpm openapi:gen`:
  1. Build `@app/contracts` (tsup).
  2. Run emit script for `apps/products`.
  - Note: `orval` regen is run separately via `pnpm --filter @app/web openapi:generate` so the OpenAPI emit step doesn't depend on `apps/web` deps being installed.
- `apps/web/orval.config.ts` configured with:
  - `input: '../../packages/contracts/openapi.yaml'`
  - `output.client: 'react-query'`, `output.httpClient: 'axios'`, `output.mode: 'split'`
  - `output.override.mutator: { path: './src/api/axios-instance.ts', name: 'axiosInstance' }` — custom axios instance with `baseURL: '/api'` (works with Vite proxy in dev and reverse proxy in prod).
- Generated files committed to git (review visibility, CI freshness check via `git diff --exit-code`).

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

- Manual Vite + React 19 + TypeScript scaffold (consistent with backend manual scaffolds).
- Install MUI **v7** (`@mui/material@^7`, `@mui/x-data-grid@^7`, `@emotion/react`, `@emotion/styled`). MUI v9 has fresh type quirks (Stack `component` prop required, `inputProps` → `slotProps.htmlInput` rename) — v7 is stable and has wider doc/example coverage.
- Install: `@tanstack/react-query@^5`, `react-hook-form`, `@hookform/resolvers`, `zod`, `@app/contracts`, `@tiptap/react@^3`, `@tiptap/starter-kit@^3`, `dompurify@^3`, `notistack`, `axios`, `orval`.
- TS config: project references (`tsconfig.json` → `tsconfig.app.json` + `tsconfig.node.json`). App config overrides base to `module: ESNext, moduleResolution: Bundler` (Vite controls bundling, tsc only typechecks).
- Vite proxy `/api` → `http://localhost:3001` with rewrite (strips `/api`). **No CORS in backend** — same-origin in dev via proxy, same pattern in prod via reverse proxy.
- App shell:
  - `App.tsx` with MUI `ThemeProvider`, `CssBaseline`, `QueryClientProvider`, `notistack` `SnackbarProvider`.
  - Single page route for products list.
- `ProductsPage`:
  - MUI `<DataGrid />` with server-side pagination wired to `useProductsControllerList({ page, limit })` (orval names hooks `use<Controller><Method>` by default).
  - Columns: id, name, description (rendered via `SafeHtml` component → DOMPurify with allow-list from `@app/contracts/sanitize`), priceCents → formatted as currency, createdAt, actions (delete icon).
  - Toolbar with "Create Product" button.
  - Per-row delete button opens confirmation dialog.
- `CreateProductDialog`:
  - `useForm<ProductCreate>({ resolver: zodResolver(ProductCreateSchema), mode: 'onBlur' })` — schema imported from `@app/contracts/products`.
  - Fields: name (TextField), description (`RichTextEditor` wrapping TipTap), priceCents — UI shows dollars (`type="number" step="0.01"`), `onChange` converts to cents via `Math.round(value * 100)`.
  - TipTap `onUpdate`: `setValue('description', editor.isEmpty ? '' : editor.getHTML())` so empty `<p></p>` correctly fails `min(1)` validation.
  - Submit: `useProductsControllerCreate({ mutation: { onSuccess, onError } }).mutate({ data })` → on success, `invalidateQueries({ queryKey: getProductsControllerListQueryKey() })` from orval-generated key fn, close dialog, success toast. Pass `<Error>` as TError generic so `onError` gets typed err with `.message`.
- `DeleteProductDialog`:
  - Controlled by `pendingDelete: { id; name } | null` state in parent.
  - MUI `<Dialog>` with confirm/cancel, shows product name in body.
  - Confirm: `useProductsControllerDelete<Error>().mutate({ id })` → invalidate list → toast.
- `RichTextEditor` component: `useEditor({ extensions: [StarterKit] })` + small toolbar (B/I/list). Backend `SanitizeHtmlPipe` enforces the allow-list — the editor toolbar is just UX scaffolding.
- `SafeHtml` component: DOMPurify sanitises HTML matching `HTML_ALLOWED_TAGS` from contracts; `dangerouslySetInnerHTML` only after sanitisation.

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

#### Backend unit (Jest + @swc/jest)

- `@swc/jest` instead of `ts-jest` — significantly faster, no per-test TS type-checking (we have a separate `pnpm typecheck`).
- `.swcrc` enables `legacyDecorator: true` + `decoratorMetadata: true` (Nest needs the Reflect metadata to wire DI).
- `tsconfig.json` adds `"jest"` to `types` so `describe/it/expect` are globals in spec files.
- `apps/products`:
  - `ProductsService.spec.ts` — mock all repos via `Test.createTestingModule().overrideProvider(...)`. Assert: outbox row written in same tx (`expect(outbox.add).toHaveBeenCalledWith(..., mockTx)`); counters increment only after success; `NotFoundException` thrown when `softDelete` returns false.
  - `OutboxPublisherService.spec.ts` — `aws-sdk-client-mock` for SQS. Assert: success → `markPublished` + `outbox_published_total++`; SQS error → `markFailed(id, attempts+1, err)` + `outbox_publish_errors_total++`; gauge update reads from `countPending`.
- `apps/notifications`:
  - `SqsConsumerService.spec.ts` — exposes private `handleMessage` via `as unknown as { handleMessage }` cast (avoids running the long-poll loop). Asserts: valid → `processed_total{type}` + delete; duplicate (`repo.add` returns false) → `dedup_total` + delete; invalid JSON → `invalid_payload_total` + delete (poison drop); repo error → no delete (SQS will retry); fallback to SQS `MessageId` when `eventId` attribute missing.

#### Backend e2e (Jest + supertest + @testcontainers/postgresql)

- `apps/products/test/products.e2e-spec.ts`:
  - `beforeAll`: starts `PostgreSqlContainer`, sets env from container connection details, **then dynamically `import()` `AppModule` and other modules with `.js` extensions** (NodeNext requires explicit extensions on dynamic imports; `moduleNameMapper` in `jest-e2e.config.js` strips `.js` so swc/jest resolves to `.ts`).
  - Why dynamic import: `ConfigModule.forRoot({ validate })` runs validate at module-decoration time (not at `compile()`), so env must be set BEFORE the `import` statement evaluates.
  - Runs Drizzle migrations programmatically via `migrate(db, { migrationsFolder })`.
  - `Test.createTestingModule().overrideProvider(OutboxPublisherService).useValue({ publishPending: noop, updatePendingGauge: noop })` — disables the background loop so it doesn't compete with tests.
  - `app.enableShutdownHooks()` so `DatabaseModule.onApplicationShutdown` closes the Pool cleanly when the container stops (prevents "terminating connection due to administrator command" jest noise).
  - `mockClient(SQSClient).onAnyCommand().resolves({})` — any accidental publish is mocked.
  - `beforeEach`: `TRUNCATE` both tables.
  - Test cases:
    - `POST /products` valid → 201 + body shape; **outbox_events has 1 row in same tx**.
    - `POST /products` invalid → 400 with zod errors (path-keyed).
    - `POST /products` duplicate name → 409 (validates that `PgExceptionFilter` correctly **unwraps `DrizzleQueryError.cause`** to find pg code 23505).
    - `GET /products` paginated list (`total`, `items`, `page`, `limit`).
    - `DELETE /products/:id` → 204, subsequent `GET` excludes it (soft delete works).
    - `DELETE /products/9999` → 404.
- `notifications` e2e: **deferred** — would be a deeper unit test (no HTTP endpoints; consumer is a long-running loop with SQS as the only entry point). Unit specs already cover dedup / invalid / retry behaviour. A future pass could add testcontainers Postgres + `aws-sdk-client-mock` to validate `ON CONFLICT DO NOTHING` against the real unique constraint.

#### Frontend unit (Vitest + RTL)

- `apps/web/src/components/CreateProductDialog.test.tsx`:
  - `vi.mock('../api/generated/products')` to intercept generated hooks.
  - Wraps render in `QueryClientProvider` + `SnackbarProvider`.
  - Asserts: zod validation errors display on empty submit; price input parses dollar decimals (`'99.50'` correctly entered and stored).

### Key Details

Test infrastructure choices:
- `@testcontainers/postgresql` over a shared `_test` database per service: per-suite isolation, no manual setup/teardown scripts, no shared-state contamination across runs.
- `aws-sdk-client-mock` over hitting LocalStack in tests: SQS API behaviour is AWS's responsibility — we test our code, not theirs. LocalStack startup is heavy (~30s) and adds little.
- Spec files alongside source (`*.spec.ts` next to module code) for unit; `test/` directory only for e2e (separate Jest config rooted there).

### Verification

- `pnpm test` runs all suites green (`pnpm -r test` invokes Jest in both backend services + Vitest in web).
- `pnpm --filter @app/products test:e2e` runs e2e (requires Docker available).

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

## Phase 9: CI Pipeline

### Affected services
Repository root only (`.github/`).

### Tasks

- `.github/workflows/ci.yml` — single job that runs on `push` to `main` and on every `pull_request`:
  - Setup pnpm + Node 20 with pnpm cache.
  - `pnpm install --frozen-lockfile` (fails CI if `pnpm-lock.yaml` is stale).
  - Build `@app/contracts` first so downstream typecheck has compiled types available.
  - `pnpm typecheck`, `pnpm lint`.
  - `pnpm openapi:gen` and `git diff --exit-code packages/contracts/openapi.yaml apps/web/src/api/generated/` — fails if generated artifacts are out of date in the repo.
  - `pnpm test` — backend Jest+supertest and frontend Vitest+RTL.
- **No `services:` block needed** — backend e2e uses `@testcontainers/postgresql` which starts an isolated Postgres inside the runner. SQS is fully mocked via `aws-sdk-client-mock`. Simpler workflow than declaring service containers.
- `concurrency` group cancels in-progress runs on the same ref to save CI minutes.
- `.github/dependabot.yml` — weekly updates for `npm` and `github-actions` ecosystems; group minor/patch updates per app to avoid PR flood.
- `.github/pull_request_template.md` — short template: **What**, **Why**, **How to test**, **Checklist**.

### Key Details

`.github/workflows/ci.yml` skeleton:

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  ci:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: '.nvmrc'
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @app/contracts build
      - run: pnpm typecheck
      - run: pnpm lint
      - run: |
          pnpm openapi:gen
          pnpm --filter @app/web openapi:generate
      - run: git diff --exit-code packages/contracts/openapi.yaml apps/web/src/api/generated
      - run: pnpm test
      - run: pnpm --filter @app/products test:e2e
```

Testcontainers handles Postgres lifecycle — Docker is available out of the box on `ubuntu-latest` runners.

Dependabot grouping example (`.github/dependabot.yml`):

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule: { interval: weekly }
    groups:
      products-deps: { patterns: ['*'], applies-to: version-updates, update-types: ['minor', 'patch'] }
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly }
```

### Verification

- Push a PR → CI runs and passes.
- Break a zod schema in `packages/contracts` → CI fails at typecheck stage.
- Modify a generated file by hand → `git diff --exit-code` step fails (catches "I forgot to regenerate").
- Stop creating the queue in init script → `pnpm test` fails meaningfully (not a timeout).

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
8 (README)                                    ←── second-to-last
9 (CI Pipeline)                               ←── last; depends on 1, 7, 8 being stable
```

Critical path: 1 → 2 → 3 → 4 → 6 → 9.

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
13. Push to GitHub → `.github/workflows/ci.yml` runs to green on the PR / main commit.
