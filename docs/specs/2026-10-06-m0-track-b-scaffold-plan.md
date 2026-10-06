# M0 Track B: Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local WIRA stack that boots: pnpm monorepo, infrastructure in Docker Compose, a migrated and seeded `workspaces` table, an API that resolves a fixed local `Principal` and serves the current workspace, a worker that validates its config, and a web page that shows both.

**Architecture:** Compose runs Postgres, SeaweedFS (S3) and Hatchet Lite, all bound to `127.0.0.1`. Apps run on the host with `pnpm dev`. Internal packages (`@wira/contracts`, `@wira/core`, `@wira/db`) are consumed as TypeScript source with no build step. Spec: `docs/specs/2026-10-06-m0-track-b-scaffold-design.md`.

**Tech Stack:** Node 24, pnpm 10, TypeScript 6.0, Zod 4, Fastify 5 with `@fastify/type-provider-zod`, Drizzle ORM 0.45 with postgres.js, drizzle-kit 0.31, Vite 8, React 19, TanStack Router and Query, Vitest 5, ESLint 10 with typescript-eslint, Prettier 3, AWS SDK v3 for S3.

## Global Constraints

- Every published port binds to `127.0.0.1`. The API refuses any `API_HOST` other than `127.0.0.1` or `localhost` (ADR-014).
- Never open, print or commit `.env.local`. Append to it only with the exact commands given in this plan.
- Every query function in `packages/db` takes a workspace id. Routes read `request.principal`, never a workspace id from the request.
- Request and response schemas come from `@wira/contracts`. No inline Zod schemas in routes.
- `packages/core` imports no framework code (Fastify, Hatchet, React, Drizzle). `packages/contracts` depends only on Zod.
- No image uses `latest`. Pinned images: `postgres:18.6-alpine` (WIRA), `postgres:15.18-alpine` (Hatchet), `ghcr.io/hatchet-dev/hatchet/hatchet-lite:v0.110.7`, `chrislusf/seaweedfs:4.48`.
- TypeScript is pinned to `~6.0.3`: typescript-eslint 8.71 supports `typescript >=4.8.4 <6.1.0`, so TypeScript 7 is not usable yet.
- The Zod type provider is `@fastify/type-provider-zod` (the package moved from the unscoped `fastify-type-provider-zod`; Task 8 updates the library-docs rule).
- Import style: extensionless relative imports (`moduleResolution: "Bundler"`), single quotes, Prettier `printWidth: 100`.
- Definition of done for every task: `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.

## Deviations from the spec (Task 8 updates the spec)

- Vitest uses two root projects split by tier (`unit`, `integration`) instead of one project per package. Tier is what `pnpm test` and `pnpm test:integration` select on.
- `pnpm db:migrate` runs Drizzle's programmatic migrator from a script, not `drizzle-kit migrate`, so the CLI scripts and integration tests share one code path.

## File map

```
package.json, pnpm-workspace.yaml, .nvmrc, tsconfig.base.json      root tooling (Task 1)
eslint.config.mjs, .prettierrc.json, .prettierignore, vitest.config.ts
docker-compose.yml, .env.example                                   infrastructure (Task 2)
packages/contracts/src/{auth,workspace,api}/*.ts, index.ts         shared Zod schemas (Task 1)
packages/core/src/{errors,auth/local-principal}.ts, index.ts       domain logic (Task 3)
packages/db/src/{schema,queries,scripts}/*.ts, client.ts, migrate.ts   database (Task 4)
packages/db/drizzle/                                               generated migrations (Task 4)
apps/api/src/{config,app,main,errors}.ts, auth/, modules/          API (Task 5)
apps/worker/src/{config,main}.ts, storage/s3-client.ts             worker (Task 6)
apps/web/index.html, vite.config.ts, src/{main,router}.tsx, src/api.ts, src/pages/home.tsx   web (Task 7)
README.md, AGENTS.md, apps/*/AGENTS.md, packages/db/AGENTS.md      docs (Tasks 4–8)
```

## Before starting

- [ ] Create a branch: `git checkout -b m0-track-b-scaffold`
- [ ] Confirm tools: `node -v` (v24.x), `pnpm -v` (10.x), `docker compose version` (v2 or later).

### Task 1: Root tooling and `@wira/contracts`

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `vitest.config.ts`
- Create: `packages/contracts/package.json`, `packages/contracts/tsconfig.json`, `packages/contracts/src/index.ts`, `packages/contracts/src/auth/principal.ts`, `packages/contracts/src/workspace/workspace.ts`, `packages/contracts/src/api/health.ts`, `packages/contracts/src/api/error.ts`
- Modify: `.gitignore`
- Test: `packages/contracts/src/auth/principal.test.ts`

**Interfaces:**
- Produces: root scripts `dev`, `typecheck`, `lint`, `format`, `test`, `test:integration`, `db:generate`, `db:migrate`, `db:seed`. Vitest projects `unit` (`*.test.ts`, excluding `*.int.test.ts`) and `integration` (`*.int.test.ts`).
- Produces from `@wira/contracts`: `Principal` (`{ userId: string; workspaceId: string; roles: string[] }`), `Workspace` (`{ id; name; createdAt: ISO string; updatedAt: ISO string }`), `HealthResponse` (`{ status: 'ok' }`), `ErrorResponse` (`{ statusCode: number; error: string; message: string }`). Each is a Zod schema and a type with the same name.

- [ ] **Step 1: Root `package.json`**

```json
{
  "name": "wira",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@10.26.2",
  "engines": {
    "node": ">=24 <25",
    "pnpm": ">=10 <11"
  },
  "scripts": {
    "dev": "pnpm --parallel --filter \"./apps/*\" dev",
    "typecheck": "pnpm -r typecheck",
    "lint": "eslint . && prettier --check .",
    "format": "prettier --write .",
    "test": "vitest run --project unit",
    "test:integration": "vitest run --project integration",
    "db:generate": "pnpm --filter @wira/db db:generate",
    "db:migrate": "pnpm --filter @wira/db db:migrate",
    "db:seed": "pnpm --filter @wira/db db:seed"
  },
  "devDependencies": {
    "@eslint/js": "^10.0.1",
    "@types/node": "^26.6.4",
    "eslint": "^10.12.0",
    "eslint-config-prettier": "^10.1.8",
    "eslint-plugin-react-hooks": "^7.1.1",
    "globals": "^17.13.0",
    "prettier": "^3.9.9",
    "tsx": "^4.23.15",
    "typescript": "~6.0.3",
    "typescript-eslint": "^8.71.1",
    "vite": "^8.3.2",
    "vitest": "^5.0.3"
  }
}
```

- [ ] **Step 2: Workspace, Node version, TypeScript base**

`pnpm-workspace.yaml`:

```yaml
packages:
  - apps/*
  - packages/*

onlyBuiltDependencies:
  - esbuild
```

`.nvmrc`:

```
24
```

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023"],
    "module": "Preserve",
    "moduleResolution": "Bundler",
    "moduleDetection": "force",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": []
  }
}
```

- [ ] **Step 3: Lint, format and test config**

`eslint.config.mjs`:

```js
// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/node_modules/', '**/dist/', 'packages/db/drizzle/']),
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  prettier,
);
```

`.prettierrc.json`:

```json
{
  "singleQuote": true,
  "printWidth": 100
}
```

`.prettierignore` (Prettier also skips everything in `.gitignore`):

```
pnpm-lock.yaml
packages/db/drizzle/
**/*.md
.cursor/
```

`vitest.config.ts`:

```ts
import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['{apps,packages}/*/src/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/*.int.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['{apps,packages}/*/src/**/*.int.test.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
```

Append to `.gitignore`:

```
coverage/
*.tsbuildinfo
```

- [ ] **Step 4: `@wira/contracts` package files**

`packages/contracts/package.json`:

```json
{
  "name": "@wira/contracts",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "zod": "^4.6.5"
  }
}
```

`packages/contracts/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 5: Write the failing test**

`packages/contracts/src/auth/principal.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { Principal } from './principal';

const valid = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
  roles: ['owner'],
};

describe('Principal', () => {
  it('accepts a user, a workspace and at least one role', () => {
    expect(Principal.parse(valid)).toEqual(valid);
  });

  it('rejects a workspace id that is not a uuid', () => {
    expect(Principal.safeParse({ ...valid, workspaceId: 'local' }).success).toBe(false);
  });

  it('rejects an empty role list', () => {
    expect(Principal.safeParse({ ...valid, roles: [] }).success).toBe(false);
  });
});
```

- [ ] **Step 6: Install and run the test to verify it fails**

Run: `pnpm install && pnpm test`
Expected: FAIL, cannot resolve `./principal`.

- [ ] **Step 7: Write the schemas**

`packages/contracts/src/auth/principal.ts`:

```ts
import { z } from 'zod';

export const Principal = z.object({
  userId: z.uuid(),
  workspaceId: z.uuid(),
  roles: z.array(z.string().min(1)).min(1),
});
export type Principal = z.infer<typeof Principal>;
```

`packages/contracts/src/workspace/workspace.ts`:

```ts
import { z } from 'zod';

export const Workspace = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Workspace = z.infer<typeof Workspace>;
```

`packages/contracts/src/api/health.ts`:

```ts
import { z } from 'zod';

export const HealthResponse = z.object({
  status: z.literal('ok'),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
```

`packages/contracts/src/api/error.ts`:

```ts
import { z } from 'zod';

export const ErrorResponse = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;
```

`packages/contracts/src/index.ts`:

```ts
export * from './api/error';
export * from './api/health';
export * from './auth/principal';
export * from './workspace/workspace';
```

- [ ] **Step 8: Run all checks**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: 3 tests pass in project `unit`; typecheck and lint exit 0. If Prettier reports files, run `pnpm format` and re-run.

- [ ] **Step 9: Commit**

```bash
git add package.json pnpm-lock.yaml pnpm-workspace.yaml .nvmrc tsconfig.base.json eslint.config.mjs .prettierrc.json .prettierignore vitest.config.ts .gitignore packages/contracts
git commit -m "feat: scaffold pnpm monorepo tooling and contracts package"
```

### Task 2: Docker Compose and environment template

**Files:**
- Create: `docker-compose.yml`
- Modify: `.env.example`
- Modify (append only, never open): `.env.local`

**Interfaces:**
- Produces: services `postgres` (`127.0.0.1:5432`), `seaweedfs` (`127.0.0.1:8333`, bucket `wira`), `hatchet-postgres` (not published), `hatchet-lite` (`127.0.0.1:8888` dashboard, `127.0.0.1:7077` gRPC).
- Produces environment variables used by later tasks: `DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `HATCHET_CLIENT_TOKEN`, `API_HOST`, `API_PORT`, `LOCAL_USER_ID`, `LOCAL_WORKSPACE_ID`.

- [ ] **Step 1: Write `docker-compose.yml`**

Postgres 18 images keep data under `/var/lib/postgresql/18/docker`, so the WIRA volume mounts `/var/lib/postgresql`, not `.../data`. Compose reads variables from the shell or a root `.env`; the defaults below match `.env.example`.

```yaml
name: wira

services:
  postgres:
    image: postgres:18.6-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-wira}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-wira}
      POSTGRES_DB: ${POSTGRES_DB:-wira}
    ports:
      - '127.0.0.1:${POSTGRES_PORT:-5432}:5432'
    volumes:
      - wira_postgres:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U ${POSTGRES_USER:-wira} -d ${POSTGRES_DB:-wira}']
      interval: 5s
      timeout: 5s
      retries: 10

  seaweedfs:
    image: chrislusf/seaweedfs:4.48
    restart: unless-stopped
    environment:
      AWS_ACCESS_KEY_ID: ${S3_ACCESS_KEY_ID:-wira}
      AWS_SECRET_ACCESS_KEY: ${S3_SECRET_ACCESS_KEY:-wira-local-secret}
      S3_BUCKET: ${S3_BUCKET:-wira}
    ports:
      - '127.0.0.1:8333:8333'
    volumes:
      - wira_seaweedfs:/data

  hatchet-postgres:
    image: postgres:15.18-alpine
    restart: unless-stopped
    command: postgres -c max_connections=200
    environment:
      POSTGRES_USER: hatchet
      POSTGRES_PASSWORD: hatchet
      POSTGRES_DB: hatchet
    volumes:
      - hatchet_postgres:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U hatchet -d hatchet']
      interval: 5s
      timeout: 5s
      retries: 10

  hatchet-lite:
    image: ghcr.io/hatchet-dev/hatchet/hatchet-lite:v0.110.7
    restart: unless-stopped
    depends_on:
      hatchet-postgres:
        condition: service_healthy
    ports:
      - '127.0.0.1:8888:8888'
      - '127.0.0.1:7077:7077'
    environment:
      DATABASE_URL: postgresql://hatchet:hatchet@hatchet-postgres:5432/hatchet?sslmode=disable
      SERVER_MSGQUEUE_KIND: postgres
      SERVER_AUTH_COOKIE_DOMAIN: localhost
      SERVER_AUTH_COOKIE_INSECURE: 't'
      SERVER_GRPC_BIND_ADDRESS: 0.0.0.0
      SERVER_GRPC_INSECURE: 't'
      SERVER_GRPC_BROADCAST_ADDRESS: localhost:7077
      SERVER_GRPC_PORT: '7077'
      SERVER_URL: http://localhost:8888
      SERVER_AUTH_SET_EMAIL_VERIFIED: 't'
    volumes:
      - hatchet_config:/config

volumes:
  wira_postgres:
  wira_seaweedfs:
  hatchet_postgres:
  hatchet_config:
```

- [ ] **Step 2: Replace `.env.example`**

```bash
# Copy to .env.local and fill in. Never commit .env.local.
# Values below are local-only defaults that match docker-compose.yml.

# Notion MCP integration token for this project only.
# A client project uses its own .env.local and its own integration.
NOTION_TOKEN=

# WIRA Postgres (compose service "postgres")
DATABASE_URL=postgres://wira:wira@127.0.0.1:5432/wira

# S3-compatible storage (compose service "seaweedfs")
S3_ENDPOINT=http://127.0.0.1:8333
S3_REGION=us-east-1
S3_BUCKET=wira
S3_ACCESS_KEY_ID=wira
S3_SECRET_ACCESS_KEY=wira-local-secret

# Hatchet worker token. Optional until M1; create it in the Hatchet dashboard.
HATCHET_CLIENT_TOKEN=

# API. Must stay on loopback until auth exists (ADR-014).
API_HOST=127.0.0.1
API_PORT=3001

# Fixed local identity until Better Auth (M5).
LOCAL_USER_ID=00000000-0000-4000-8000-000000000001
LOCAL_WORKSPACE_ID=00000000-0000-4000-8000-000000000002
```

- [ ] **Step 3: Append the new variables to `.env.local` without opening it**

`.env.local` currently holds only the Notion token. Append everything after the `NOTION_TOKEN=` line of `.env.example`:

```bash
awk 'found; /^NOTION_TOKEN=/ { found = 1 }' .env.example >> .env.local
git check-ignore -q .env.local && echo "ignored"
```

Expected: `ignored`.

- [ ] **Step 4: Start the stack and verify each service**

```bash
docker compose up -d
docker compose ps
```

Expected: `postgres` and `hatchet-postgres` show `healthy`; `seaweedfs` and `hatchet-lite` show `running` (Hatchet Lite can take about a minute on first start).

```bash
docker compose exec postgres pg_isready -U wira -d wira
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8333/
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8888/
docker compose port seaweedfs 8333
```

Expected: `accepting connections`; SeaweedFS answers with an HTTP status (typically `403` for an anonymous request), not a connection error; the Hatchet dashboard answers `200` or a redirect (`3xx`); the port mapping prints `127.0.0.1:8333`.

If SeaweedFS exits instead of running, check `docker compose logs seaweedfs`. If the image's default command does not start the S3 server, add `command: ['mini', '-dir=/data']` to the service and re-run `docker compose up -d`.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.yml .env.example
git commit -m "feat: add local infrastructure with Postgres, SeaweedFS and Hatchet Lite"
```

### Task 3: `@wira/core` errors and the local `Principal`

**Files:**
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/index.ts`, `packages/core/src/errors.ts`, `packages/core/src/auth/local-principal.ts`
- Test: `packages/core/src/errors.test.ts`, `packages/core/src/auth/local-principal.test.ts`

**Interfaces:**
- Consumes: `Principal` from `@wira/contracts`.
- Produces: `abstract class DomainError extends Error { readonly code: string }`; `class NotFoundError extends DomainError` with `code: 'not_found'`, `resource: string`, `id: string`, message `` `${resource} ${id} not found` ``; `createLocalPrincipal(input: { userId: string; workspaceId: string }): Principal` returning roles `['owner']`.

- [ ] **Step 1: Package files**

`packages/core/package.json`:

```json
{
  "name": "@wira/core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "@wira/contracts": "workspace:*"
  }
}
```

`packages/core/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src"]
}
```

Run: `pnpm install`

- [ ] **Step 2: Write the failing tests**

`packages/core/src/errors.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { DomainError, NotFoundError } from './errors';

describe('NotFoundError', () => {
  it('is a DomainError carrying the resource and id', () => {
    const error = new NotFoundError('Workspace', 'abc');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('not_found');
    expect(error.resource).toBe('Workspace');
    expect(error.id).toBe('abc');
    expect(error.message).toBe('Workspace abc not found');
  });
});
```

`packages/core/src/auth/local-principal.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createLocalPrincipal } from './local-principal';

const userId = '00000000-0000-4000-8000-000000000001';
const workspaceId = '00000000-0000-4000-8000-000000000002';

describe('createLocalPrincipal', () => {
  it('builds the local owner for one workspace', () => {
    expect(createLocalPrincipal({ userId, workspaceId })).toEqual({
      userId,
      workspaceId,
      roles: ['owner'],
    });
  });

  it('rejects ids that are not uuids', () => {
    expect(() => createLocalPrincipal({ userId, workspaceId: 'local' })).toThrow();
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test`
Expected: FAIL, cannot resolve `./errors` and `./local-principal`.

- [ ] **Step 4: Implement**

`packages/core/src/errors.ts`:

```ts
export abstract class DomainError extends Error {
  abstract readonly code: string;
}

export class NotFoundError extends DomainError {
  override readonly code = 'not_found';

  constructor(
    readonly resource: string,
    readonly id: string,
  ) {
    super(`${resource} ${id} not found`);
    this.name = 'NotFoundError';
  }
}
```

`packages/core/src/auth/local-principal.ts`:

```ts
import { Principal } from '@wira/contracts';

export interface LocalPrincipalInput {
  userId: string;
  workspaceId: string;
}

export function createLocalPrincipal(input: LocalPrincipalInput): Principal {
  return Principal.parse({
    userId: input.userId,
    workspaceId: input.workspaceId,
    roles: ['owner'],
  });
}
```

`packages/core/src/index.ts`:

```ts
export * from './auth/local-principal';
export * from './errors';
```

- [ ] **Step 5: Run all checks**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: all unit tests pass (6 total); typecheck and lint exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/core pnpm-lock.yaml
git commit -m "feat: add core domain errors and local principal"
```

### Task 4: `@wira/db` schema, migration, seed and queries

**Files:**
- Create: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/AGENTS.md`
- Create: `packages/db/src/index.ts`, `src/client.ts`, `src/migrate.ts`, `src/schema/index.ts`, `src/schema/workspaces.ts`, `src/queries/workspaces.ts`, `src/scripts/env.ts`, `src/scripts/migrate.ts`, `src/scripts/seed.ts` (all under `packages/db/`)
- Generate: `packages/db/drizzle/0000_*.sql`, `packages/db/drizzle/meta/*`
- Test: `packages/db/src/workspaces.int.test.ts`

**Interfaces:**
- Produces: `createDb(url: string): DbConnection` where `DbConnection = { db: Database; close(): Promise<void> }`; `type Database = PostgresJsDatabase<typeof schema>`; table `workspaces`; `type WorkspaceRow = { id: string; name: string; createdAt: Date; updatedAt: Date }`; `findWorkspaceById(db: Database, workspaceId: string): Promise<WorkspaceRow | undefined>`; `ensureWorkspace(db: Database, workspace: { id: string; name: string }): Promise<void>`; `runMigrations(db: Database): Promise<void>`.
- Produces scripts: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:seed`.

- [ ] **Step 1: Package files**

`packages/db/package.json`:

```json
{
  "name": "@wira/db",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc -p tsconfig.json",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "tsx --env-file-if-exists=../../.env.local src/scripts/migrate.ts",
    "db:seed": "tsx --env-file-if-exists=../../.env.local src/scripts/seed.ts"
  },
  "dependencies": {
    "drizzle-orm": "^0.45.3",
    "postgres": "^3.4.9",
    "zod": "^4.6.5"
  },
  "devDependencies": {
    "drizzle-kit": "^0.31.11"
  }
}
```

`packages/db/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src", "drizzle.config.ts"]
}
```

`packages/db/drizzle.config.ts` (generation only reads the schema; migrations are applied by `src/scripts/migrate.ts`):

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
});
```

Run: `pnpm install`

- [ ] **Step 2: Schema and client**

`packages/db/src/schema/workspaces.ts`:

```ts
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type WorkspaceRow = typeof workspaces.$inferSelect;
```

`packages/db/src/schema/index.ts`:

```ts
export * from './workspaces';
```

`packages/db/src/client.ts`:

```ts
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbConnection {
  db: Database;
  close: () => Promise<void>;
}

export function createDb(url: string): DbConnection {
  const client = postgres(url, { max: 10 });
  const db = drizzle({ client, schema });
  return { db, close: () => client.end() };
}
```

- [ ] **Step 3: Generate the first migration and review it**

Run: `pnpm db:generate`
Expected: a new `packages/db/drizzle/0000_<name>.sql` plus `drizzle/meta/_journal.json` and a snapshot. The SQL must be exactly one statement:

```sql
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
```

Review per `.cursor/rules/db-migrations.mdc`: creates one new table, touches no existing table, takes no locks on existing data, cannot lose data. Report this in the task summary.

- [ ] **Step 4: Write the failing integration test**

`packages/db/src/workspaces.int.test.ts`:

```ts
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client';
import { runMigrations } from './migrate';
import { ensureWorkspace, findWorkspaceById } from './queries/workspaces';
import { workspaces } from './schema/index';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const createdIds: string[] = [];

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  if (createdIds.length > 0) {
    await db.delete(workspaces).where(inArray(workspaces.id, createdIds));
  }
  await close();
});

describe('workspaces', () => {
  it('ensureWorkspace is idempotent', async () => {
    const id = randomUUID();
    createdIds.push(id);

    await ensureWorkspace(db, { id, name: 'Seeded twice' });
    await ensureWorkspace(db, { id, name: 'Seeded twice' });

    const rows = await db.select().from(workspaces).where(eq(workspaces.id, id));
    expect(rows).toHaveLength(1);
  });

  it('findWorkspaceById returns only the requested workspace', async () => {
    const first = randomUUID();
    const second = randomUUID();
    createdIds.push(first, second);
    await ensureWorkspace(db, { id: first, name: 'First' });
    await ensureWorkspace(db, { id: second, name: 'Second' });

    const found = await findWorkspaceById(db, first);

    expect(found?.id).toBe(first);
    expect(found?.name).toBe('First');
    expect(await findWorkspaceById(db, randomUUID())).toBeUndefined();
  });
});
```

- [ ] **Step 5: Run it to verify it fails**

Run: `docker compose up -d postgres && pnpm test:integration`
Expected: FAIL, cannot resolve `./migrate` and `./queries/workspaces`.

- [ ] **Step 6: Implement queries, migrator, scripts and index**

`packages/db/src/queries/workspaces.ts`:

```ts
import { eq } from 'drizzle-orm';
import type { Database } from '../client';
import { workspaces, type WorkspaceRow } from '../schema/index';

export async function findWorkspaceById(
  db: Database,
  workspaceId: string,
): Promise<WorkspaceRow | undefined> {
  const rows = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  return rows[0];
}

export async function ensureWorkspace(
  db: Database,
  workspace: { id: string; name: string },
): Promise<void> {
  await db.insert(workspaces).values(workspace).onConflictDoNothing({ target: workspaces.id });
}
```

`packages/db/src/migrate.ts`:

```ts
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import type { Database } from './client';

export const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder });
}
```

`packages/db/src/scripts/env.ts`:

```ts
import type { z } from 'zod';

export function readEnv<T extends z.ZodType>(
  schema: T,
  env: Record<string, string | undefined> = process.env,
): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return result.data;
}
```

`packages/db/src/scripts/migrate.ts`:

```ts
import { z } from 'zod';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { readEnv } from './env';

const env = readEnv(z.object({ DATABASE_URL: z.url() }));
const { db, close } = createDb(env.DATABASE_URL);

try {
  await runMigrations(db);
  console.info('Migrations applied');
} finally {
  await close();
}
```

`packages/db/src/scripts/seed.ts`:

```ts
import { z } from 'zod';
import { createDb } from '../client';
import { ensureWorkspace } from '../queries/workspaces';
import { readEnv } from './env';

const env = readEnv(z.object({ DATABASE_URL: z.url(), LOCAL_WORKSPACE_ID: z.uuid() }));
const { db, close } = createDb(env.DATABASE_URL);

try {
  await ensureWorkspace(db, { id: env.LOCAL_WORKSPACE_ID, name: 'Local workspace' });
  console.info(`Local workspace ${env.LOCAL_WORKSPACE_ID} is seeded`);
} finally {
  await close();
}
```

`packages/db/src/index.ts`:

```ts
export { createDb, type Database, type DbConnection } from './client';
export { runMigrations } from './migrate';
export * from './queries/workspaces';
export * from './schema/index';
```

- [ ] **Step 7: Run integration tests, migrate and seed**

```bash
pnpm test:integration
pnpm db:migrate
pnpm db:seed
pnpm db:seed
docker compose exec postgres psql -U wira -d wira -c "select id, name from workspaces;"
```

Expected: 2 integration tests pass; `Migrations applied`; the seed message twice; exactly one row with id `00000000-0000-4000-8000-000000000002` and name `Local workspace`.

- [ ] **Step 8: `packages/db/AGENTS.md`**

```markdown
# packages/db

Drizzle schema, migrations, seed and queries. The only package that talks to Postgres. Rules: `.cursor/rules/db-migrations.mdc`.

- Schema lives in `src/schema/`, one file per table, re-exported from `src/schema/index.ts`.
- Queries live in `src/queries/` and take `db` plus a workspace id as their first arguments.
- `pnpm db:generate` creates a migration in `drizzle/`; read and explain the SQL before committing.
- `pnpm db:migrate` and `pnpm db:seed` load the root `.env.local`. The seed is safe to run repeatedly.
- `workspaces` is the tenant root and has no `workspace_id`. Every other business table has `workspace_id uuid not null references workspaces(id)` with an index.
- Integration tests (`*.int.test.ts`) need `docker compose up -d` and run with `pnpm test:integration`.
```

- [ ] **Step 9: Run all checks and commit**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: exit 0.

```bash
git add packages/db pnpm-lock.yaml
git commit -m "feat: add db package with workspaces table, migration and seed"
```

### Task 5: `apps/api` with local auth and the workspaces module

**Files:**
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/AGENTS.md`
- Create: `apps/api/src/config.ts`, `src/app.ts`, `src/main.ts`, `src/errors.ts`, `src/auth/local-auth.ts`, `src/modules/health/routes.ts`, `src/modules/workspaces/{repo,service,routes}.ts` (all under `apps/api/`)
- Test: `apps/api/src/config.test.ts`, `apps/api/src/app.test.ts`

**Interfaces:**
- Consumes: `Principal`, `Workspace`, `HealthResponse`, `ErrorResponse` from `@wira/contracts`; `NotFoundError`, `createLocalPrincipal` from `@wira/core`; `createDb`, `findWorkspaceById`, `Database`, `WorkspaceRow` from `@wira/db`.
- Produces: `loadApiConfig(env?): ApiConfig` with keys `DATABASE_URL`, `API_HOST` (`'127.0.0.1' | 'localhost'`), `API_PORT` (number), `LOCAL_USER_ID`, `LOCAL_WORKSPACE_ID`; `buildApp(deps: { principal: Principal; workspaceRepo: WorkspaceRepo; logger?: boolean }): FastifyInstance`; `interface WorkspaceRepo { findById(workspaceId: string): Promise<WorkspaceRow | undefined> }`.
- HTTP: `GET /health` → `200 { status: 'ok' }`; `GET /workspaces/current` → `200 Workspace` or `404 ErrorResponse`.

- [ ] **Step 1: Package files**

`apps/api/package.json`:

```json
{
  "name": "@wira/api",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file-if-exists=../../.env.local src/main.ts",
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "@fastify/type-provider-zod": "^1.0.0",
    "@wira/contracts": "workspace:*",
    "@wira/core": "workspace:*",
    "@wira/db": "workspace:*",
    "fastify": "^5.12.5",
    "zod": "^4.6.5"
  }
}
```

`apps/api/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src"]
}
```

Run: `pnpm install` (pnpm installs the provider's peers `@fastify/swagger` and `openapi-types` automatically).

- [ ] **Step 2: Write the failing config tests**

`apps/api/src/config.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from './config';

const env = {
  DATABASE_URL: 'postgres://wira:wira@127.0.0.1:5432/wira',
  LOCAL_USER_ID: '00000000-0000-4000-8000-000000000001',
  LOCAL_WORKSPACE_ID: '00000000-0000-4000-8000-000000000002',
};

describe('loadApiConfig', () => {
  it('applies loopback defaults for host and port', () => {
    const config = loadApiConfig(env);

    expect(config.API_HOST).toBe('127.0.0.1');
    expect(config.API_PORT).toBe(3001);
  });

  it('refuses a host beyond loopback', () => {
    expect(() => loadApiConfig({ ...env, API_HOST: '0.0.0.0' })).toThrow(/API_HOST/);
  });

  it('names a missing variable', () => {
    const { LOCAL_WORKSPACE_ID: _omitted, ...rest } = env;

    expect(() => loadApiConfig(rest)).toThrow(/LOCAL_WORKSPACE_ID/);
  });
});
```

- [ ] **Step 3: Run to verify failure, then implement config**

Run: `pnpm test` — Expected: FAIL, cannot resolve `./config`.

`apps/api/src/config.ts`:

```ts
import { z } from 'zod';

const ApiConfigSchema = z.object({
  DATABASE_URL: z.url(),
  API_HOST: z
    .enum(['127.0.0.1', 'localhost'], {
      error: 'must be 127.0.0.1 or localhost until auth exists (ADR-014)',
    })
    .default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOCAL_USER_ID: z.uuid(),
  LOCAL_WORKSPACE_ID: z.uuid(),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export function loadApiConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const result = ApiConfigSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API config: ${issues}`);
  }
  return result.data;
}
```

Run: `pnpm test` — Expected: config tests pass.

- [ ] **Step 4: Write the failing app tests**

`apps/api/src/app.test.ts`:

```ts
import { createLocalPrincipal } from '@wira/core';
import type { WorkspaceRow } from '@wira/db';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { WorkspaceRepo } from './modules/workspaces/repo';

const userId = '00000000-0000-4000-8000-000000000001';
const workspaceId = '00000000-0000-4000-8000-000000000002';
const otherWorkspaceId = '00000000-0000-4000-8000-000000000003';
const timestamp = new Date('2026-10-06T00:00:00.000Z');

const localWorkspace: WorkspaceRow = {
  id: workspaceId,
  name: 'Local workspace',
  createdAt: timestamp,
  updatedAt: timestamp,
};
const otherWorkspace: WorkspaceRow = { ...localWorkspace, id: otherWorkspaceId, name: 'Other' };

function fakeRepo(rows: WorkspaceRow[]): WorkspaceRepo {
  return { findById: async (id) => rows.find((row) => row.id === id) };
}

function appWith(rows: WorkspaceRow[]) {
  return buildApp({
    principal: createLocalPrincipal({ userId, workspaceId }),
    workspaceRepo: fakeRepo(rows),
  });
}

let app: ReturnType<typeof appWith> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /health', () => {
  it('reports ok', async () => {
    app = appWith([]);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });
});

describe('GET /workspaces/current', () => {
  it("returns the principal's workspace", async () => {
    app = appWith([localWorkspace, otherWorkspace]);

    const response = await app.inject({ method: 'GET', url: '/workspaces/current' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: workspaceId,
      name: 'Local workspace',
      createdAt: '2026-10-06T00:00:00.000Z',
      updatedAt: '2026-10-06T00:00:00.000Z',
    });
  });

  it('ignores a workspace id supplied by the client', async () => {
    app = appWith([localWorkspace, otherWorkspace]);

    const response = await app.inject({
      method: 'GET',
      url: `/workspaces/current?workspaceId=${otherWorkspaceId}`,
    });

    expect(response.json()).toMatchObject({ id: workspaceId });
  });

  it('returns 404 when the workspace does not exist', async () => {
    app = appWith([]);

    const response = await app.inject({ method: 'GET', url: '/workspaces/current' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: `Workspace ${workspaceId} not found`,
    });
  });
});
```

Run: `pnpm test` — Expected: FAIL, cannot resolve `./app`.

- [ ] **Step 5: Implement auth, errors, modules and the composition root**

`apps/api/src/auth/local-auth.ts`:

```ts
import type { Principal } from '@wira/contracts';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal;
  }
}

export function registerLocalAuth(app: FastifyInstance, principal: Principal): void {
  app.decorateRequest('principal', null);
  app.addHook('onRequest', async (request) => {
    request.principal = principal;
  });
}
```

`apps/api/src/errors.ts`:

```ts
import { hasZodFastifySchemaValidationErrors } from '@fastify/type-provider-zod';
import type { ErrorResponse } from '@wira/contracts';
import { NotFoundError } from '@wira/core';
import type { FastifyInstance } from 'fastify';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const body: ErrorResponse = {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Request does not match the schema',
      };
      return reply.code(400).send(body);
    }

    if (error instanceof NotFoundError) {
      const body: ErrorResponse = { statusCode: 404, error: 'Not Found', message: error.message };
      return reply.code(404).send(body);
    }

    request.log.error({ err: error }, 'Unhandled error');
    const body: ErrorResponse = {
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    };
    return reply.code(500).send(body);
  });
}
```

`apps/api/src/modules/health/routes.ts`:

```ts
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { HealthResponse } from '@wira/contracts';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/health', { schema: { response: { 200: HealthResponse } } }, async () => ({
    status: 'ok' as const,
  }));
};
```

`apps/api/src/modules/workspaces/repo.ts`:

```ts
import { findWorkspaceById, type Database, type WorkspaceRow } from '@wira/db';

export interface WorkspaceRepo {
  findById(workspaceId: string): Promise<WorkspaceRow | undefined>;
}

export function createWorkspaceRepo(db: Database): WorkspaceRepo {
  return {
    findById: (workspaceId) => findWorkspaceById(db, workspaceId),
  };
}
```

`apps/api/src/modules/workspaces/service.ts`:

```ts
import type { Principal, Workspace } from '@wira/contracts';
import { NotFoundError } from '@wira/core';
import type { WorkspaceRepo } from './repo';

export interface WorkspaceService {
  getCurrent(principal: Principal): Promise<Workspace>;
}

export function createWorkspaceService(repo: WorkspaceRepo): WorkspaceService {
  return {
    async getCurrent(principal) {
      const row = await repo.findById(principal.workspaceId);
      if (!row) {
        throw new NotFoundError('Workspace', principal.workspaceId);
      }
      return {
        id: row.id,
        name: row.name,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    },
  };
}
```

`apps/api/src/modules/workspaces/routes.ts`:

```ts
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { ErrorResponse, Workspace } from '@wira/contracts';
import type { WorkspaceService } from './service';

export function workspaceRoutes(service: WorkspaceService): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/workspaces/current',
      { schema: { response: { 200: Workspace, 404: ErrorResponse } } },
      async (request) => service.getCurrent(request.principal),
    );
  };
}
```

`apps/api/src/app.ts`:

```ts
import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import type { Principal } from '@wira/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerLocalAuth } from './auth/local-auth';
import { registerErrorHandler } from './errors';
import { healthRoutes } from './modules/health/routes';
import type { WorkspaceRepo } from './modules/workspaces/repo';
import { workspaceRoutes } from './modules/workspaces/routes';
import { createWorkspaceService } from './modules/workspaces/service';

export interface AppDeps {
  principal: Principal;
  workspaceRepo: WorkspaceRepo;
  logger?: boolean;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerLocalAuth(app, deps.principal);
  registerErrorHandler(app);

  app.register(healthRoutes);
  app.register(workspaceRoutes(createWorkspaceService(deps.workspaceRepo)));

  return app;
}
```

`apps/api/src/main.ts`:

```ts
import { createLocalPrincipal } from '@wira/core';
import { createDb } from '@wira/db';
import { buildApp } from './app';
import { loadApiConfig } from './config';
import { createWorkspaceRepo } from './modules/workspaces/repo';

const config = loadApiConfig();
const { db, close } = createDb(config.DATABASE_URL);

const app = buildApp({
  principal: createLocalPrincipal({
    userId: config.LOCAL_USER_ID,
    workspaceId: config.LOCAL_WORKSPACE_ID,
  }),
  workspaceRepo: createWorkspaceRepo(db),
  logger: true,
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  await close();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

await app.listen({ host: config.API_HOST, port: config.API_PORT });
```

- [ ] **Step 6: Run the tests**

Run: `pnpm test`
Expected: all API tests pass (7 in `apps/api`).

- [ ] **Step 7: Smoke-test against the real database**

```bash
pnpm --filter @wira/api dev
```

In another terminal:

```bash
curl -s http://127.0.0.1:3001/health
curl -s http://127.0.0.1:3001/workspaces/current
lsof -nP -iTCP:3001 -sTCP:LISTEN
```

Expected: `{"status":"ok"}`; the seeded workspace JSON with name `Local workspace`; the listener address is `127.0.0.1:3001`. Stop the dev server with Ctrl+C.

- [ ] **Step 8: `apps/api/AGENTS.md`**

```markdown
# apps/api

Fastify control-plane API. Module rules: `.cursor/rules/api-modules.mdc`.

- `src/app.ts` is the composition root: it sets the Zod compilers, local auth, the error handler, and registers every module explicitly.
- `src/main.ts` loads config, creates the database connection and starts listening. Keep logic out of it.
- Each module lives in `src/modules/<name>/` as `routes.ts`, `service.ts` and `repo.ts`. Routes get `request.principal`; services throw typed errors from `@wira/core`; repos call `@wira/db`.
- Until M5, `src/auth/local-auth.ts` attaches a fixed local `Principal`. Better Auth will replace only that file.
- Config is validated in `src/config.ts`; the API refuses non-loopback hosts (ADR-014).
- Tests use `buildApp` with a fake repo and `app.inject`; no database needed.
```

- [ ] **Step 9: Run all checks and commit**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: exit 0.

```bash
git add apps/api pnpm-lock.yaml
git commit -m "feat: add API with local principal and current workspace endpoint"
```

### Task 6: `apps/worker` config, S3 client and the SeaweedFS check

**Files:**
- Create: `apps/worker/package.json`, `apps/worker/tsconfig.json`, `apps/worker/AGENTS.md`
- Create: `apps/worker/src/config.ts`, `apps/worker/src/main.ts`, `apps/worker/src/storage/s3-client.ts`
- Test: `apps/worker/src/config.test.ts`, `apps/worker/src/storage/s3.int.test.ts`

**Interfaces:**
- Produces: `loadWorkerConfig(env?): WorkerConfig` with keys `S3_ENDPOINT`, `S3_REGION` (default `us-east-1`), `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `HATCHET_CLIENT_TOKEN` (`string | undefined`; an empty value counts as unset); `createS3Client(config: WorkerConfig): S3Client`.

- [ ] **Step 1: Package files**

`apps/worker/package.json`:

```json
{
  "name": "@wira/worker",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch --env-file-if-exists=../../.env.local src/main.ts",
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.1146.0",
    "zod": "^4.6.5"
  },
  "devDependencies": {
    "@aws-sdk/lib-storage": "^3.1146.0",
    "@aws-sdk/s3-request-presigner": "^3.1146.0"
  }
}
```

`apps/worker/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src"]
}
```

Run: `pnpm install`

- [ ] **Step 2: Write the failing config tests**

`apps/worker/src/config.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config';

const env = {
  S3_ENDPOINT: 'http://127.0.0.1:8333',
  S3_BUCKET: 'wira',
  S3_ACCESS_KEY_ID: 'wira',
  S3_SECRET_ACCESS_KEY: 'wira-local-secret',
};

describe('loadWorkerConfig', () => {
  it('defaults the region and treats an empty Hatchet token as unset', () => {
    const config = loadWorkerConfig({ ...env, HATCHET_CLIENT_TOKEN: '' });

    expect(config.S3_REGION).toBe('us-east-1');
    expect(config.HATCHET_CLIENT_TOKEN).toBeUndefined();
  });

  it('names a missing variable', () => {
    const { S3_BUCKET: _omitted, ...rest } = env;

    expect(() => loadWorkerConfig(rest)).toThrow(/S3_BUCKET/);
  });
});
```

Run: `pnpm test` — Expected: FAIL, cannot resolve `./config`.

- [ ] **Step 3: Implement config, the S3 client and the entry point**

`apps/worker/src/config.ts`:

```ts
import { z } from 'zod';

const emptyAsUndefined = (value: unknown) => (value === '' ? undefined : value);

const WorkerConfigSchema = z.object({
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  HATCHET_CLIENT_TOKEN: z.preprocess(emptyAsUndefined, z.string().min(1).optional()),
});

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export function loadWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const result = WorkerConfigSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid worker config: ${issues}`);
  }
  return result.data;
}
```

`apps/worker/src/storage/s3-client.ts` (S3-compatible servers expect path-style URLs, and checksums only when the operation requires them):

```ts
import { S3Client } from '@aws-sdk/client-s3';
import type { WorkerConfig } from '../config';

export function createS3Client(config: WorkerConfig): S3Client {
  return new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
  });
}
```

`apps/worker/src/main.ts`:

```ts
import { loadWorkerConfig } from './config';

const config = loadWorkerConfig();
const hatchet = config.HATCHET_CLIENT_TOKEN ? 'token set' : 'not configured (needed from M1)';
console.info(`[worker] ready; bucket ${config.S3_BUCKET}; Hatchet ${hatchet}`);

const keepAlive = setInterval(() => {}, 60_000);

function shutdown(signal: NodeJS.Signals): void {
  console.info(`[worker] ${signal} received, shutting down`);
  clearInterval(keepAlive);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
```

Run: `pnpm test` — Expected: worker config tests pass.

- [ ] **Step 4: Write the SeaweedFS integration check**

`apps/worker/src/storage/s3.int.test.ts`:

```ts
import { randomBytes, randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { afterAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config';
import { createS3Client } from './s3-client';

const config = loadWorkerConfig();
const s3 = createS3Client(config);
const Bucket = config.S3_BUCKET;
const prefix = `integration/${randomUUID()}`;
const keys: string[] = [];

function key(name: string): string {
  const value = `${prefix}/${name}`;
  keys.push(value);
  return value;
}

afterAll(async () => {
  await Promise.all(keys.map((Key) => s3.send(new DeleteObjectCommand({ Bucket, Key }))));
  s3.destroy();
});

describe('local S3 storage', () => {
  it('uploads and downloads an object', async () => {
    const Key = key('hello.txt');
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'hello', ContentType: 'text/plain' }));

    const object = await s3.send(new GetObjectCommand({ Bucket, Key }));

    expect(await object.Body?.transformToString()).toBe('hello');
  });

  it('serves a presigned download URL', async () => {
    const Key = key('presigned.txt');
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'signed' }));

    const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 60 });
    const response = await fetch(url);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('signed');
  });

  it('completes a multipart upload', async () => {
    const Key = key('multipart.bin');
    const size = 11 * 1024 * 1024;

    await new Upload({
      client: s3,
      params: { Bucket, Key, Body: randomBytes(size) },
      partSize: 5 * 1024 * 1024,
      queueSize: 2,
    }).done();

    const head = await s3.send(new HeadObjectCommand({ Bucket, Key }));
    expect(head.ContentLength).toBe(size);
  });
});
```

- [ ] **Step 5: Run the integration tests**

Run: `docker compose up -d && pnpm test:integration`
Expected: 5 integration tests pass (2 db, 3 storage).

If a storage test fails, check `docker compose logs seaweedfs`. Fix configuration first (credentials, bucket, path-style URLs). If an S3 operation itself is unsupported, stop and report it: the spec's fallback is switching the local server to RustFS, which changes `docker-compose.yml` and this task.

- [ ] **Step 6: Smoke-test the worker**

Run: `pnpm --filter @wira/worker dev`
Expected: `[worker] ready; bucket wira; Hatchet not configured (needed from M1)`. Ctrl+C prints `[worker] SIGINT received, shutting down` and the process exits.

- [ ] **Step 7: `apps/worker/AGENTS.md`**

```markdown
# apps/worker

Worker process. From M1 it hosts the Hatchet interpreter task and node implementations. Node rules: `.cursor/rules/worker-nodes.mdc`.

- `src/config.ts` validates the worker's environment at startup. `HATCHET_CLIENT_TOKEN` is optional until M1.
- `src/storage/s3-client.ts` builds the S3 client for any S3-compatible endpoint (path-style URLs, checksums only when required). Use it for claim-check storage; never hardcode endpoints or buckets.
- `src/storage/s3.int.test.ts` checks the local S3 server (upload, download, presigned URL, multipart). Run it with `pnpm test:integration` after `docker compose up -d`.
- Only the worker calls LLMs and decrypts connection credentials.
```

- [ ] **Step 8: Run all checks and commit**

Run: `pnpm test && pnpm typecheck && pnpm lint`
Expected: exit 0.

```bash
git add apps/worker pnpm-lock.yaml
git commit -m "feat: add worker with validated config and S3 storage check"
```

### Task 7: `apps/web` status page

**Files:**
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/AGENTS.md`
- Create: `apps/web/src/main.tsx`, `apps/web/src/router.tsx`, `apps/web/src/api.ts`, `apps/web/src/pages/home.tsx`

**Interfaces:**
- Consumes: `HealthResponse`, `Workspace` from `@wira/contracts`; API routes `GET /health` and `GET /workspaces/current` through the dev proxy at `/api`.
- Produces: `fetchJson(path, schema)` in `src/api.ts`; `router` in `src/router.tsx`.

- [ ] **Step 1: Package files**

`apps/web/package.json`:

```json
{
  "name": "@wira/web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc -p tsconfig.json"
  },
  "dependencies": {
    "@tanstack/react-query": "^5.104.1",
    "@tanstack/react-router": "^1.170.41",
    "@wira/contracts": "workspace:*",
    "react": "^19.3.0",
    "react-dom": "^19.3.0",
    "zod": "^4.6.5"
  },
  "devDependencies": {
    "@types/react": "^19.3.0",
    "@types/react-dom": "^19.3.0",
    "@vitejs/plugin-react": "^6.1.2",
    "vite": "^8.3.2"
  }
}
```

`apps/web/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

`apps/web/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>WIRA</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`apps/web/vite.config.ts` (reads the API address from the root `.env.local`; variables without the `VITE_` prefix never reach the browser bundle):

```ts
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '');
  const apiTarget = `http://${env.API_HOST || '127.0.0.1'}:${env.API_PORT || '3001'}`;

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
```

Run: `pnpm install`

- [ ] **Step 2: App code**

`apps/web/src/api.ts`:

```ts
import type { z } from 'zod';

export async function fetchJson<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  const response = await fetch(`/api${path}`);
  if (!response.ok) {
    throw new Error(`GET ${path} failed with status ${response.status}`);
  }
  return schema.parse(await response.json());
}
```

`apps/web/src/pages/home.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query';
import { HealthResponse, Workspace } from '@wira/contracts';
import { fetchJson } from '../api';

export function HomePage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchJson('/health', HealthResponse),
  });
  const workspace = useQuery({
    queryKey: ['workspaces', 'current'],
    queryFn: () => fetchJson('/workspaces/current', Workspace),
  });

  return (
    <main>
      <h1>WIRA</h1>
      <section>
        <h2>API</h2>
        {health.isPending ? (
          <p>Checking…</p>
        ) : health.isError ? (
          <p role="alert">API unreachable: {health.error.message}</p>
        ) : (
          <p>API status: {health.data.status}</p>
        )}
      </section>
      <section>
        <h2>Workspace</h2>
        {workspace.isPending ? (
          <p>Loading…</p>
        ) : workspace.isError ? (
          <p role="alert">Could not load the workspace: {workspace.error.message}</p>
        ) : (
          <p>{workspace.data.name}</p>
        )}
      </section>
    </main>
  );
}
```

`apps/web/src/router.tsx`:

```tsx
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { HomePage } from './pages/home';

const rootRoute = createRootRoute({ component: () => <Outlet /> });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

export const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute]) });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
```

`apps/web/src/main.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from './router';

const queryClient = new QueryClient();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

- [ ] **Step 3: Typecheck and lint**

Run: `pnpm typecheck && pnpm lint`
Expected: exit 0.

- [ ] **Step 4: End-to-end check with all apps**

```bash
docker compose up -d
pnpm dev
```

In another terminal:

```bash
curl -s http://127.0.0.1:5173/api/health
curl -s http://127.0.0.1:5173/api/workspaces/current
lsof -nP -iTCP:5173 -sTCP:LISTEN
```

Expected: `{"status":"ok"}`; the `Local workspace` JSON; the web listener is `127.0.0.1:5173`. Open `http://127.0.0.1:5173` in the browser and confirm the page shows "API status: ok" and "Local workspace". Stop the API process and reload: the page shows the "API unreachable" alert. Stop `pnpm dev`.

- [ ] **Step 5: `apps/web/AGENTS.md`**

```markdown
# apps/web

React + Vite SPA with TanStack Router (code-based routes in `src/router.tsx`) and TanStack Query.

- The dev server proxies `/api/*` to the API (address from the root `.env.local`), so the app calls relative `/api` paths and needs no CORS.
- Parse every API response with the matching schema from `@wira/contracts` (`src/api.ts`). Never define response types by hand.
- Run state comes from the API (our database), never from Hatchet (ADR-002).
- React Flow and the graph editor arrive in M2.
```

- [ ] **Step 6: Commit**

```bash
git add apps/web pnpm-lock.yaml
git commit -m "feat: add web status page for API health and current workspace"
```

### Task 8: Docs, rules, Notion and final verification

**Files:**
- Create: `README.md`
- Modify: `AGENTS.md` (Layout note and Commands section), `.cursor/rules/library-docs.mdc` (type provider package name), `docs/specs/2026-10-06-m0-track-b-scaffold-design.md` (the two deviations listed at the top of this plan)
- Notion: Roadmap page `3efd79d3-9600-81da-87b5-eac14f3591b1`, Development guide page `3efd79d3-9600-812c-ac6d-f9ae8ce0246f`

**Interfaces:**
- Consumes: every command produced by Tasks 1–7.

- [ ] **Step 1: Write `README.md`**

````markdown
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

## Docs

- `AGENTS.md`: conventions, import rules and definition of done
- `docs/adr/`: architecture decisions
- `docs/specs/`: design specs and implementation plans
````

- [ ] **Step 2: Update `AGENTS.md`**

Replace the line `Apps and packages are created in M0 Track B. Each app gets its own `AGENTS.md` with local conventions when it appears.` with:

```markdown
`apps/api`, `apps/worker`, `apps/web` and `packages/db` each have an `AGENTS.md` with local conventions.
```

Replace the whole `## Commands` section (from `## Commands` up to, not including, `## Definition of done`) with:

````markdown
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
````

- [ ] **Step 3: Update `.cursor/rules/library-docs.mdc`**

Replace `- Fastify (and \`fastify-type-provider-zod\`)` with:

```markdown
- Fastify (and `@fastify/type-provider-zod`, formerly `fastify-type-provider-zod`)
```

- [ ] **Step 4: Update the spec for the two deviations**

In `docs/specs/2026-10-06-m0-track-b-scaffold-design.md`, replace `- **Tests:** Vitest configured at the root, one Vitest project per package and app.` with:

```markdown
- **Tests:** Vitest configured at the root with two projects: `unit` (`*.test.ts`) and `integration` (`*.int.test.ts`).
```

And replace `- First migration generated by \`drizzle-kit generate\` and reviewed.` with:

```markdown
- First migration generated by `drizzle-kit generate` and reviewed. `pnpm db:migrate` applies it with Drizzle's programmatic migrator, the same code path the integration tests use.
```

- [ ] **Step 5: Full verification from a clean database**

```bash
docker compose down -v
docker compose up -d
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration
```

Expected: every command exits 0; unit tests: 15 passing (3 contracts, 3 core, 7 api, 2 worker); integration: 5 passing (2 db, 3 storage). Then run `pnpm dev` and repeat the curl and browser checks from Task 7 Step 4.

```bash
docker compose ps --format '{{.Name}} {{.Ports}}'
```

Expected: every published port starts with `127.0.0.1:`.

- [ ] **Step 6: Commit and push**

```bash
git add README.md AGENTS.md .cursor/rules/library-docs.mdc docs/specs/2026-10-06-m0-track-b-scaffold-design.md
git commit -m "docs: add README and update agent docs for the Track B scaffold"
git push -u origin m0-track-b-scaffold
```

- [ ] **Step 7: Update Notion (repository is the source)**

Using the Notion MCP server (`API-retrieve-page-markdown`, then `API-update-page-markdown` with `update_content`), on the Roadmap page:

- Replace `- [ ] Docker Compose: Postgres, Hatchet, MinIO, api, worker, web (ports bound to \`localhost\`)` with `- [x] Docker Compose: Postgres, Hatchet Lite, SeaweedFS (S3); ports bound to \`localhost\`; apps run with \`pnpm dev\``.
- Tick `Monorepo scaffold`, `` `packages/db` ``, `Stub auth`, and Track A's `Per-app \`AGENTS.md\` files as the apps appear`.

On the Development guide page, replace the `## Local setup` checklist with the Setup section of `README.md` and a link to the repository README. Re-read both pages afterwards to confirm the edits.

- [ ] **Step 8: Finish the branch**

Use superpowers:finishing-a-development-branch to choose between merging and opening a pull request.

