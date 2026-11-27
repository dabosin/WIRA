# Architecture decision records

Short, numbered records of architecture decisions. This folder is the source of truth; the Notion "Decisions (ADR log)" page mirrors it.

- Never edit a record after it is accepted. To change a decision, add a new record that supersedes the old one, and set the old record's status to `Superseded by ADR-XXX` (the only allowed edit).
- Copy `template.md` to `NNNN-short-title.md` with the next free number.
- Each record covers the context, the decision, alternatives considered, and the consequences (what becomes easier and what becomes harder).

| ADR | Decision | Status | Date |
| --- | --- | --- | --- |
| [001](0001-contractor-skeleton-first.md) | Primary goal is a contractor skeleton; architecture must not assume a single tenant | Accepted | 2026-10-03 |
| [002](0002-database-is-source-of-truth.md) | Our Postgres is the source of truth; the orchestrator only executes | Accepted | 2026-10-03 |
| [003](0003-hatchet-interpreter-task.md) | Hatchet as the orchestrator, using an interpreter task | Accepted | 2026-10-03 |
| [004](0004-pnpm-monorepo.md) | pnpm monorepo with separately deployable apps | Accepted | 2026-10-04 |
| [005](0005-react-vite-spa.md) | React + Vite single-page app instead of Next.js | Accepted | 2026-10-04 |
| [006](0006-fastify-api.md) | Fastify instead of NestJS for the API | Accepted | 2026-10-04 |
| [007](0007-drizzle.md) | Drizzle for database access and migrations | Accepted | 2026-10-04 |
| [008](0008-better-auth-principal.md) | Better Auth behind an internal Principal type | Accepted | 2026-10-04 |
| [009](0009-connections-module.md) | Separate connections module; API keys and tokens only in v0 | Accepted | 2026-10-04 |
| [010](0010-ai-sdk-in-workers.md) | Vercel AI SDK in workers for all LLM calls | Accepted | 2026-10-04 |
| [011](0011-claim-check-s3.md) | Claim-check pattern with S3-compatible storage | Accepted | 2026-10-03 |
| [012](0012-weekly-lead-pipeline.md) | Weekly lead pipeline as the first workflow; HN plus job boards; draft-only outreach | Accepted | 2026-10-03 |
| [013](0013-approval-inbox-telegram.md) | Human approval through an in-app inbox plus Telegram | Accepted | 2026-10-04 |
| [014](0014-local-first-graph-migration.md) | Local-first milestones without auth; reuse the existing graph editor before the lead pipeline | Accepted | 2026-10-04 |
| [015](0015-frontend-stack-and-editor-state.md) | Tailwind and shadcn with themeable tokens; one Zustand store per open editor, TanStack Query for server data | Accepted | 2026-10-11 |
| [016](0016-test-runs-and-layout.md) | Test runs freeze the draft as a `test` version; layout stored beside the graph | Accepted | 2026-10-12 |
| [017](0017-parameter-forms-from-json-schema.md) | Parameter forms are generated from the node's JSON Schema with `.meta()` hints | Accepted | 2026-10-15 |
