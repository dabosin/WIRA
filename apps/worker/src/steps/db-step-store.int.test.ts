import { randomUUID } from 'node:crypto';
import type { WorkflowGraph } from '@wira/contracts';
import {
  createDb,
  ensureWorkspace,
  insertRun,
  insertWorkflow,
  listRunEvents,
  listSteps,
  publishDraft,
  runMigrations,
} from '@wira/db';
import { deleteWorkspaces } from '@wira/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbStepStore } from './db-step-store';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const workspaceIds: string[] = [];

const graph: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

async function newRun(): Promise<{ workspaceId: string; runId: string }> {
  const workspaceId = randomUUID();
  workspaceIds.push(workspaceId);
  await ensureWorkspace(db, { id: workspaceId, name: 'Step store test' });
  const workflow = await insertWorkflow(db, workspaceId, {
    name: 'Step store',
    draftGraph: graph,
    draftLayout: { positions: {} },
  });
  const version = await publishDraft(db, workspaceId, workflow.id, {
    graph,
    layout: { positions: {} },
  });
  const run = await insertRun(db, workspaceId, {
    workflowVersionId: version!.id,
    triggerPayload: {},
  });
  return { workspaceId, runId: run.id };
}

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  await deleteWorkspaces(db, workspaceIds);
  await close();
});

describe('db step store', () => {
  it('finishes a step that another store instance started', async () => {
    const { workspaceId, runId } = await newRun();
    const node = { id: 'wait', type: 'delay', typeVersion: 1, parameters: {} };

    const { stepId } = await createDbStepStore(db).startStep({
      workspaceId,
      runId,
      node,
      inputs: {},
      triggerPayload: {},
      carried: [],
    });
    await createDbStepStore(db).succeedStep({ workspaceId, runId, nodeId: 'wait', stepId }, {});

    const [step] = await listSteps(db, workspaceId, runId);
    expect(step).toMatchObject({ id: stepId, status: 'succeeded', output: {} });
    const events = await listRunEvents(db, workspaceId, runId, 0);
    expect(events.map((event) => event.type)).toEqual(['step.started', 'step.succeeded']);
    expect(events[1]?.payload).toMatchObject({ stepId, nodeId: 'wait' });
  });

  it('records a skipped node once, with one event', async () => {
    const { workspaceId, runId } = await newRun();
    const store = createDbStepStore(db);
    const node = { id: 'contact', type: 'transform', typeVersion: 1, parameters: {} };

    await store.skipStep({ workspaceId, runId, node });
    await store.skipStep({ workspaceId, runId, node });

    const stored = await listSteps(db, workspaceId, runId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ nodeId: 'contact', status: 'skipped' });
    const events = await listRunEvents(db, workspaceId, runId, 0);
    expect(events.map((event) => event.type)).toEqual(['step.skipped']);
    expect(events[0]?.payload).toMatchObject({ nodeId: 'contact', stepId: stored[0]?.id });
  });
});
