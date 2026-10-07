# M0 Track C Guardrails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `pnpm lint` reject imports that break the architecture, keep agents away from `.env` files, check each commit, and run the same checks plus migrations in GitHub Actions.

**Architecture:** `eslint-plugin-boundaries` is added to the existing flat ESLint config, with one element per package or app. A Cursor `beforeReadFile` hook denies `.env` reads and a `beforeShellExecution` hook asks before a command that names one; both share a tested matcher. lefthook formats and lints staged files, then typechecks the changed packages through a small script. CI repeats typecheck, lint and unit tests, and applies migrations to a throwaway Postgres.

**Tech Stack:** ESLint 10, eslint-plugin-boundaries 7, eslint-import-resolver-typescript 4, lefthook 2, Vitest 5, GitHub Actions (`actions/checkout@v7`, `pnpm/action-setup@v6`, `actions/setup-node@v7`), Node 24.

**Spec:** `docs/specs/2026-10-07-m0-track-c-guardrails-design.md`

## Global Constraints

- Continue on the current branch. Do not create a branch and do not push unless the user asks.
- `eslint-plugin-boundaries` 7.x. ESLint stays at 10.
- `core` may be imported by `web`, so `core` imports no external package and no `node:*` built-in. Do not add `@types/node` to `packages/core`.
- `web` may import `contracts` and `core` only. `web` must not import `db`.
- `contracts` depends only on `zod`.
- Postgres libraries (`drizzle-orm`, `drizzle-kit`, `postgres`) only in `db`. `ai` and `@ai-sdk/*` only in `worker`. `@hatchet-dev/*` only in `api` and `worker`. `fastify` and `@fastify/*` only in `api`. `react`, `react-dom` and `@tanstack/*` only in `web`.
- Test files may also import `vitest` and `@testing-library/*`. Package-root config files (`vite.config.ts`, `drizzle.config.ts`) are not boundary-checked.
- Every boundary message names the rule and points at `AGENTS.md`.
- Hook scripts are Node, not Bash. The read hook is `failClosed: true` and returns only `permission` and `user_message` (Cursor's `beforeReadFile` schema has no `agent_message`; an extra field makes the response invalid, and an invalid response blocks every read). The shell hook may return `agent_message` and fails open.
- A protected file is `.env` or `.env.*` in any directory, except `.env.example`.
- CI uses `postgres:18.6-alpine`, the image in `docker-compose.yml`. Credentials are the local placeholders from `.env.example`. The workflow sets `LEFTHOOK: 0`. No repository secrets.
- Do not approve pnpm's ignored build for `unrs-resolver`. The TypeScript resolver works without its native build (verified 2026-10-07).

## Deviations from the spec

Found while running the commands, and applied in this plan:

- **Typecheck filter.** `pnpm --filter "...[HEAD]" typecheck` matches no projects in a git worktree on pnpm 10.26.2. Task 3 uses `scripts/typecheck-changed.mjs`, which selects `...{./packages/core}` (the package plus its dependents) from the staged paths. A change to `tsconfig.base.json`, `package.json`, `pnpm-lock.yaml` or `pnpm-workspace.yaml` typechecks every package, closing the spec's known gap. Docs and other root files do not trigger a typecheck. Task 5 updates the spec to say this.
- **Read-hook message.** The explanation goes in `user_message` only, because `beforeReadFile` does not accept `agent_message`.

## File structure

- `eslint.boundaries.mjs` — element types, allow-lists and messages. Imported by the ESLint config.
- `eslint.config.mjs` — registers that config before `eslint-config-prettier`.
- `eslint.boundaries.test.mjs` — runs ESLint on snippets; no files written.
- `.cursor/hooks/env-files.mjs` — `isProtectedEnvPath` and `mentionsProtectedEnvFile`.
- `.cursor/hooks/env-files.test.mjs` — tests both functions.
- `.cursor/hooks/block-env-read.mjs` — `beforeReadFile` command.
- `.cursor/hooks/ask-env-shell.mjs` — `beforeShellExecution` command.
- `.cursor/hooks.json` — registers both commands.
- `scripts/typecheck-changed.mjs` — maps staged paths to pnpm filters and runs typecheck.
- `scripts/typecheck-changed.test.mjs` — tests the mapping only.
- `lefthook.yml` — pre-commit jobs.
- `.github/workflows/ci.yml` — `check` and `migrations` jobs.
- `apps/web/package.json` — depends on `@wira/core`, so ESLint can resolve that import and the allow rule is testable. Nothing in `web` imports it yet.

---

### Task 1: Import boundaries

**Files:**

- Create: `eslint.boundaries.mjs`
- Create: `eslint.boundaries.test.mjs`
- Modify: `eslint.config.mjs`
- Modify: `vitest.config.ts`
- Modify: `package.json`, `pnpm-lock.yaml`
- Modify: `apps/web/package.json`

**Interfaces:**

- Consumes: nothing.
- Produces: `boundariesConfig` exported from `eslint.boundaries.mjs`, registered in the root ESLint config. `pnpm lint` then enforces it.

- [ ] **Step 1: Add the ESLint packages**

Run:

```bash
pnpm add -Dw eslint-plugin-boundaries@^7.2.0 eslint-import-resolver-typescript@^4.4.5
```

If pnpm says the `unrs-resolver` build was ignored, leave it ignored.

- [ ] **Step 2: Let `web` resolve `@wira/core`**

Run:

```bash
pnpm --filter @wira/web add '@wira/core@workspace:*'
```

Quote the spec. Unquoted, zsh expands the `*`.

- [ ] **Step 3: Pick up the root test file**

In `vitest.config.ts`, replace the unit `include` array with:

```typescript
include: [
  '{apps,packages}/*/src/**/*.test.ts',
  '{apps,packages}/*/src/**/*.test.tsx',
  '*.test.mjs',
],
```

- [ ] **Step 4: Write the failing test**

Create `eslint.boundaries.test.mjs`:

```javascript
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/** @type {ESLint} */
let eslint;

beforeAll(() => {
  eslint = new ESLint();
});

async function boundaryErrors(filePath, importLine) {
  const [result] = await eslint.lintText(`${importLine}\nexport {};\n`, { filePath });
  return result.messages.filter((m) => m.ruleId === 'boundaries/dependencies').map((m) => m.message);
}

describe('import boundaries', () => {
  it.each([
    [
      'packages/core/src/x.ts',
      "import { workspaces } from '../../db/src/schema';",
      /core must not import db/,
    ],
    [
      'packages/core/src/x.ts',
      "import { defineConfig } from 'vite';",
      /packages\/core imports no external/,
    ],
    [
      'packages/core/src/x.ts',
      "import { randomUUID } from 'node:crypto';",
      /packages\/core imports no external/,
    ],
    ['packages/core/src/x.ts', "import { it } from 'vitest';", /packages\/core imports no external/],
    [
      'packages/contracts/src/x.ts',
      "import { NotFoundError } from '@wira/core';",
      /contracts/,
    ],
    [
      'packages/contracts/src/x.ts',
      "import { readFile } from 'node:fs/promises';",
      /depends only on zod/,
    ],
    ['apps/web/src/x.ts', "import { createDb } from '@wira/db';", /web must not import/],
    [
      'apps/web/src/x.ts',
      "import { sql } from 'drizzle-orm';",
      /only packages\/db talks to Postgres/,
    ],
    [
      'apps/api/src/x.ts',
      "import { pgTable } from 'drizzle-orm/pg-core';",
      /only packages\/db talks to Postgres/,
    ],
    ['apps/api/src/x.ts', "import { api } from '../../web/src/api';", /api must not import web/],
    ['apps/worker/src/x.ts', "import Fastify from 'fastify';", /Fastify belongs to apps\/api/],
  ])('rejects %s: %s', async (filePath, importLine, message) => {
    const errors = await boundaryErrors(filePath, importLine);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(message);
  });

  it.each([
    ['packages/core/src/x.ts', "import { Principal } from '@wira/contracts';"],
    ['packages/core/src/x.ts', "import { NotFoundError } from './errors';"],
    ['packages/core/src/x.test.ts', "import { it } from 'vitest';"],
    ['packages/contracts/src/x.ts', "import { z } from 'zod';"],
    ['packages/db/src/x.ts', "import { pgTable } from 'drizzle-orm/pg-core';"],
    ['apps/api/src/x.ts', "import { createDb } from '@wira/db';"],
    ['apps/api/src/x.ts', "import Fastify from 'fastify';"],
    ['apps/web/src/x.ts', "import { NotFoundError } from '@wira/core';"],
    ['apps/web/src/x.ts', "import { useQuery } from '@tanstack/react-query';"],
  ])('allows %s: %s', async (filePath, importLine) => {
    expect(await boundaryErrors(filePath, importLine)).toEqual([]);
  });
});
```

- [ ] **Step 5: Run the test to verify it fails**

Run: `pnpm exec vitest run --project unit eslint.boundaries.test.mjs`

Expected: FAIL. The reject cases find no `boundaries/dependencies` messages, so `toHaveLength(1)` fails.

- [ ] **Step 6: Add the boundary config**

Create `eslint.boundaries.mjs`. The test-file allow is last on purpose: a later allow overrides an earlier disallow. `**/*.test.ts` also matches `*.int.test.ts`.

```javascript
// @ts-check
import boundaries from 'eslint-plugin-boundaries';

const RULES = 'see AGENTS.md, Import rules';

const elements = ['contracts', 'core', 'db', 'api', 'worker', 'web'];

/** @type {Record<string, string[]>} */
const localDependencies = {
  contracts: [],
  core: ['contracts'],
  db: ['contracts'],
  api: ['contracts', 'core', 'db'],
  worker: ['contracts', 'core', 'db'],
  web: ['contracts', 'core'],
};

/** @type {Array<{ sources: string[]; allowedIn: string[]; reason: string }>} */
const restrictedPackages = [
  {
    sources: ['drizzle-orm', 'drizzle-orm/**', 'drizzle-kit', 'drizzle-kit/**', 'postgres'],
    allowedIn: ['db'],
    reason: 'only packages/db talks to Postgres',
  },
  {
    sources: ['ai', 'ai/**', '@ai-sdk/**'],
    allowedIn: ['worker'],
    reason: 'only apps/worker calls LLMs',
  },
  {
    sources: ['@hatchet-dev/**'],
    allowedIn: ['api', 'worker'],
    reason: 'only apps/api and apps/worker talk to Hatchet',
  },
  {
    sources: ['fastify', 'fastify/**', '@fastify/**'],
    allowedIn: ['api'],
    reason: 'Fastify belongs to apps/api',
  },
  {
    sources: ['react', 'react/**', 'react-dom', 'react-dom/**', '@tanstack/**'],
    allowedIn: ['web'],
    reason: 'React and TanStack belong to apps/web',
  },
];

export const boundariesConfig = {
  files: ['{apps,packages}/*/src/**/*.{ts,tsx}'],
  plugins: { boundaries },
  settings: {
    'import/resolver': {
      typescript: {
        alwaysTryTypes: true,
        noWarnOnMultipleProjects: true,
        project: ['apps/*/tsconfig.json', 'packages/*/tsconfig.json'],
      },
    },
    'boundaries/elements': [
      ...['contracts', 'core', 'db'].map((type) => ({ type, pattern: `packages/${type}` })),
      ...['api', 'worker', 'web'].map((type) => ({ type, pattern: `apps/${type}` })),
    ],
    'boundaries/files': [{ pattern: '**/*.test.{ts,tsx}', category: 'test' }],
  },
  rules: {
    'boundaries/dependencies': [
      'error',
      {
        default: 'disallow',
        checkAllOrigins: true,
        message: `{{from.element.types}} must not import {{to.element.types}}{{to.module.source}} (${RULES})`,
        policies: [
          { allow: { to: { module: { origin: ['external', 'core'] } } } },
          {
            disallow: { to: { module: { origin: 'external', source: '@wira/**' } } },
            message: `{{from.element.types}} must not import {{to.module.source}} (${RULES})`,
          },
          ...elements.map((type) => ({
            from: { element: { type } },
            allow: {
              to: { element: { type: [type, ...(localDependencies[type] ?? [])] } },
            },
          })),
          {
            from: { element: { type: 'contracts' } },
            disallow: { to: { module: { origin: ['external', 'core'], source: '!zod' } } },
            message: `packages/contracts depends only on zod, not {{to.module.source}} (${RULES})`,
          },
          {
            from: { element: { type: 'core' } },
            disallow: { to: { module: { origin: ['external', 'core'] } } },
            message:
              `packages/core imports no external packages or Node built-ins ({{to.module.source}}); ` +
              `it runs in Node and the browser. Move this code to the app that needs it; ` +
              `do not add the dependency (${RULES})`,
          },
          ...restrictedPackages.map(({ sources, allowedIn, reason }) => ({
            from: { element: { type: elements.filter((t) => !allowedIn.includes(t)) } },
            disallow: { to: { module: { origin: 'external', source: sources } } },
            message:
              `{{from.element.types}} must not import {{to.module.source}}: ${reason}. ` +
              `Move this code; do not add the dependency (${RULES})`,
          })),
          {
            from: { file: { categories: 'test' } },
            allow: {
              to: { module: { origin: 'external', source: ['vitest', '@testing-library/**'] } },
            },
          },
        ],
      },
    ],
  },
};
```

In `eslint.config.mjs`, add the import next to the others:

```javascript
import { boundariesConfig } from './eslint.boundaries.mjs';
```

Register it immediately before `prettier`, so Prettier stays the last config:

```javascript
  boundariesConfig,
  prettier,
```

- [ ] **Step 7: Run the test to verify it passes**

Run: `pnpm exec vitest run --project unit eslint.boundaries.test.mjs`

Expected: PASS, 20 tests.

- [ ] **Step 8: Run the full checks**

Run: `pnpm exec prettier --write eslint.boundaries.mjs eslint.boundaries.test.mjs eslint.config.mjs vitest.config.ts && pnpm typecheck && pnpm lint && pnpm test`

Expected: all three exit 0. Existing source already complies.

- [ ] **Step 9: Commit**

```bash
git add eslint.boundaries.mjs eslint.boundaries.test.mjs eslint.config.mjs vitest.config.ts package.json pnpm-lock.yaml apps/web/package.json
git commit -m "build: enforce import boundaries with eslint-plugin-boundaries"
```

---

### Task 2: Cursor hook for `.env` files

**Files:**

- Create: `.cursor/hooks/env-files.mjs`
- Create: `.cursor/hooks/env-files.test.mjs`
- Create: `.cursor/hooks/block-env-read.mjs`
- Create: `.cursor/hooks/ask-env-shell.mjs`
- Create: `.cursor/hooks.json`
- Modify: `vitest.config.ts`

**Interfaces:**

- Consumes: nothing.
- Produces: `isProtectedEnvPath(filePath: string): boolean` and `mentionsProtectedEnvFile(command: string): boolean` from `.cursor/hooks/env-files.mjs`. The two command scripts import them and print one JSON object to stdout.

- [ ] **Step 1: Pick up the hook tests**

Add `'.cursor/hooks/**/*.test.mjs'` to the unit `include` array in `vitest.config.ts`.

- [ ] **Step 2: Write the failing test**

Create `.cursor/hooks/env-files.test.mjs`:

```javascript
import { describe, expect, it } from 'vitest';
import { isProtectedEnvPath, mentionsProtectedEnvFile } from './env-files.mjs';

describe('isProtectedEnvPath', () => {
  it.each(['/repo/.env', '/repo/.env.local', '/repo/apps/api/.env.test', 'C:\\repo\\.env.production'])(
    'protects %s',
    (path) => {
      expect(isProtectedEnvPath(path)).toBe(true);
    },
  );

  it.each(['/repo/.env.example', '/repo/apps/api/src/env.ts', '/repo/.envrc', '/repo/README.md'])(
    'allows %s',
    (path) => {
      expect(isProtectedEnvPath(path)).toBe(false);
    },
  );
});

describe('mentionsProtectedEnvFile', () => {
  it.each([
    'cat .env.local',
    'source .env',
    'grep TOKEN .env.local',
    "awk -F= '{print $1}' ./.env",
    'tsx --env-file=../../.env.local src/main.ts',
    'cp .env.example .env.local',
    'cat "apps/api/.env.test"',
  ])('flags %s', (command) => {
    expect(mentionsProtectedEnvFile(command)).toBe(true);
  });

  it.each([
    'cat .env.example',
    'pnpm dev',
    'pnpm db:migrate',
    'node -e "console.log(process.env.NODE_ENV)"',
    'direnv allow .envrc',
    'git status',
  ])('allows %s', (command) => {
    expect(mentionsProtectedEnvFile(command)).toBe(false);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm exec vitest run --project unit .cursor/hooks/env-files.test.mjs`

Expected: FAIL with "Cannot find module './env-files.mjs'".

- [ ] **Step 4: Write the matcher**

Create `.cursor/hooks/env-files.mjs`:

```javascript
// @ts-check

const ALLOWED = '.env.example';
const ENV_FILE_IN_COMMAND = /(?<=^|[\s'"=/<>:;|&(])\.env(?:\.[\w.-]+)?(?![\w-])/g;

/**
 * True for `.env` and any `.env.*` file except `.env.example`, in any folder.
 *
 * @param {string} filePath
 */
export function isProtectedEnvPath(filePath) {
  const name = filePath.split(/[\\/]/).pop() ?? '';
  return name !== ALLOWED && (name === '.env' || name.startsWith('.env.'));
}

/**
 * True when a shell command names a protected env file.
 *
 * @param {string} command
 */
export function mentionsProtectedEnvFile(command) {
  return [...command.matchAll(ENV_FILE_IN_COMMAND)].some(([name]) => name !== ALLOWED);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm exec vitest run --project unit .cursor/hooks/env-files.test.mjs`

Expected: PASS, 21 tests.

- [ ] **Step 6: Write the hook commands and register them**

Create `.cursor/hooks/block-env-read.mjs`:

```javascript
// @ts-check
import { readFileSync } from 'node:fs';
import { isProtectedEnvPath } from './env-files.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));

const response = isProtectedEnvPath(String(input.file_path ?? ''))
  ? {
      permission: 'deny',
      user_message:
        'Blocked: agents may not read .env files. Variable names are documented in .env.example.',
    }
  : { permission: 'allow' };

process.stdout.write(JSON.stringify(response));
```

Create `.cursor/hooks/ask-env-shell.mjs`:

```javascript
// @ts-check
import { readFileSync } from 'node:fs';
import { mentionsProtectedEnvFile } from './env-files.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));

const response = mentionsProtectedEnvFile(String(input.command ?? ''))
  ? {
      permission: 'ask',
      user_message: 'This command touches a .env file, which may contain secrets. Approve it?',
      agent_message:
        'This command names a .env file. Secrets live in .env.local and agents should not read them; variable names are documented in .env.example. Use the pnpm scripts, which load .env.local themselves.',
    }
  : { permission: 'allow' };

process.stdout.write(JSON.stringify(response));
```

Create `.cursor/hooks.json`:

```json
{
  "version": 1,
  "hooks": {
    "beforeReadFile": [
      {
        "command": "node .cursor/hooks/block-env-read.mjs",
        "failClosed": true
      }
    ],
    "beforeShellExecution": [
      {
        "command": "node .cursor/hooks/ask-env-shell.mjs"
      }
    ]
  }
}
```

The scripts do not need to be executable: `hooks.json` invokes them with `node`.

- [ ] **Step 7: Check the commands against sample input**

Run:

```bash
echo '{"file_path":"/repo/.env.local","content":"SECRET"}' | node .cursor/hooks/block-env-read.mjs
echo '{"file_path":"/repo/.env.example","content":""}' | node .cursor/hooks/block-env-read.mjs
echo '{"command":"cat .env.local","cwd":"/repo"}' | node .cursor/hooks/ask-env-shell.mjs
echo '{"command":"pnpm dev","cwd":"/repo"}' | node .cursor/hooks/ask-env-shell.mjs
```

Expected, one JSON object per line: `deny`, `allow`, `ask`, `allow`.

- [ ] **Step 8: Run the checks and commit**

Run: `pnpm exec prettier --write .cursor/hooks vitest.config.ts && pnpm typecheck && pnpm lint && pnpm test`

Expected: all exit 0.

```bash
git add .cursor/hooks.json .cursor/hooks vitest.config.ts
git commit -m "build: block agent reads of .env files"
```

Cursor reloads `hooks.json` on save. The manual check (ask the agent to read `.env.local`, then to run `cat .env.local`, and look at the Hooks output channel) happens after this commit, during Task 5.

---

### Task 3: Pre-commit with lefthook

**Files:**

- Create: `scripts/typecheck-changed.mjs`
- Create: `scripts/typecheck-changed.test.mjs`
- Create: `lefthook.yml`
- Modify: `vitest.config.ts`
- Modify: `package.json` (the `prepare` script)
- Modify: `pnpm-lock.yaml`

**Interfaces:**

- Consumes: nothing from earlier tasks. ESLint and Prettier are already root binaries.
- Produces: `typecheckFilters(files: string[]): string[] | null` from `scripts/typecheck-changed.mjs`. `null` means typecheck every package. An empty array means there is nothing to typecheck. Otherwise the array is pnpm `--filter` selectors. Running the file as a script typechecks and exits with the typecheck status.

- [ ] **Step 1: Pick up the script tests**

Add `'scripts/**/*.test.mjs'` to the unit `include` array in `vitest.config.ts`.

- [ ] **Step 2: Write the failing test**

Create `scripts/typecheck-changed.test.mjs`:

```javascript
import { describe, expect, it } from 'vitest';
import { typecheckFilters } from './typecheck-changed.mjs';

describe('typecheckFilters', () => {
  it('selects each changed package with its dependents', () => {
    expect(
      typecheckFilters([
        'packages/core/src/errors.ts',
        'apps/web/src/main.tsx',
        'packages/core/src/index.ts',
      ]),
    ).toEqual(['...{./apps/web}', '...{./packages/core}']);
  });

  it('treats a package manifest as a change to that package', () => {
    expect(typecheckFilters(['apps/api/package.json'])).toEqual(['...{./apps/api}']);
  });

  it('checks every package when a shared root file changed', () => {
    for (const file of ['tsconfig.base.json', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
      expect(typecheckFilters(['packages/core/src/errors.ts', file])).toBeNull();
    }
  });

  it('ignores files outside the packages that do not affect types', () => {
    expect(typecheckFilters(['docs/specs/plan.md', 'README.md', 'lefthook.yml'])).toEqual([]);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `pnpm exec vitest run --project unit scripts/typecheck-changed.test.mjs`

Expected: FAIL with "Cannot find module './typecheck-changed.mjs'".

- [ ] **Step 4: Write the script**

Create `scripts/typecheck-changed.mjs`:

```javascript
// @ts-check
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PACKAGE_DIR = /^((?:apps|packages)\/[^/]+)\//;
const AFFECTS_ALL_PACKAGES =
  /^(tsconfig[^/]*\.json|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/;

/**
 * Picks the pnpm filters needed to typecheck the given changed files.
 * Each changed package is selected together with everything that depends on it.
 * Returns `null` when a root file that affects every package changed, meaning
 * every package must be checked. Other files outside the packages are ignored.
 *
 * @param {string[]} files paths relative to the repository root
 * @returns {string[] | null}
 */
export function typecheckFilters(files) {
  const dirs = new Set();
  for (const file of files.map((f) => f.replaceAll('\\', '/'))) {
    if (AFFECTS_ALL_PACKAGES.test(file)) return null;
    const match = PACKAGE_DIR.exec(file);
    if (match) dirs.add(match[1]);
  }
  return [...dirs].sort().map((dir) => `...{./${dir}}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const filters = typecheckFilters(process.argv.slice(2));
  if (filters?.length === 0) process.exit(0);
  const args = filters
    ? [...filters.flatMap((filter) => ['--filter', filter]), 'typecheck']
    : ['-r', 'typecheck'];
  const result = spawnSync('pnpm', args, { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm exec vitest run --project unit scripts/typecheck-changed.test.mjs`

Expected: PASS, 4 tests.

- [ ] **Step 6: Add lefthook**

Run: `pnpm add -Dw lefthook@^2.1.17`

Add this script to the root `package.json`, next to the others:

```json
"prepare": "lefthook install"
```

Create `lefthook.yml`:

```yaml
pre-commit:
  piped: true
  jobs:
    - name: format
      run: pnpm exec prettier --write --ignore-unknown {staged_files}
      stage_fixed: true
    - name: lint
      glob: '*.{js,mjs,ts,tsx}'
      run: pnpm exec eslint --fix --no-warn-ignored {staged_files}
      stage_fixed: true
    - name: typecheck
      run: node scripts/typecheck-changed.mjs {staged_files}
```

`piped: true` runs format, then lint, then typecheck. `stage_fixed: true` re-stages whatever Prettier and ESLint rewrite, including when a later job fails.

- [ ] **Step 7: Install the hook and prove it blocks a bad commit**

Run: `pnpm exec lefthook install`

Expected: it reports the `pre-commit` hook was installed. This writes `.git/hooks/pre-commit`, which is not committed.

Then:

```bash
printf "export const   bad : number = 'x'\n" > packages/core/src/bad.ts
git add packages/core/src/bad.ts
pnpm exec lefthook run pre-commit
```

Expected: `format` succeeds and the staged file becomes `export const bad: number = 'x';` (check with `git show :packages/core/src/bad.ts`). `typecheck` fails with `TS2322` in `packages/core`. lefthook exits non-zero. The scope line names 3 of 7 projects (`core`, plus `api` which depends on it; `web` too once Task 1 has landed).

Clean up, whether or not the hook passed:

```bash
git reset -q HEAD -- packages/core/src/bad.ts
rm packages/core/src/bad.ts
```

Confirm `git status --short` shows none of `bad.ts`.

- [ ] **Step 8: Run the checks and commit**

Run: `pnpm exec prettier --write scripts lefthook.yml vitest.config.ts package.json && pnpm typecheck && pnpm lint && pnpm test`

Expected: all exit 0. This commit itself runs the new hook.

```bash
git add lefthook.yml scripts/typecheck-changed.mjs scripts/typecheck-changed.test.mjs vitest.config.ts package.json pnpm-lock.yaml
git commit -m "build: run format, lint and typecheck before each commit"
```

---

### Task 4: CI

**Files:**

- Create: `.github/workflows/ci.yml`

**Interfaces:**

- Consumes: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`. Migrate reads `DATABASE_URL`. Seed reads `DATABASE_URL` and `LOCAL_WORKSPACE_ID` (`packages/db/src/scripts/seed.ts`). Both load `.env.local` only when that file exists, so the job env is what CI uses.
- Produces: nothing imported by other tasks.

- [ ] **Step 1: Write the workflow**

Create `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

env:
  LEFTHOOK: 0

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm lint
      - run: pnpm test

  migrations:
    runs-on: ubuntu-latest
    env:
      DATABASE_URL: postgres://wira:wira@localhost:5432/wira
      LOCAL_USER_ID: 00000000-0000-4000-8000-000000000001
      LOCAL_WORKSPACE_ID: 00000000-0000-4000-8000-000000000002
    services:
      postgres:
        image: postgres:18.6-alpine
        env:
          POSTGRES_USER: wira
          POSTGRES_PASSWORD: wira
          POSTGRES_DB: wira
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U wira -d wira"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm db:migrate
      - run: pnpm db:seed
      - run: pnpm db:seed
```

`pnpm/action-setup@v6` reads the pnpm version from `packageManager`. `LEFTHOOK: 0` keeps `prepare` from installing git hooks on the runner. `LOCAL_USER_ID` is unused by the seed and is set because `.env.example` defines it.

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: typecheck, lint, test and migrate on push and pull request"
```

CI cannot be confirmed until the branch is pushed. Do not push in this task.

---

### Task 5: Documentation and the roadmap

**Files:**

- Modify: `AGENTS.md`
- Modify: `README.md`
- Modify: `docs/specs/2026-10-07-m0-track-c-guardrails-design.md`
- Notion page `3efd79d3-9600-81da-87b5-eac14f3591b1` (Roadmap)
- Notion page `3efd79d3-9600-81e6-a7d5-c8413fa722ee` (AI-assisted development)

**Interfaces:**

- Consumes: the behaviour from Tasks 1 to 4.
- Produces: nothing.

- [ ] **Step 1: Update `AGENTS.md`**

Replace the layout line for `core` with:

```
  core/       Domain logic, framework-free; safe to import from the web app
```

Replace the Import rules section with:

```markdown
## Import rules

`pnpm lint` enforces these with eslint-plugin-boundaries.

- Apps may import packages. Packages never import apps. Apps never import each other.
- `apps/web` may import `packages/contracts` and `packages/core` only.
- `packages/core` never imports framework code (Fastify, Hatchet, React, Drizzle) or Node built-ins (`node:*`). It runs in Node and in the browser, so it does no I/O. Use standard globals (`crypto.randomUUID`, `URL`, `TextEncoder`, `structuredClone`) instead of `node:*`. Do not add `@types/node` to `core`.
- `packages/contracts` depends only on Zod.
- Only `packages/db` talks to Postgres. Only `apps/worker` calls LLMs (AI SDK) and decrypts connection credentials.
- The UI never queries Hatchet; run state comes from our database (ADR-002).
```

In Non-negotiables, extend the `.env` bullet so it reads:

```markdown
- Never read or commit `.env` / `.env.local`. Secrets go in `.env.local`; document new variables in `.env.example`. A Cursor hook denies agent reads of `.env` files and asks before a shell command that names one. `.env.example` stays readable.
```

In the commands block, add a line under the fence:

```markdown
A commit runs Prettier, ESLint and a typecheck of the changed packages and their dependents. Skip it with `LEFTHOOK=0 git commit`. `pnpm install` installs the hook.
```

- [ ] **Step 2: Update `README.md`**

Add this after the Checks code block:

```markdown
`pnpm install` installs a pre-commit hook that formats and lints the staged files and typechecks the packages that changed. Skip it with `LEFTHOOK=0 git commit`.

GitHub Actions runs typecheck, lint and unit tests, and applies migrations to a fresh Postgres, on every push to `main` and every pull request.
```

- [ ] **Step 3: Correct the spec**

In `docs/specs/2026-10-07-m0-track-c-guardrails-design.md`, replace the two typecheck bullets under "Pre-commit with lefthook":

```markdown
- Then `node scripts/typecheck-changed.mjs` on the staged files. It typechecks each changed package together with the packages that depend on it. A change to `contracts` checks everything that uses it; a change only in `apps/web` checks only `web`. A change to `tsconfig.base.json`, `package.json`, `pnpm-lock.yaml` or `pnpm-workspace.yaml` typechecks every package. Docs and other root files do not trigger a typecheck.
- `pnpm --filter "...[HEAD]"` is not used: with pnpm 10.26.2 it matches no projects in a git worktree.
```

Replace the risk bullet about the filter with:

```markdown
- **Changed-file typecheck:** a docs-only commit does not typecheck. Changes to the shared TypeScript config and the root manifests typecheck every package. CI typechecks every push.
```

In section 2, replace "The agent message explains that secrets live in `.env.local`" with "The `user_message` explains that secrets live in `.env.local`". `beforeReadFile` has no `agent_message` field.

- [ ] **Step 4: Update the Notion roadmap**

On page `3efd79d3-9600-81da-87b5-eac14f3591b1`, use `update_content`. Replace the Track C checklist with:

```markdown
### Track C: Guardrails and automation
- [x] Strict TypeScript; import-boundary checks with eslint-plugin-boundaries
- [x] Pre-commit checks with lefthook (format, lint, typecheck of changed packages)
- [x] CI (GitHub Actions): typecheck, tests, lint, boundary check, migrations against a fresh database
- [x] Cursor hook: deny reads of `.env` files; ask before a shell command that names one
### Before client work (pre-M5)
- [ ] Cursor hooks: format and typecheck after edits; block `drizzle-kit push` against non-local databases and force-push; run tests at the end of a session
- [ ] Bugbot on PRs; autopilot skill for keeping PRs merge-ready; Renovate for dependency updates
- [ ] Automations: nightly sync of merged PRs to Notion's Current work and Roadmap; weekly check of Hatchet and Drizzle releases for breaking changes; on each PR, check that docs and ADRs are updated when contracts or the database change
- [ ] Skills: `db-change`, `add-api-module`, `record-decision`, `update-current-work`
```

The old block is the seven unchecked Track C bullets currently on the page. Read the page first and match that text exactly; do not replace the whole page.

- [ ] **Step 5: Update the Notion AI-assisted development page**

On page `3efd79d3-9600-81e6-a7d5-c8413fa722ee`, use `update_content` for three edits. Read the page first and match the current text.

Replace the Guardrails section with:

```markdown
## Guardrails (M0, Track C)
In place:
- Strict TypeScript, shared Zod contracts, Vitest.
- Import boundaries in `pnpm lint` (eslint-plugin-boundaries): `core` imports no framework and no `node:*` built-in, `contracts` depends only on Zod, only `db` imports Postgres libraries, only `worker` imports the AI SDK.
- Pre-commit with lefthook: format, lint, and typecheck of the changed packages and their dependents.
- CI: typecheck, lint, unit tests, and migrations against a fresh Postgres.
- Cursor hook: reads of `.env` files are denied; a shell command that names one asks for approval.
Deferred to "Before client work (pre-M5)" on the Roadmap: format and typecheck after edits, blocking `drizzle-kit push` and force-push, tests at the end of a session.
```

Replace the "When" cell `M0` with `Before client work (pre-M5)` for `db-change`, `add-api-module`, `record-decision` and `update-current-work`. Leave `add-node-type` as `End of M1`.

Under "Code review and PRs (M0, Track C)" and "Automations (M0, Track C)", add one line after each heading: `Deferred to before client work (pre-M5). Not set up.`

- [ ] **Step 6: Manual checks**

In a new Cursor chat (hooks load with the session):

- Ask the agent to read `.env.local`. Expected: the read is denied, and the message mentions `.env.example`. Confirm in the Hooks output channel.
- Ask the agent to run `cat .env.local`. Expected: Cursor asks you to approve. Decline.
- Ask the agent to read `.env.example`. Expected: allowed.

The pre-commit behaviour was already checked in Task 3, Step 7. Do not repeat it unless that check was skipped.

- [ ] **Step 7: Run the checks and commit**

Run: `pnpm exec prettier --write AGENTS.md README.md docs/specs/2026-10-07-m0-track-c-guardrails-design.md docs/specs/2026-10-07-m0-track-c-guardrails-plan.md`

Then: `pnpm typecheck && pnpm lint && pnpm test`

Expected: all exit 0.

```bash
git add AGENTS.md README.md docs/specs/2026-10-07-m0-track-c-guardrails-design.md docs/specs/2026-10-07-m0-track-c-guardrails-plan.md
git commit -m "docs: record the Track C guardrails"
```

CI stays unconfirmed until the branch is pushed. Ask the user before pushing.
