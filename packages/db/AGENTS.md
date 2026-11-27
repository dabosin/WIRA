# packages/db

Drizzle schema, migrations, seed and queries. The only package that talks to Postgres. Rules: `.cursor/rules/db-migrations.mdc`.

- Schema lives in `src/schema/`, one file per table, re-exported from `src/schema/index.ts`.
- Queries live in `src/queries/` and take `db` plus a workspace id as their first arguments.
- `pnpm db:generate` creates a migration in `drizzle/`; read and explain the SQL before committing.
- `pnpm db:migrate` and `pnpm db:seed` load the root `.env.local`. The seed is safe to run repeatedly.
- `workspaces` is the tenant root and has no `workspace_id`. Every other business table has `workspace_id uuid not null references workspaces(id)` with an index.
- Primary keys on business tables use `newId()` (UUIDv7) through `idColumn()` in `src/schema/id.ts`; `workspaces.id` still defaults to v4 in the database.
- `publishDraft` and `appendRunEvent` are the only queries that increment version and event-sequence counters (`workflows.latest_version`, `runs.last_event_seq`).
- Version rows are created only by `publishDraft` (locks the workflow row, increments `latest_version`) and `freezeTestSnapshot` (locks the workflow row, reuses the newest test row with an equal graph). `saveDraft` increments `draft_revision` only when `baseRevision` matches; `patchDraftLayout` changes neither the revision nor `updated_at`.
- `insertSkippedStep` records a node the engine skipped; it is idempotent through the unique `(run_id, node_id)` index and returns `undefined` when the row already exists.
- Integration tests (`*.int.test.ts`) need `docker compose up -d` and run with `pnpm test:integration`.
- `@wira/db/testing` (`src/testing.ts`) is for integration tests only; it is deliberately not exported from `src/index.ts`.
- `listRunsForWorkflow` orders and compares on `created_at` truncated to milliseconds and never selects `trigger_payload`; keep both when changing it.
