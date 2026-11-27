import { randomUUID } from 'node:crypto';
import type { WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { insertRun, listRunsForWorkflow, type RunListCursor } from './runs';
import { insertWorkflow, publishDraft } from './workflows';
import { ensureWorkspace } from './workspaces';
import { deleteWorkspaces } from '../testing';

const trigger: WorkflowNode = {
  id: 'trigger',
  type: 'manual-trigger',
  typeVersion: 1,
  parameters: {},
};

const name: WorkflowNode = {
  id: 'name',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/trigger/firstName', last: '/trigger/lastName' } },
};

const contact: WorkflowNode = {
  id: 'contact',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { email: '/trigger/email' } },
};

const merge: WorkflowNode = {
  id: 'merge',
  type: 'merge',
  typeVersion: 1,
  parameters: {},
};

const join: WorkflowNode = {
  id: 'join',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/name/first', email: '/contact/email' } },
};

const fanOutJoin: WorkflowGraph = {
  formatVersion: 1,
  nodes: [trigger, name, contact, merge, join],
  edges: [
    { id: 'e1', source: 'trigger', target: 'name' },
    { id: 'e2', source: 'trigger', target: 'contact' },
    { id: 'e3', source: 'name', target: 'merge' },
    { id: 'e4', source: 'contact', target: 'merge' },
    { id: 'e5', source: 'merge', target: 'join' },
  ],
};

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const createdIds: string[] = [];

async function workspace(): Promise<string> {
  const id = randomUUID();
  createdIds.push(id);
  await ensureWorkspace(db, { id, name: 'Test workspace' });
  return id;
}

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await deleteWorkspaces(db, createdIds);
  await close();
});

describe('listRunsForWorkflow', () => {
  async function seed(workspaceId: string, runCount: number) {
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Runs',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });
    const ids: string[] = [];
    for (let index = 0; index < runCount; index += 1) {
      const run = await insertRun(db, workspaceId, {
        workflowVersionId: version!.id,
        triggerPayload: { index },
      });
      ids.push(run.id);
    }
    return { workflow, version: version!, ids };
  }

  it('lists newest first and walks every page without gaps or repeats', async () => {
    const workspaceId = await workspace();
    const { workflow, ids } = await seed(workspaceId, 5);

    const seen: string[] = [];
    let before: RunListCursor | undefined;
    for (let page = 0; page < 5; page += 1) {
      const rows = await listRunsForWorkflow(db, workspaceId, workflow.id, {
        limit: 2,
        ...(before ? { before } : {}),
      });
      seen.push(...rows.map((row) => row.id));
      const last = rows.at(-1);
      if (rows.length < 2 || !last) break;
      before = { createdAt: last.createdAt, id: last.id };
    }

    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen).toEqual([...ids].reverse());
  });

  it('reports the version and leaves out the trigger payload', async () => {
    const workspaceId = await workspace();
    const { workflow, version } = await seed(workspaceId, 1);
    const [row] = await listRunsForWorkflow(db, workspaceId, workflow.id, { limit: 10 });
    expect(row).toMatchObject({
      workflowVersionId: version.id,
      versionKind: 'published',
      version: 1,
      status: 'queued',
    });
    expect(row).not.toHaveProperty('triggerPayload');
  });

  it('never returns runs of another workspace or workflow', async () => {
    const mine = await workspace();
    const theirs = await workspace();
    const first = await seed(mine, 1);
    const second = await seed(mine, 1);
    const foreign = await seed(theirs, 1);

    const rows = await listRunsForWorkflow(db, mine, first.workflow.id, { limit: 10 });
    expect(rows.map((row) => row.id)).toEqual(first.ids);
    expect(await listRunsForWorkflow(db, theirs, first.workflow.id, { limit: 10 })).toEqual([]);
    expect(rows.map((row) => row.id)).not.toContain(second.ids[0]);
    expect(rows.map((row) => row.id)).not.toContain(foreign.ids[0]);
  });
});
