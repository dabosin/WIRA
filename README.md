# WIRA

Self-hostable visual workflow automation builder. Workflows are authored as node-and-edge graphs in a React Flow editor, stored as immutable versions in Postgres, and executed by a durable Hatchet interpreter worker. Large payloads and files use an S3 claim-check pattern.

![WIRA visual workflow editor](docs/assets/editor-preview.png)

> **Status:** Active build through **M2** (local-first, no auth yet). Services bind to `127.0.0.1`; do not expose beyond localhost or load real client data until M5.

## What is built (M0–M2)

- **Visual workflow editor (`apps/web`)** — React Flow canvas with Zustand undo/redo, keyboard shortcuts, debounced draft autosave (optimistic concurrency via `draftRevision`), layout-only `PATCH` saves, publish flow, and test runs against frozen draft snapshots.
- **Schema-driven node configuration** — Node parameter schemas live once in `packages/contracts` (Zod + `.meta()` form hints). The editor generates parameter forms from JSON Schema with explicit Apply, per-field validation paths, JSON Pointer checks, and inline canvas/header issue badges.
- **Durable execution & control flow (`apps/worker`)** — One generic Hatchet interpreter task runs published graphs and frozen test snapshots. Includes **Manual trigger**, **Transform**, **Condition** (branching by output handle), **Merge**, and **Delay** (durable sleep proven to survive worker eviction), with skipped-branch tracking and live running-node highlighting in the editor's run history.
- **Strict monorepo boundaries & CI** — `eslint-plugin-boundaries` enforces package direction (`@wira/core` is framework-free and browser-safe; `@wira/contracts` depends only on Zod; only `@wira/db` touches Postgres; the UI never queries Hatchet). Every table and query is scoped by `workspace_id`. GitHub Actions runs typecheck, lint, unit tests, and migrations against a fresh Postgres on every push and PR.

## Architecture

```text
apps/
  web/        React 19 + Vite SPA (TanStack Router & Query, React Flow, Zustand, Tailwind 4, Radix UI)
  api/        Fastify 5 control-plane API (Zod type provider)
  worker/     Hatchet worker: generic interpreter task + node implementations
packages/
  contracts/  Zod schemas: node definitions, workflow graph/layout, run events, API contracts
  core/       Framework-free domain logic (graph validation, scheduling, condition eval, field model)
  db/         Drizzle ORM schema, migrations, workspace-scoped queries
  e2e/        End-to-end execution tests (branching workflows, durable sleeps)
docs/
  adr/        17 architecture decision records
  specs/      Design specs and implementation plans
  findings/   Traced runtime bugs and investigations
```

Key design invariants (see `docs/adr/`):

- **Postgres is the source of truth** ([ADR-0002](docs/adr/0002-database-is-source-of-truth.md)): Hatchet executes; run, step, and event state live in Postgres.
- **Multi-tenant ready from day one** ([ADR-0001](docs/adr/0001-contractor-skeleton-first.md), [ADR-0008](docs/adr/0008-better-auth-principal.md)): Every table and query takes `workspace_id`; code after auth depends only on `Principal { userId, workspaceId, roles }`.
- **Single schema source** ([ADR-0017](docs/adr/0017-parameter-forms-from-json-schema.md)): Types, API validation, and editor node forms are derived from `packages/contracts`.

## Roadmap

- **M0–M2 (done):** Monorepo guardrails, durable Hatchet engine slice, control-flow nodes, React Flow editor, schema-driven node forms, test runs, and run history.
- **M3+ (next):** LLM/AI worker nodes (Vercel AI SDK), external connections module, human approval gates, and Better Auth (M5).

## Prerequisites

- Node 24 (`.nvmrc`) and pnpm 10
- Docker Desktop (Compose v2)

## Local setup

```bash
pnpm install
cp .env.example .env.local        # local defaults work as-is
docker compose up -d              # Postgres, SeaweedFS (S3), Hatchet Lite
pnpm db:migrate
pnpm db:seed
pnpm dev                          # API, worker and web in watch mode
```

Open http://127.0.0.1:5173.

| Service | Address |
| --- | --- |
| Web | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3001 |
| Postgres | http://127.0.0.1:5432 |
| S3 (SeaweedFS) | http://127.0.0.1:8333 |
| Hatchet dashboard | http://127.0.0.1:8888 |

Compose uses the defaults in `docker-compose.yml`, which match `.env.example`. If you change credentials in `.env.local`, start Compose with `docker compose --env-file .env.local up -d`.

> **Tip (after laptop sleep):** Hatchet Lite's scheduler partition can fall back to slow polling after a host sleep ([finding](docs/findings/2026-10-18-hatchet-scheduler-partition-delay.md)). Restart it with `docker compose restart hatchet-lite`.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                 # unit tests, no Docker needed
pnpm test:integration     # needs docker compose up -d
```

`pnpm install` installs a Lefthook pre-commit hook that formats and lints staged files and typechecks changed packages. Skip it with `LEFTHOOK=0 git commit`.

## Docs

- [`AGENTS.md`](AGENTS.md) — conventions, import rules, and definition of done
- [`docs/adr/`](docs/adr/README.md) — architecture decision records
- [`docs/specs/`](docs/specs/README.md) — design specs and implementation plans
- [`docs/findings/`](docs/findings/) — traced bugs and runtime investigations
