import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/** @type {ESLint} */
let eslint;

// The first lint builds the type-aware program for the whole repo, which can take longer than
// a test's default 5 s timeout on a busy machine. Pay that cost here, with its own timeout.
beforeAll(async () => {
  eslint = new ESLint();
  await eslint.lintText('export {};\n', { filePath: 'packages/core/src/warmup.ts' });
}, 60_000);

async function boundaryErrors(filePath, importLine) {
  const [result] = await eslint.lintText(`${importLine}\nexport {};\n`, { filePath });
  return result.messages
    .filter((m) => m.ruleId === 'boundaries/dependencies')
    .map((m) => m.message);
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
    [
      'packages/core/src/x.ts',
      "import { it } from 'vitest';",
      /packages\/core imports no external/,
    ],
    ['packages/contracts/src/x.ts', "import { NotFoundError } from '@wira/core';", /contracts/],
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
