# WIRA

Self-hostable visual workflow automation builder: workflows are drawn as graphs, stored as immutable versions in Postgres, and executed by a Hatchet worker. Large payloads go to S3-compatible storage.

> Local only until M5: there is no authentication. Services bind to `127.0.0.1`; never expose them or load real client data.

## Prerequisites

- Node 24 (`.nvmrc`) and pnpm 10
- A current Docker Desktop (Compose v2)

## Setup

```bash
pnpm install
cp .env.example .env.local        # local defaults work as-is
docker compose up -d              # Postgres, SeaweedFS (S3), Hatchet Lite
pnpm db:migrate
pnpm db:seed
pnpm dev                          # API, worker and web in watch mode
```

Open http://127.0.0.1:5173. The page shows the API status and the local workspace.

| Service | Address |
| --- | --- |
| Web | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3001 |
| Postgres | 127.0.0.1:5432 |
| S3 (SeaweedFS) | http://127.0.0.1:8333 |
| Hatchet dashboard | http://127.0.0.1:8888 |

Compose uses the defaults in `docker-compose.yml`, which match `.env.example`. If you change credentials in `.env.local`, start Compose with `docker compose --env-file .env.local up -d`.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test                 # unit tests, no Docker needed
pnpm test:integration     # needs docker compose up -d
```

`pnpm install` installs a pre-commit hook that formats and lints the staged files and typechecks the packages that changed. Skip it with `LEFTHOOK=0 git commit`.

GitHub Actions runs typecheck, lint and unit tests, and applies migrations to a fresh Postgres, on every push to `main` and every pull request.

## Docs

- `AGENTS.md`: conventions, import rules and definition of done
- `docs/adr/`: architecture decisions
- `docs/specs/`: design specs and implementation plans
- `docs/findings/`: notes on bugs and behaviour we have traced
