import { randomUUID } from 'node:crypto';
import type { JsonObject, WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { appendRunEvent, insertRun, insertSkippedStep, listRunEvents, listSteps } from './runs';
import { findWorkflow, insertWorkflow, publishDraft, saveDraft } from './workflows';
import { ensureWorkspace } from './workspaces';
import { runEvents, runs, steps, workflowVersions, workflows, workspaces } from '../schema/index';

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

const fanOutJoinPayload: JsonObject = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
};

const emptyGraph: WorkflowGraph = {
  formatVersion: 1,
  nodes: [],
  edges: [],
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
  if (createdIds.length > 0) {
    await db.delete(runEvents).where(inArray(runEvents.workspaceId, createdIds));
    await db.delete(steps).where(inArray(steps.workspaceId, createdIds));
    await db.delete(runs).where(inArray(runs.workspaceId, createdIds));
    await db.delete(workflowVersions).where(inArray(workflowVersions.workspaceId, createdIds));
    await db.delete(workflows).where(inArray(workflows.workspaceId, createdIds));
    await db.delete(workspaces).where(inArray(workspaces.id, createdIds));
  }
  await close();
});

describe('engine queries', () => {
  it('gives concurrent publishes two version numbers', async () => {
    const workspaceId = await workspace();
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Concurrent',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });

    const published = await Promise.all([
      publishDraft(db, workspaceId, workflow.id, {
        graph: fanOutJoin,
        layout: { positions: {} },
      }),
      publishDraft(db, workspaceId, workflow.id, {
        graph: fanOutJoin,
        layout: { positions: {} },
      }),
    ]);

    expect(published.map((row) => row?.version).sort()).toEqual([1, 2]);
  });

  it('numbers concurrent events without gaps', async () => {
    const workspaceId = await workspace();
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Events',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });
    const run = await insertRun(db, workspaceId, {
      workflowVersionId: version!.id,
      triggerPayload: fanOutJoinPayload,
    });

    await Promise.all(
      Array.from({ length: 10 }, () =>
        appendRunEvent(db, workspaceId, {
          runId: run.id,
          stepId: null,
          payload: {
            type: 'run.started',
            runId: run.id,
            occurredAt: '2026-10-08T00:00:00.000Z',
          },
        }),
      ),
    );

    const events = await listRunEvents(db, workspaceId, run.id, 0);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('publishes the graph argument, not a later draft', async () => {
    const workspaceId = await workspace();
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Validated snapshot',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    await saveDraft(db, workspaceId, workflow.id, {
      graph: emptyGraph,
      layout: { positions: {} },
      baseRevision: 0,
    });

    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });

    expect(version?.graph).toEqual(fanOutJoin);
    const stored = await findWorkflow(db, workspaceId, workflow.id);
    expect(stored?.draftGraph).toEqual(emptyGraph);
  });

  it('scopes findWorkflow by workspace and saveDraft replaces the draft', async () => {
    const firstWorkspaceId = await workspace();
    const secondWorkspaceId = await workspace();
    const workflow = await insertWorkflow(db, firstWorkspaceId, {
      name: 'Scoped',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });

    expect(await findWorkflow(db, secondWorkspaceId, workflow.id)).toBeUndefined();

    const updated = await saveDraft(db, firstWorkspaceId, workflow.id, {
      graph: emptyGraph,
      layout: { positions: {} },
      baseRevision: 0,
    });
    expect(updated?.draftGraph).toEqual(emptyGraph);

    const found = await findWorkflow(db, firstWorkspaceId, workflow.id);
    expect(found?.draftGraph).toEqual(emptyGraph);
  });

  it('inserts a skipped step once', async () => {
    const workspaceId = await workspace();
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Skipped',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });
    const run = await insertRun(db, workspaceId, {
      workflowVersionId: version!.id,
      triggerPayload: fanOutJoinPayload,
    });
    const step = { runId: run.id, nodeId: 'contact', nodeType: 'transform', nodeTypeVersion: 1 };

    const first = await insertSkippedStep(db, workspaceId, step);
    const second = await insertSkippedStep(db, workspaceId, step);

    expect(first).toMatchObject({ status: 'skipped', attempt: 1, input: null, startedAt: null });
    expect(first?.finishedAt).toBeInstanceOf(Date);
    expect(second).toBeUndefined();
    expect(await listSteps(db, workspaceId, run.id)).toHaveLength(1);
  });
});
