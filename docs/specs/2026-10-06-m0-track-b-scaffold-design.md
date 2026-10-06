# M0 Track B: Scaffold — design

- **Date:** 2026-10-06
- **Milestone:** M0 Foundations, Track B (local, no auth)
- **Status:** Approved

## Goal

A local stack that boots, with the monorepo layout, import rules and workspace scoping already in place, so M1 can start on the engine instead of plumbing.

**Done when:** after `docker compose up -d`, `pnpm db:migrate`, `pnpm db:seed` and `pnpm dev`, the web page shows the API as healthy and displays the seeded local workspace. `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass.

## Scope

From the Notion roadmap, Track B:

1. Monorepo scaffold: pnpm, TypeScript, lint and format, Vitest.
2. Docker Compose for local infrastructure, ports bound to `127.0.0.1`.
3. `packages/db`: Drizzle setup, first migration, `workspace_id` convention, seed for the local workspace.
4. Stub auth: a fixed local `Principal`, with workspace scoping on every request.

Also in this track:

- Per-app `AGENTS.md` files (the remaining Track A item).
- A short root `README.md` with commands that work.
- Updating `AGENTS.md`, `.env.example` and the Notion roadmap where this design changes them.

## Non-goals

- Hatchet tasks, the interpreter, node definitions, workflow and run tables (M1).
- React Flow and the graph editor (M2).
- A storage client used by app code (M1, with claim-check).
- Real auth, users table, sessions (M5).
- App Dockerfiles or containers for api, worker and web (M5 deployment).
- Strict import-boundary enforcement, pre-commit hooks, CI (Track C).

## Related ADRs

- **ADR-001** (skeleton first): workspace scoping and env-driven config from day one.
- **ADR-002** (database is source of truth): WIRA's Postgres is separate from Hatchet's.
- **ADR-003** (Hatchet interpreter): Hatchet Lite runs locally; no tasks registered yet.
- **ADR-004** (pnpm monorepo), **ADR-005** (Vite SPA), **ADR-006** (Fastify), **ADR-007** (Drizzle): implemented as decided.
- **ADR-008** (Principal): code after the auth layer sees only `Principal`.
- **ADR-011** (claim-check with S3-compatible storage): local S3 server changes from MinIO to SeaweedFS. ADR-011 does not name a product, so no ADR changes.
- **ADR-014** (local first): every port bound to loopback; the API refuses a non-loopback host.

No conflicts with accepted ADRs.

## Design

### 1. Architecture

```
apps/
  web/        Vite + React SPA
  api/        Fastify API
  worker/     Worker process (no Hatchet tasks yet)
packages/
  contracts/  Zod schemas (Principal, workspace, API responses)
  core/       Framework-free domain logic and typed errors
  db/         Drizzle schema, migrations, seed, queries
docker-compose.yml
```

`docker compose up -d` starts infrastructure only. Apps run on the host with `pnpm dev`.

| Process | Where | Address |
| --- | --- | --- |
| WIRA Postgres | Compose | `127.0.0.1:5432` |
| SeaweedFS S3 endpoint | Compose | `127.0.0.1:8333` |
| Hatchet gRPC | Compose | `127.0.0.1:7077` |
| Hatchet dashboard | Compose | `127.0.0.1:8888` |
| API | `pnpm dev` | `127.0.0.1:3001` |
| Web | `pnpm dev` | `127.0.0.1:5173` |
| Worker | `pnpm dev` | no port |

**Compose services:**

- `postgres`: WIRA's database, with a named volume and a health check.
- `seaweedfs`: the single-server image, with access key, secret key and the `wira` bucket set from environment variables. Only the S3 port is published; its other UIs stay on the Compose network (its filer UI also uses 8888, which would collide with Hatchet).
- `hatchet-postgres`: Hatchet's own database. Not published.
- `hatchet-lite`: uses Postgres as its message queue (`SERVER_MSGQUEUE_KIND=postgres`); no RabbitMQ.

Every image is pinned to a specific version; none use `latest`. Compose reads its credentials from variables with local-only defaults documented in `.env.example`.

**Why SeaweedFS instead of MinIO:** the MinIO community edition is no longer maintained. Its repository was archived in February 2026, it is source-only, and its Docker Hub images were removed. SeaweedFS is Apache-2.0, actively maintained for over a decade, and its image creates the bucket from an environment variable. App code only sees an S3 endpoint, bucket and keys, so switching later (RustFS was the runner-up) only touches Compose and `.env.example`.

**Prerequisites:** Node 24, pnpm 10, and a current Docker Desktop (checked on this machine: Docker 29.8.2, Compose v5.5.1).

### 2. Repo tooling

- **Workspace:** `pnpm-workspace.yaml` with `apps/*` and `packages/*`. Root scripts use `pnpm -r`. No Turborepo or Nx.
- **Versions:** `engines` and `packageManager` pin Node 24 and pnpm 10.
- **TypeScript:** a strict root `tsconfig.base.json` extended by each package. ES modules throughout.
- **Internal packages:** `@wira/contracts`, `@wira/core` and `@wira/db` point `exports` at `src/*.ts`. Apps import TypeScript source directly, with no build step for packages. Building them for deployment is an M5 concern.
- **Dev:** the API and worker run with `tsx watch`; the web app on the Vite dev server. `pnpm dev` runs all three in parallel.
- **Lint and format:** ESLint (flat config) with `typescript-eslint` and the React Hooks rules, plus Prettier. Track C later adds `eslint-plugin-boundaries` to the same config.
- **Tests:** Vitest configured at the root with two projects: `unit` (`*.test.ts` and `*.test.tsx`, environment `node`; component tests opt into `happy-dom` with a per-file comment) and `integration` (`*.int.test.ts`).
- **Docs:** per-app `AGENTS.md` in `apps/api`, `apps/worker`, `apps/web` and `packages/db`. Root `README.md` covers prerequisites, Compose, `.env.local`, migrate and seed, and `pnpm dev`, linking to `AGENTS.md` and `docs/` instead of repeating them.

### 3. Data, config and app behaviour

**Database (`packages/db`)**

- Table `workspaces`: `id uuid primary key default random`, `name text not null`, `created_at` and `updated_at` timestamps with time zone. It is the tenant root, so it has no `workspace_id` column. Every later business table references `workspaces.id`.
- First migration generated by `drizzle-kit generate` and reviewed. `pnpm db:migrate` applies it with Drizzle's programmatic migrator, the same code path the integration tests use.
- `db:seed` inserts the local workspace using `LOCAL_WORKSPACE_ID`. Running it twice is safe (insert on conflict do nothing).
- Exports a client factory taking a connection string, and workspace queries. Every query function takes `workspaceId`.

**Principal (`packages/contracts`)**

- `Principal = { userId: uuid, workspaceId: uuid, roles: string[] }`, as a Zod schema with its inferred type.
- Until M5, the API builds it from `LOCAL_USER_ID` and `LOCAL_WORKSPACE_ID` with roles `["owner"]`. There is no users table until Better Auth.

**Config**

- One root `.env.local` (git-ignored), documented in `.env.example`. App and database scripts load it with Node's `--env-file` flag pointing at the repo root. Root scripts `pnpm db:generate`, `pnpm db:migrate` and `pnpm db:seed` delegate to `@wira/db`.
- Variables: `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `HATCHET_CLIENT_TOKEN` (optional until M1), `API_HOST`, `API_PORT`, `LOCAL_USER_ID`, `LOCAL_WORKSPACE_ID`.
- Each app validates only the variables it uses, with a Zod schema in its own `src/config.ts`, at startup. A missing or invalid variable stops the process with a message naming it.
- The API refuses to start if `API_HOST` is anything other than `127.0.0.1` or `localhost`.

**API (`apps/api`)**

- Fastify with `@fastify/type-provider-zod`. Modules are registered explicitly in `src/app.ts`; no auto-loading.
- A local-auth plugin attaches the `Principal` to every request. Routes read `request.principal`, never a workspace id from the request.
- `GET /health` returns `{ status: "ok" }`.
- `GET /workspaces/current`, in `src/modules/workspaces/{routes,service,repo}.ts`, returns the workspace for `principal.workspaceId`. Request and response schemas come from `packages/contracts`.
- `packages/core` defines typed domain errors (starting with `NotFoundError`). One error handler maps them to HTTP status codes; a missing workspace returns 404.

**Worker (`apps/worker`)**

- Starts, validates its config, logs that it is ready, and exits cleanly on `SIGINT` and `SIGTERM`. No Hatchet connection until M1.

**Web (`apps/web`)**

- Vite, React, TanStack Router and TanStack Query.
- One page shows API health and the current workspace name, with loading and error states.
- The Vite dev server proxies `/api` to the API, so no CORS setup is needed.

## Error handling

- Invalid config stops each app at startup with the failing variable named.
- Domain errors are typed in `packages/core` and translated to HTTP in one Fastify error handler. Unknown errors return 500 without leaking internals.
- The web page shows an error state when the API is unreachable or returns an error.

## Testing

**`pnpm test`** (no Docker needed):

- Config validation for the API and worker, including the non-loopback host refusal.
- Building the `Principal` from config.
- API routes through Fastify's `inject`, with a fake repo: `/health`, `/workspaces/current` for an existing and a missing workspace.

**`pnpm test:integration`** (requires `docker compose up -d`):

- Migration and seed against real Postgres; seed run twice stays a single row.
- Workspace scoping: a query for one workspace never returns another workspace's row.
- SeaweedFS check: upload, download, presigned URL, and a multipart upload against the local bucket. If this fails, switch the local S3 server to RustFS before finishing the track.

## Documentation updates

- `AGENTS.md`: Compose comment lists SeaweedFS instead of MinIO; add `pnpm test:integration`, `pnpm db:migrate` and `pnpm db:seed`; remove "available after M0 Track B".
- `.env.example`: all variables above, with local-only default values.
- Notion roadmap: replace MinIO with SeaweedFS; Compose holds infrastructure only (apps run with `pnpm dev`); tick Track B items and the per-app `AGENTS.md` item when done.
- Notion Development guide: fill the Local setup checklist from the README.

## Risks

- **SeaweedFS S3 gaps** for the operations we need: covered by the integration check, with RustFS as the fallback.
- **Hatchet Lite image changes**: mitigated by pinning the image version and checking Hatchet docs through Context7 when M1 starts.
- **Port conflicts** with other local Postgres instances on 5432: the host port is configurable through Compose variables.
