import { randomUUID } from 'node:crypto';
import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { runs, workflowVersions, workflows, workspaces } from '../schema/index';
import {
  findWorkflow,
  freezeTestSnapshot,
  insertWorkflow,
  listVersions,
  listWorkflows,
  patchDraftLayout,
  publishDraft,
  saveDraft,
} from './workflows';
import { ensureWorkspace } from './workspaces';

const triggerOnly: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

const withTransform: WorkflowGraph = {
  formatVersion: 1,
  nodes: [
    ...triggerOnly.nodes,
    { id: 'shape', type: 'transform', typeVersion: 1, parameters: { fields: { a: '/trigger/a' } } },
  ],
  edges: [{ id: 'e1', source: 'trigger', target: 'shape' }],
};

const layout: WorkflowLayout = { positions: { trigger: { x: 0, y: 0 } } };

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const createdIds: string[] = [];

async function workflow(graph: WorkflowGraph = triggerOnly) {
  const workspaceId = randomUUID();
  createdIds.push(workspaceId);
  await ensureWorkspace(db, { id: workspaceId, name: 'Test workspace' });
  const row = await insertWorkflow(db, workspaceId, {
    name: 'Test',
    draftGraph: graph,
    draftLayout: layout,
  });
  return { workspaceId, row };
}

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  if (createdIds.length > 0) {
    await db.delete(runs).where(inArray(runs.workspaceId, createdIds));
    await db.delete(workflowVersions).where(inArray(workflowVersions.workspaceId, createdIds));
    await db.delete(workflows).where(inArray(workflows.workspaceId, createdIds));
    await db.delete(workspaces).where(inArray(workspaces.id, createdIds));
  }
  await close();
});

describe('workflow drafts', () => {
  it('creates a workflow at revision 0 with unpublished changes', async () => {
    const { row } = await workflow(withTransform);
    expect(row).toMatchObject({
      draftRevision: 0,
      draftLayout: layout,
      hasUnpublishedChanges: true,
    });
  });

  it('saves with the current revision and increments it', async () => {
    const { workspaceId, row } = await workflow();
    const saved = await saveDraft(db, workspaceId, row.id, {
      graph: withTransform,
      layout,
      baseRevision: 0,
    });
    expect(saved).toMatchObject({ draftRevision: 1, draftGraph: withTransform });
  });

  it('ignores a save against a stale revision', async () => {
    const { workspaceId, row } = await workflow();
    await saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 });

    const stale = await saveDraft(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout,
      baseRevision: 0,
    });

    expect(stale).toBeUndefined();
    expect((await findWorkflow(db, workspaceId, row.id))?.draftGraph).toEqual(withTransform);
  });

  it('merges layout patches, drops unknown ids and leaves revision and updatedAt alone', async () => {
    const { workspaceId, row } = await workflow(withTransform);

    const matched = await patchDraftLayout(db, workspaceId, row.id, {
      shape: { x: 324, y: 0 },
      ghost: { x: 1, y: 1 },
    });

    expect(matched).toBe(true);
    const found = await findWorkflow(db, workspaceId, row.id);
    expect(found?.draftLayout).toEqual({
      positions: { trigger: { x: 0, y: 0 }, shape: { x: 324, y: 0 } },
    });
    expect(found?.draftRevision).toBe(0);
    expect(found?.updatedAt).toEqual(row.updatedAt);
  });

  it('reports a layout patch for a missing workflow', async () => {
    const { workspaceId } = await workflow();
    expect(await patchDraftLayout(db, workspaceId, randomUUID(), {})).toBe(false);
  });

  it('tracks unpublished changes against the latest published graph only', async () => {
    const { workspaceId, row } = await workflow();
    const state = async () => (await findWorkflow(db, workspaceId, row.id))?.hasUnpublishedChanges;

    await publishDraft(db, workspaceId, row.id, { graph: triggerOnly, layout });
    expect(await state()).toBe(false);

    await patchDraftLayout(db, workspaceId, row.id, { trigger: { x: 48, y: 0 } });
    expect(await state()).toBe(false);

    await saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 });
    expect(await state()).toBe(true);

    await publishDraft(db, workspaceId, row.id, { graph: withTransform, layout });
    expect(await state()).toBe(false);
    const [listed] = await listWorkflows(db, workspaceId);
    expect(listed).toMatchObject({ hasUnpublishedChanges: false });
  });

  it('overwrites an existing position and keeps the others', async () => {
    const { workspaceId, row } = await workflow(withTransform);
    await patchDraftLayout(db, workspaceId, row.id, { shape: { x: 324, y: 0 } });

    await patchDraftLayout(db, workspaceId, row.id, { trigger: { x: 48, y: 24 } });

    expect((await findWorkflow(db, workspaceId, row.id))?.draftLayout).toEqual({
      positions: { trigger: { x: 48, y: 24 }, shape: { x: 324, y: 0 } },
    });
  });

  it('lets exactly one of two concurrent saves with the same base revision win', async () => {
    const { workspaceId, row } = await workflow();
    const results = await Promise.all([
      saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 }),
      saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 }),
    ]);

    expect(results.filter((result) => result !== undefined)).toHaveLength(1);
    expect(results.filter((result) => result === undefined)).toHaveLength(1);
    expect((await findWorkflow(db, workspaceId, row.id))?.draftRevision).toBe(1);
  });

  it('does not touch a workflow through another workspace', async () => {
    const { workspaceId, row } = await workflow();
    const otherId = randomUUID();
    createdIds.push(otherId);
    await ensureWorkspace(db, { id: otherId, name: 'Other workspace' });
    await publishDraft(db, workspaceId, row.id, { graph: triggerOnly, layout });
    const before = await findWorkflow(db, workspaceId, row.id);

    expect(
      await saveDraft(db, otherId, row.id, { graph: withTransform, layout, baseRevision: 0 }),
    ).toBeUndefined();
    expect(await patchDraftLayout(db, otherId, row.id, { trigger: { x: 9, y: 9 } })).toBe(false);
    expect(await findWorkflow(db, otherId, row.id)).toBeUndefined();
    expect(await listVersions(db, otherId, row.id)).toEqual([]);
    expect(
      await publishDraft(db, otherId, row.id, { graph: withTransform, layout }),
    ).toBeUndefined();

    expect(await findWorkflow(db, workspaceId, row.id)).toEqual(before);
    expect(await listVersions(db, workspaceId, row.id)).toHaveLength(1);
  });

  it('copies the layout into a published version', async () => {
    const { workspaceId, row } = await workflow();
    const version = await publishDraft(db, workspaceId, row.id, { graph: triggerOnly, layout });
    expect(version).toMatchObject({ kind: 'published', version: 1, layout });
    expect((await listVersions(db, workspaceId, row.id)).map((item) => item.version)).toEqual([1]);
  });
});

describe('test snapshots', () => {
  const moved: WorkflowLayout = { positions: { trigger: { x: 96, y: 48 } } };

  it('freezes the draft without a version number', async () => {
    const { workspaceId, row } = await workflow();

    const snapshot = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout,
    });

    expect(snapshot).toMatchObject({
      kind: 'test',
      version: null,
      publishedAt: null,
      graph: triggerOnly,
      layout,
    });
  });

  it('reuses the newest snapshot while the graph is unchanged, keeping its layout', async () => {
    const { workspaceId, row } = await workflow();
    const first = await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    const second = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout: moved,
    });

    expect(second?.id).toBe(first?.id);
    expect(second?.layout).toEqual(layout);
  });

  it('creates a new snapshot when the graph changed', async () => {
    const { workspaceId, row } = await workflow();
    const first = await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    const second = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: withTransform,
      layout,
    });

    expect(second?.id).not.toBe(first?.id);
    expect(second?.graph).toEqual(withTransform);
  });

  it('keeps snapshots out of published versions and the version counter', async () => {
    const { workspaceId, row } = await workflow();
    await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    expect(await listVersions(db, workspaceId, row.id)).toEqual([]);
    expect(await findWorkflow(db, workspaceId, row.id)).toMatchObject({
      latestVersion: 0,
      hasUnpublishedChanges: true,
    });
  });

  it('returns undefined for a missing workflow', async () => {
    const { workspaceId } = await workflow();
    const snapshot = await freezeTestSnapshot(db, workspaceId, randomUUID(), {
      graph: triggerOnly,
      layout,
    });
    expect(snapshot).toBeUndefined();
  });

  it('rejects a test row with a version number', async () => {
    const { workspaceId, row } = await workflow();
    const error: unknown = await db
      .insert(workflowVersions)
      .values({
        workspaceId,
        workflowId: row.id,
        kind: 'test',
        version: 1,
        graph: triggerOnly,
        layout,
      })
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );

    expect(error).toBeDefined();
    const chain: string[] = [];
    for (let current = error; current instanceof Error; current = current.cause) {
      const constraint = (current as { constraint?: string }).constraint;
      chain.push(current.message, constraint ?? '');
    }
    expect(chain.join('\n')).toContain('workflow_versions_kind_check');
  });

  it('does not freeze a snapshot through another workspace', async () => {
    const { row } = await workflow();
    const otherId = randomUUID();
    createdIds.push(otherId);
    await ensureWorkspace(db, { id: otherId, name: 'Other workspace' });

    const snapshot = await freezeTestSnapshot(db, otherId, row.id, { graph: triggerOnly, layout });

    expect(snapshot).toBeUndefined();
    const rows = await db
      .select({ id: workflowVersions.id })
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, row.id));
    expect(rows).toEqual([]);
  });
});
