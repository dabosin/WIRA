# apps/api

Fastify control-plane API. Module rules: `.cursor/rules/api-modules.mdc`.

- `src/app.ts` is the composition root: it sets the Zod compilers, local auth, the error handler, and registers every module explicitly.
- `src/main.ts` loads config, creates the database connection and starts listening. Keep logic out of it.
- Each module lives in `src/modules/<name>/` as `routes.ts`, `service.ts` and `repo.ts`. Routes get `request.principal`; services throw typed errors from `@wira/core`; repos call `@wira/db`.
- Workflow CRUD, drafts and publish live in `src/modules/workflows/`; run start, status, events and the per-workflow run list (`GET /workflows/:id/runs`, keyset cursor, newest first) live in `src/modules/runs/`. Starting a run goes through `RunLauncher` in `src/hatchet/launcher.ts` (Hatchet is launch-only). The API never reads run state from Hatchet; runs, steps and events come from Postgres via `@wira/db`.
- Test runs live in the runs module (`POST /workflows/:id/test-runs`): validate the draft, freeze it with `freezeTestSnapshot` (a `workflow_versions` row with `kind = 'test'`), then launch it like a published version. Production triggers only run published versions.
- Until M5, `src/auth/local-auth.ts` attaches a fixed local `Principal`. Better Auth will replace only that file.
- Config is validated in `src/config.ts`; the API refuses non-loopback hosts (ADR-014).
- Tests use `buildApp` with a fake repo and `app.inject`; no database needed.
