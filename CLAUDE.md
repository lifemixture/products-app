# CLAUDE.md

Project-specific instructions for Claude Code working in this repo.

## Project

TypeScript monorepo with two NestJS microservices (Products, Notifications) communicating via AWS SQS through a transactional outbox, plus a React SPA. Uses `pnpm` workspaces.

Authoritative design docs:

- [docs/plans/products-mvp/PRD.md](docs/plans/products-mvp/PRD.md) — requirements and decisions
- [docs/plans/products-mvp/IMPLEMENTATION_PLAN.md](docs/plans/products-mvp/IMPLEMENTATION_PLAN.md) — phase-by-phase plan with rationale
- [README.md](README.md) — setup and architecture overview

## Workspace layout

```
apps/products         # NestJS — REST + outbox publisher (:3001)
apps/notifications    # NestJS — SQS consumer (:3002)
apps/web              # Vite + React + MUI (:5173)
packages/contracts    # zod schemas + generated openapi.yaml — dual CJS+ESM via tsup
docker/               # docker compose, prometheus.yml, init-localstack.sh
```

## Common commands

```bash
# Install + build contracts (always run after pulling)
pnpm install
pnpm --filter @app/contracts build

# Infrastructure (Postgres x2, LocalStack, Prometheus)
cd docker && docker compose up -d && cd ..

# Migrations + dev
pnpm migrate:all
pnpm dev:all                         # all 4 in parallel
# OR per-service: pnpm --filter @app/products dev

# Tests
pnpm test                            # all unit
pnpm --filter @app/products test:e2e # testcontainers, needs Docker

# OpenAPI regen (after API changes)
pnpm openapi:gen
pnpm --filter @app/web openapi:generate

# Sanity
pnpm typecheck
pnpm lint
```

## Hard rules — do NOT modify

### Generated files

**Never hand-edit** files inside:

- `apps/web/src/api/generated/**` — orval-generated TanStack Query hooks and types
- `packages/contracts/openapi.yaml` — emitted from NestJS Swagger
- `packages/contracts/dist/**` — tsup output
- `apps/*/drizzle/*.sql` — drizzle-kit-generated migrations (only edit by re-running `db:generate` after schema change)
- `apps/*/dist/**` — Nest/tsc build output

To change them, change the **source**:

| To change... | Edit | Then run |
|---|---|---|
| API types/hooks on web | NestJS controller/DTO/zod schema | `pnpm openapi:gen && pnpm --filter @app/web openapi:generate` |
| `openapi.yaml` | NestJS controller/DTO/zod schema | `pnpm openapi:gen` |
| A migration | `apps/<service>/src/db/schema.ts` | `pnpm --filter @app/<service> db:generate` |
| `dist/` of contracts | `packages/contracts/src/*.ts` | `pnpm --filter @app/contracts build` |

CI enforces this via `git diff --exit-code` on `packages/contracts/openapi.yaml` and `apps/web/src/api/generated/`.

### Single source of truth — `@app/contracts`

zod schemas in `packages/contracts/src/` are the **only** place where validation rules live. They are imported by:

- NestJS via `nestjs-zod` `createZodDto(...)` for body/query validation
- Swagger schema generation (so OpenAPI mirrors the zod rules)
- React Hook Form via `zodResolver` on the frontend
- HTML allow-list shared between backend `sanitize-html` and frontend DOMPurify

If validation should change (new field, different min/max, allowed HTML tag), change it **once** in `packages/contracts/src/`, rebuild contracts, regenerate openapi+orval client, update tests. Do not duplicate validation logic in services or components.

### Docker image versions are pinned

[docker/docker-compose.yml](docker/docker-compose.yml) uses **exact** image tags (e.g., `postgres:16.13`, `localstack/localstack:3.8.1`, `prom/prometheus:v3.11.3`) — not floating tags like `:latest`, `:3`, or `:16`.

**Do not bump these versions casually**:

- Floating tags (`:latest`, `:3`) lead to silent breaking changes between machines/runs. We had LocalStack `:latest` start requiring a Pro license overnight; pinning prevents that class of issue.
- Image versions are the equivalent of a lockfile for infrastructure. There is no `docker-compose.lock`, so the tag itself must be stable.
- If a bump is genuinely needed (security patch, compatibility), do it as an explicit, single-purpose change: bump → `docker compose down -v && docker compose up -d` from a clean slate → run `pnpm migrate:all` + `pnpm test` + `pnpm --filter @app/products test:e2e` → confirm init-localstack still creates queues. Commit only after green.

## Architecture conventions

### Backend (Nest services)

- `@Global()` for infrastructure modules (`AppConfigModule`, `DatabaseModule`, `MetricsModule`, `SqsModule`, `AppLoggerModule`, `OutboxModule` for products) so they don't need to be re-imported.
- Repositories accept optional `db: DbHandle` parameter (`Database | NodePgTransaction`); services orchestrate transactions via `db.transaction(async (tx) => repo.method(input, tx))`.
- Cross-cutting concerns live in `src/common/` (filters, pipes). Don't put them in feature modules.
- HTTP-error mapping for DB errors goes in the global `PgExceptionFilter` (extends `BaseExceptionFilter`). Map only **user-fixable** errors (currently only `23505` unique violation → 409). Other pg codes intentionally fall through to 500 — they signal application bugs, not user errors.
- Metrics increment **after** a successful operation, never inside a tx (rollback would leave wrong counts).

### Frontend (web)

- Use orval-generated hooks (`useProductsControllerList`, `useProductsControllerCreate`, etc.) instead of writing axios calls directly.
- All API requests go through `/api/*` (Vite proxy in dev, reverse proxy in prod). Never hardcode `http://localhost:3001`.
- Render any HTML from the backend through `<SafeHtml />` (DOMPurify with the allow-list from `@app/contracts/sanitize`). Never `dangerouslySetInnerHTML` directly.
- Forms use `useForm` + `zodResolver` with the schema imported from `@app/contracts/products`. Don't write parallel zod schemas in the web app.
- Toasts: `notistack` `enqueueSnackbar` (not `alert`, not console).

### Contracts

- Three independent subpath exports: `./products`, `./events`, `./sanitize`. **No root barrel.**
- After editing `packages/contracts/src/*.ts`, run `pnpm --filter @app/contracts build` (or run `dev` for watch mode). Do not import `dist/` paths directly — always `@app/contracts/<subpath>`.
- The exports map provides both CJS (`.js` for NestJS) and ESM (`.mjs` for Vite/browser) — works automatically per consumer.

## Testing conventions

- Backend unit specs live next to source (`*.spec.ts`).
- Backend e2e specs live in `apps/<service>/test/*.e2e-spec.ts` and run via `pnpm test:e2e` (separate Jest config, testcontainers).
- e2e dynamic imports use `.js` extensions (TS NodeNext requirement) — `moduleNameMapper` in `jest-e2e.config.js` strips `.js` so swc/jest resolves to `.ts`.
- Mock SQS via `aws-sdk-client-mock` — never hit real LocalStack from tests.
- Frontend tests: Vitest + RTL, mock orval hooks with `vi.mock('../api/generated/products', () => ...)`.

## Style and tooling

- Single ESLint config at the root (`eslint.config.mjs`, flat config via `defineConfig` from `eslint/config`).
- Prettier with single quotes, trailing comma all, print width 100.
- TypeScript: strict, `module: NodeNext` / `moduleResolution: NodeNext` for backend; `module: ESNext` / `moduleResolution: Bundler` for web (overrides base).
- Conventional commits style is fine but not enforced.

## When in doubt

1. Check [docs/plans/products-mvp/IMPLEMENTATION_PLAN.md](docs/plans/products-mvp/IMPLEMENTATION_PLAN.md) — most architectural questions are answered there with rationale.
2. Run `pnpm typecheck` and `pnpm test` before declaring a change complete.
3. If you regenerated openapi/migrations/contracts, commit the regenerated artifacts — CI fails if they're stale.
