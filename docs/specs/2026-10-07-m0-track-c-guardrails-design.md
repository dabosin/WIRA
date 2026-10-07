# M0 Track C: Guardrails — design

- **Date:** 2026-10-07
- **Milestone:** M0 Foundations, Track C (local, no auth)
- **Status:** Approved

## Goal

Cheap, automatic checks that keep agent-written code inside the architecture and keep secrets out of agent context, without adding process that only pays off once there are PRs, collaborators or deployments.

**Done when:** `pnpm lint` fails on an import that breaks a boundary rule; the agent cannot read `.env` files through the Read tool and needs approval to touch them from the shell; a commit runs format, lint and typecheck on what changed; GitHub Actions runs typecheck, lint, unit tests and migrations on every push to `main` and every PR. `pnpm typecheck`, `pnpm lint` and `pnpm test` pass locally, and the CI workflow passes on GitHub.

## Scope

Track C was cut down for the discovery stage: WIRA runs on one machine for the first weeks, with one developer and no client data. Kept from the Notion roadmap:

1. Import-boundary checks (strict TypeScript is already on in `tsconfig.base.json`).
2. A Cursor hook that keeps agents away from `.env` files (one of the roadmap's Cursor hooks).
3. Pre-commit checks with lefthook.
4. CI with GitHub Actions.

## Non-goals

Deferred to a new roadmap section, "Before client work (pre-M5)":

- The other Cursor hooks: format and typecheck after edits, blocking `drizzle-kit push` against non-local databases and force-push, running tests at the end of a session.
- Bugbot, the autopilot skill, Renovate.
- Automations: nightly Notion sync, weekly Hatchet and Drizzle release check, per-PR docs check.
- Skills: `db-change`, `add-api-module`, `record-decision`, `update-current-work`.

Also out of scope: the integration suite in CI (needs SeaweedFS), layering rules inside an app (routes, services, repositories), and circular-import detection.

## Related ADRs

- **ADR-004** (pnpm monorepo): the boundary rules encode the package layout it decided.
- **ADR-002** (database is source of truth) and **ADR-010** (AI SDK in workers): enforced as "only `db` imports Postgres libraries" and "only `worker` imports the AI SDK".
- **ADR-014** (local first): nothing here exposes a service; CI's Postgres lives only inside the job.

No conflicts with accepted ADRs. This track writes down one boundary that was implicit: `apps/web` may import `packages/core`, so `core` must run in both Node and the browser (no `node:*` imports, no I/O). The M2 editor needs the same graph validation as the API, and M4's expression parsing is shared the same way; allowing it now avoids an exception later. That is an import rule, not an architecture change, so it goes into `AGENTS.md` without a new ADR.

## Design

### 1. Import boundaries

`eslint-plugin-boundaries` (7.x, peer dependency `eslint >=6`) added to the existing `eslint.config.mjs`, so `pnpm lint`, the pre-commit hook, CI and the editor all enforce it. ESLint runs from the repo root.

**Elements:** one per package or app, matched by folder: `contracts`, `core`, `db` (under `packages/`) and `api`, `worker`, `web` (under `apps/`). `@wira/*` imports and relative paths both resolve to the element that owns the file.

**Local dependencies** (default: disallow):

| From | May import |
| --- | --- |
| `contracts` | nothing |
| `core` | `contracts` |
| `db` | `contracts` |
| `api` | `contracts`, `core`, `db` |
| `worker` | `contracts`, `core`, `db` |
| `web` | `contracts`, `core` |

This forbids apps importing each other, packages importing apps, `web` importing `db`, and reaching into another package by relative path (for example `core` importing `../../db/src/schema`, which compiles today).

**External dependencies:**

- `contracts` may import only `zod`.
- `core` may import no external packages, including Node built-ins (`node:*`), because `web` bundles it. Standard globals that exist in both Node 24 and browsers (`crypto.randomUUID`, `URL`, `TextEncoder`, `structuredClone`) are fine. `core` also has no `@types/node`; the lint message says not to add it.
- Restricted packages, allowed only where listed:

| Packages | Allowed in |
| --- | --- |
| `drizzle-orm`, `drizzle-kit`, `postgres` | `db` |
| `ai`, `@ai-sdk/*` | `worker` |
| `@hatchet-dev/*` | `api`, `worker` |
| `fastify`, `@fastify/*` | `api` |
| `react`, `react-dom`, `@tanstack/*` | `web` |

- Test files (`*.test.ts`, `*.test.tsx`, `*.int.test.ts`) may also import `vitest` and `@testing-library/*`.
- Config files at a package root (`vite.config.ts`, `drizzle.config.ts`) are not checked.

Every rule has a message naming the rule and pointing to `AGENTS.md`, for example: "`packages/core` must not import `drizzle-orm`: core is framework-free (see AGENTS.md, Import rules)". The message tells an agent to move the code, not to add a dependency.

All current imports comply (checked 2026-10-07).

### 2. Cursor hook for `.env` files

Project hooks in `.cursor/hooks.json`, committed, with scripts in `.cursor/hooks/`. Scripts are Node (`.mjs`), not Bash with `jq`: Node 24 is a prerequisite, `jq` is not.

A protected file is `.env` or any `.env.*` file in any folder, except `.env.example`.

- **`beforeReadFile`:** deny when the path is a protected file. `failClosed: true`, so a crash or timeout also denies. The `user_message` explains that secrets live in `.env.local` and that variable names are documented in `.env.example`.
- **`beforeShellExecution`:** return `ask` when the command text mentions a protected file (`cat .env.local`, `source .env`, `grep TOKEN .env.local`); otherwise allow. Mentions of `.env.example` alone pass. Commands that load `.env.local` inside a package script (`pnpm dev`, `pnpm db:migrate`) do not mention the file and pass.

The matching logic lives in one module shared by both scripts, so it can be unit-tested directly. The Notion MCP server's `envFile` is read by Cursor, not by the agent, and is not affected.

### 3. Pre-commit with lefthook

- `lefthook` as a root dev dependency; a root `prepare` script runs `lefthook install`, so `pnpm install` sets up the git hook.
- `lefthook.yml`, `pre-commit`:
  - Prettier `--write` on staged files Prettier supports, and ESLint `--fix` on staged `.js`, `.mjs`, `.ts` and `.tsx` files, with `stage_fixed: true` so fixes land in the commit.
  - Then `node scripts/typecheck-changed.mjs` on the staged files. It typechecks each changed package together with the packages that depend on it. A change to `contracts` checks everything that uses it; a change only in `apps/web` checks only `web`. A change to `tsconfig.base.json`, `package.json`, `pnpm-lock.yaml` or `pnpm-workspace.yaml` typechecks every package. Docs and other root files do not trigger a typecheck.
- `pnpm --filter "...[HEAD]"` is not used: with pnpm 10.26.2 it matches no projects in a git worktree.
- Skipping in an emergency: `LEFTHOOK=0 git commit`, documented in the README.

### 4. CI

`.github/workflows/ci.yml`, on push to `main` and on pull requests. Two jobs in parallel.

**`check`:**

1. Checkout; set up pnpm (version from `packageManager`) and Node (version from `.nvmrc`) with the pnpm store cached.
2. `pnpm install --frozen-lockfile`
3. `pnpm typecheck`, `pnpm lint` (includes boundaries), `pnpm test`

**`migrations`:**

1. A `postgres:18.6-alpine` service container, the same image as `docker-compose.yml`, with a health check.
2. Same setup and install as `check`.
3. With `DATABASE_URL` pointing at the service and `LOCAL_USER_ID` and `LOCAL_WORKSPACE_ID` set to the `.env.example` values: `pnpm db:migrate`, then `pnpm db:seed` twice.

CI uses only local-only placeholder credentials; no repository secrets are needed. Action versions are pinned to a major version. The workflow sets `LEFTHOOK: 0`, so the `prepare` script does not install git hooks on the runner.

### 5. Documentation

- **`AGENTS.md`:** add the rules that `apps/web` imports only `packages/contracts` and `packages/core`, and that `core` runs in Node and the browser (no `node:*`, no I/O); state that `pnpm lint` enforces the import rules and that agents cannot read `.env` files; mention the pre-commit hook in the commands section.
- **`README.md`:** the pre-commit hook, `LEFTHOOK=0`, and that CI runs on push and PR.
- **Notion roadmap:** tick the kept Track C items when done; move the deferred items to "Before client work (pre-M5)".
- **Notion AI-assisted development page:** mark which guardrails exist and which are deferred.

## Error handling

- Boundary violations fail `pnpm lint` with a message naming the rule.
- The read hook fails closed. The shell hook fails open (a crash allows the command), since its job is a prompt, not a hard guarantee; the read hook is the hard guarantee.
- A failing pre-commit step stops the commit with the tool's output. Formatting and lint fixes stay staged, so the next commit attempt includes them.

## Testing

**`pnpm test`:**

- Boundary rules: a test runs ESLint's Node API (`lintText` with a file path) against small snippets, without writing files. It asserts that these fail: `core` importing `../../db/src/schema`, `core` importing `vite`, `core` importing `node:crypto`, `web` importing `@wira/db`, `contracts` importing anything but `zod`, `api` importing `../../web/src/api`, `web` importing `drizzle-orm`. It asserts that these pass: `api` importing `@wira/db`, `web` importing `@wira/core`, a `core` test file importing `vitest`.
- Env file matching: protected and allowed paths (`.env`, `.env.local`, `apps/api/.env.test`, `.env.example`, `env.ts`, `.envrc`), and shell commands (`cat .env.local` asks, `cat .env.example` passes, `pnpm dev` passes).

**Manual checks, recorded in the plan:**

- In Cursor, ask the agent to read `.env.local` (denied) and to run `cat .env.local` (approval prompt); confirm in the Hooks output channel.
- Make a commit with a badly formatted file and a type error; confirm the format is fixed and the type error blocks the commit.
- Push the branch; confirm both CI jobs pass on GitHub.

## Risks

- **`eslint-plugin-boundaries` and ESLint 10:** the peer range allows it, but 7.x is recent. If it misbehaves, fall back to `no-restricted-imports` for externals and keep the plugin for local elements, or pin a working version.
- **Shell hook is a pattern match:** commands can read env files without naming them (globs, variables). It catches the obvious cases; the read hook and `.gitignore` remain the real protection.
- **Changed-file typecheck:** a docs-only commit does not typecheck. Changes to the shared TypeScript config and the root manifests typecheck every package. CI typechecks every push.
