# WIRA

Self-hostable visual workflow automation builder. Users draw workflows as graphs in a React Flow editor; the API stores immutable version snapshots in Postgres; Hatchet runs one generic interpreter task that executes those snapshots; TypeScript workers implement the nodes. Large payloads and files go to S3-compatible storage (claim-check).

Primary goal: a reusable, white-label skeleton for client contracts. Never assume a single tenant, a fixed host, or a fixed provider (ADR-001).

## Start of every task

Follow the `using-superpowers` skill at the start of every task. New features go through `brainstorming` → `writing-plans` → execution; bugs go through `systematic-debugging`. Skipping a skill requires the user saying so.

Save design specs to `docs/specs/YYYY-MM-DD-<topic>-design.md` and plans to `docs/specs/YYYY-MM-DD-<topic>-plan.md`, not to the skills' default `docs/superpowers/` paths.

## Layout

```
apps/
  web/        React + Vite SPA (TanStack Router and Query, React Flow)
  api/        Fastify control-plane API
  worker/     Hatchet worker: interpreter task + node implementations
packages/
  contracts/  Zod schemas: node definitions, workflow format, run events, storage refs
  core/       Domain logic, framework-free; safe to import from the web app
  db/         Drizzle schema, migrations, queries
docs/
  adr/        Architecture decision records (source of truth)
  specs/      Design specs and implementation plans
```

`apps/api`, `apps/worker`, `apps/web` and `packages/db` each have an `AGENTS.md` with local conventions.

## Import rules

`pnpm lint` enforces these with eslint-plugin-boundaries.

- Apps may import packages. Packages never import apps. Apps never import each other.
- `apps/web` may import `packages/contracts` and `packages/core` only.
- `packages/core` never imports framework code (Fastify, Hatchet, React, Drizzle) or Node built-ins (`node:*`). It runs in Node and in the browser, so it does no I/O. Use standard globals (`crypto.randomUUID`, `URL`, `TextEncoder`, `structuredClone`) instead of `node:*`. Do not add `@types/node` to `core`.
- `packages/contracts` depends only on Zod.
- Only `packages/db` talks to Postgres. Only `apps/worker` calls LLMs (AI SDK) and decrypts connection credentials.
- The UI never queries Hatchet; run state comes from our database (ADR-002).

## Non-negotiables

- Every table and query is scoped by `workspace_id`. Code after the auth layer depends only on `Principal { userId, workspaceId, roles }` (ADR-008, ADR-014).
- Until M5 there is no auth: bind every service to `localhost` and never load real client data.
- Schemas are defined once in `packages/contracts`; types, JSON Schema and OpenAPI are derived from them.
- Configuration comes from environment variables, validated at startup. No hardcoded hosts, buckets or providers.
- Never read or commit `.env` / `.env.local`. Secrets go in `.env.local`; document new variables in `.env.example`. A Cursor hook denies agent reads of `.env` files and asks before a shell command that names one. `.env.example` stays readable.
- Payloads above the size threshold and all files are stored in S3 and passed as `s3://` references (ADR-011).

## Commands

```bash
pnpm install
docker compose up -d        # Postgres, SeaweedFS (S3), Hatchet Lite; bound to 127.0.0.1
pnpm db:migrate             # apply migrations to the local database
pnpm db:seed                # create the local workspace (safe to repeat)
pnpm dev                    # API, worker and web in watch mode
pnpm typecheck
pnpm lint
pnpm test                   # unit tests
pnpm test:integration       # needs docker compose up -d
pnpm db:generate            # generate a migration from schema changes
```

A commit runs Prettier, ESLint and a typecheck of the changed packages and their dependents. Skip it with `LEFTHOOK=0 git commit`. `pnpm install` installs the hook.

## Definition of done

1. `pnpm typecheck`, `pnpm test` and `pnpm lint` pass (once they exist).
2. New behaviour has tests; new node types have a definition, an implementation and a test.
3. Schema changes come with a reviewed migration.
4. No conflict with an accepted ADR in `docs/adr/` (see `.cursor/rules/architecture-decisions.mdc`). A decision that changes architecture has a new ADR (records are never edited after acceptance; supersede them).
5. Larger features have a spec in `docs/specs/`.

## Docs

The repository is the source of truth for ADRs and specs. Notion holds the overview (architecture, roadmap, current work) and is updated from the repository. Use Context7 for library docs (see `.cursor/rules/library-docs.mdc`).
