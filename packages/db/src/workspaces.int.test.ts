import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client';
import { runMigrations } from './migrate';
import { ensureWorkspace, findWorkspaceById } from './queries/workspaces';
import { workspaces } from './schema/index';
import { seedLocalWorkspace } from './scripts/seed-local-workspace';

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

  it('seedLocalWorkspace inserts one Local workspace and is safe to repeat', async () => {
    const id = randomUUID();
    createdIds.push(id);

    await seedLocalWorkspace(db, id);
    await seedLocalWorkspace(db, id);

    const rows = await db.select().from(workspaces).where(eq(workspaces.id, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('Local workspace');
  });
});
