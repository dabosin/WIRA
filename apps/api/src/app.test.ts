import type { InterpreterInput, WorkflowDetail, WorkflowGraph } from '@wira/contracts';
import { createLocalPrincipal, fanOutJoin } from '@wira/core';
import type {
  RunEventRow,
  RunRow,
  WorkflowRow,
  WorkflowVersionRow,
  WorkflowWithState,
  WorkspaceRow,
} from '@wira/db';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { RunLauncher } from './hatchet/launcher';
import type { RunRepo } from './modules/runs/repo';
import type { WorkflowRepo } from './modules/workflows/repo';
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

type FakeWorkflowRepo = WorkflowRepo & {
  workflowRows: WorkflowRow[];
  versionRows: WorkflowVersionRow[];
};

function fakeWorkflowRepo(
  workflows: WorkflowRow[],
  versions: WorkflowVersionRow[] = [],
): FakeWorkflowRepo {
  const workflowRows = [...workflows];
  const versionRows = [...versions];

  function withState(row: WorkflowRow): WorkflowWithState {
    const latest = versionRows
      .filter((version) => version.workflowId === row.id && version.kind === 'published')
      .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
    return {
      ...row,
      hasUnpublishedChanges:
        !latest || JSON.stringify(latest.graph) !== JSON.stringify(row.draftGraph),
    };
  }

  function findRow(wsId: string, workflowId: string) {
    return workflowRows.find((row) => row.workspaceId === wsId && row.id === workflowId);
  }

  return {
    workflowRows,
    versionRows,
    create: async (wsId, input) => {
      const row: WorkflowRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        name: input.name,
        draftGraph: input.draftGraph,
        draftLayout: input.draftLayout,
        draftRevision: 0,
        latestVersion: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workflowRows.push(row);
      return withState(row);
    },
    list: async (wsId) =>
      workflowRows
        .filter((row) => row.workspaceId === wsId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(withState),
    find: async (wsId, workflowId) => {
      const row = findRow(wsId, workflowId);
      return row && withState(row);
    },
    saveDraft: async (wsId, workflowId, input) => {
      const row = findRow(wsId, workflowId);
      if (!row || row.draftRevision !== input.baseRevision) return undefined;
      row.draftGraph = input.graph;
      row.draftLayout = input.layout;
      row.draftRevision += 1;
      row.updatedAt = timestamp;
      return withState(row);
    },
    patchLayout: async (wsId, workflowId, positions) => {
      const row = findRow(wsId, workflowId);
      if (!row) return false;
      const known = new Set(row.draftGraph.nodes.map((node) => node.id));
      const kept = Object.entries(positions).filter(([id]) => known.has(id));
      row.draftLayout = {
        positions: { ...row.draftLayout.positions, ...Object.fromEntries(kept) },
      };
      return true;
    },
    publish: async (wsId, workflowId, input) => {
      const row = findRow(wsId, workflowId);
      if (!row) return undefined;
      row.latestVersion += 1;
      row.updatedAt = timestamp;
      const version: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        kind: 'published',
        version: row.latestVersion,
        graph: structuredClone(input.graph),
        layout: structuredClone(input.layout),
        publishedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      versionRows.push(version);
      return version;
    },
    listVersions: async (wsId, workflowId) =>
      versionRows
        .filter(
          (row) =>
            row.workspaceId === wsId && row.workflowId === workflowId && row.kind === 'published',
        )
        .sort((a, b) => (a.version ?? 0) - (b.version ?? 0)),
    findVersion: async (wsId, versionId) =>
      versionRows.find((row) => row.workspaceId === wsId && row.id === versionId),
  };
}

function emptyWorkflowRepo(): FakeWorkflowRepo {
  return fakeWorkflowRepo([]);
}

function fakeRunRepo(workflowRepo: FakeWorkflowRepo): RunRepo & {
  runRows: RunRow[];
  eventRows: RunEventRow[];
} {
  const runRows: RunRow[] = [];
  const eventRows: RunEventRow[] = [];

  const repo: RunRepo & { runRows: RunRow[]; eventRows: RunEventRow[] } = {
    runRows,
    eventRows,
    findVersion: (wsId, versionId) => workflowRepo.findVersion(wsId, versionId),
    findWorkflow: (wsId, workflowId) => workflowRepo.find(wsId, workflowId),
    freezeTestSnapshot: async (wsId, workflowId, input) => {
      const workflow = workflowRepo.workflowRows.find(
        (row) => row.workspaceId === wsId && row.id === workflowId,
      );
      if (!workflow) return undefined;
      const newest = workflowRepo.versionRows
        .filter((row) => row.workflowId === workflowId && row.kind === 'test')
        .at(-1);
      if (newest && JSON.stringify(newest.graph) === JSON.stringify(input.graph)) return newest;
      const row: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        kind: 'test',
        version: null,
        graph: structuredClone(input.graph),
        layout: structuredClone(input.layout),
        publishedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workflowRepo.versionRows.push(row);
      return row;
    },
    insertQueued: async (wsId, input) => {
      const row: RunRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowVersionId: input.workflowVersionId,
        status: 'queued',
        triggerPayload: input.triggerPayload,
        hatchetRunId: null,
        error: null,
        lastEventSeq: 0,
        startedAt: null,
        finishedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      runRows.push(row);
      return row;
    },
    setHatchetRunId: async (wsId, runId, hatchetRunId) => {
      const row = runRows.find((item) => item.workspaceId === wsId && item.id === runId);
      if (!row) return undefined;
      row.hatchetRunId = hatchetRunId;
      row.updatedAt = timestamp;
      return row;
    },
    markLaunchFailed: async (wsId, runId) => {
      const row = runRows.find((item) => item.workspaceId === wsId && item.id === runId);
      if (!row) return;
      row.status = 'failed';
      row.error = { message: 'Failed to launch the run', failedNodes: [] };
      row.finishedAt = timestamp;
      row.updatedAt = timestamp;
    },
    findRun: async (wsId, runId) =>
      runRows.find((row) => row.workspaceId === wsId && row.id === runId),
    listForWorkflow: async (wsId, workflowId, options) => {
      const versionById = new Map(
        workflowRepo.versionRows
          .filter((row) => row.workspaceId === wsId && row.workflowId === workflowId)
          .map((row) => [row.id, row]),
      );
      return runRows
        .filter((row) => row.workspaceId === wsId && versionById.has(row.workflowVersionId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
        .filter(
          (row) =>
            !options.before ||
            row.createdAt.getTime() < options.before.createdAt.getTime() ||
            (row.createdAt.getTime() === options.before.createdAt.getTime() &&
              row.id < options.before.id),
        )
        .slice(0, options.limit)
        .map((row) => {
          const version = versionById.get(row.workflowVersionId)!;
          return {
            id: row.id,
            workflowVersionId: row.workflowVersionId,
            versionKind: version.kind,
            version: version.version,
            status: row.status,
            error: row.error,
            startedAt: row.startedAt,
            finishedAt: row.finishedAt,
            createdAt: row.createdAt,
          };
        });
    },
    listSteps: async () => [],
    listRunEvents: async (wsId, runId, afterSeq) =>
      eventRows
        .filter(
          (event) => event.workspaceId === wsId && event.runId === runId && event.seq > afterSeq,
        )
        .sort((a, b) => a.seq - b.seq),
  };
  return repo;
}

function fakeLauncher(impl?: Partial<RunLauncher>): RunLauncher & { launches: InterpreterInput[] } {
  const launches: InterpreterInput[] = [];
  return {
    launches,
    launch:
      impl?.launch ??
      (async (input) => {
        launches.push(input);
        return { hatchetRunId: 'hatchet-run-1' };
      }),
  };
}

function appWith(
  rows: WorkspaceRow[],
  workflowRepo: FakeWorkflowRepo = emptyWorkflowRepo(),
  options: { runRepo?: RunRepo; runLauncher?: RunLauncher } = {},
) {
  const runRepo = options.runRepo ?? fakeRunRepo(workflowRepo);
  const runLauncher = options.runLauncher ?? fakeLauncher();
  return buildApp({
    principal: createLocalPrincipal({ userId, workspaceId }),
    workspaceRepo: fakeRepo(rows),
    workflowRepo,
    runRepo,
    runLauncher,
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

describe('workflows API', () => {
  const layout = { positions: { trigger: { x: 0, y: 0 } } };

  async function createWorkflow(payload: object = { name: 'Leads' }): Promise<WorkflowDetail> {
    const created = await app!.inject({ method: 'POST', url: '/workflows', payload });
    expect(created.statusCode).toBe(201);
    return created.json() as WorkflowDetail;
  }

  function saveDraft(id: string, payload: object) {
    return app!.inject({ method: 'PUT', url: `/workflows/${id}/draft`, payload });
  }

  it('creates a workflow with an empty draft graph and layout', async () => {
    app = appWith([localWorkspace]);

    expect(await createWorkflow()).toMatchObject({
      name: 'Leads',
      latestVersion: 0,
      draftGraph: { formatVersion: 1, nodes: [], edges: [] },
      draftLayout: { positions: {} },
      draftRevision: 0,
      hasUnpublishedChanges: true,
    });
  });

  it('creates a workflow with a layout, keeping only positions of its nodes', async () => {
    app = appWith([localWorkspace]);

    const created = await createWorkflow({
      name: 'Leads',
      graph: fanOutJoin,
      layout: { positions: { ...layout.positions, ghost: { x: 1, y: 1 } } },
    });

    expect(created.draftLayout).toEqual(layout);
  });

  it('saves a draft against the current revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();
    const graph = fanOutJoin satisfies WorkflowGraph;

    const saved = await saveDraft(id, { graph, layout, baseRevision: 0 });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      draftGraph: graph,
      draftLayout: layout,
      draftRevision: 1,
    });
    const fetched = await app.inject({ method: 'GET', url: `/workflows/${id}` });
    expect(fetched.json()).toMatchObject({ id, draftGraph: graph, draftRevision: 1 });
  });

  it('drops positions of nodes that are not in the saved graph', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();

    const saved = await saveDraft(id, {
      graph: fanOutJoin,
      layout: { positions: { ...layout.positions, ghost: { x: 1, y: 1 } } },
      baseRevision: 0,
    });

    expect((saved.json() as WorkflowDetail).draftLayout).toEqual(layout);
  });

  it('rejects a draft saved against an old revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();
    await saveDraft(id, { graph: fanOutJoin, layout, baseRevision: 0 });

    const stale = await saveDraft(id, { graph: fanOutJoin, layout, baseRevision: 0 });

    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: `Workflow ${id} was changed by another save`,
    });
  });

  it('returns 404 when saving the draft of an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await saveDraft(missingId, { graph: fanOutJoin, layout, baseRevision: 0 });

    expect(response.statusCode).toBe(404);
  });

  it('patches layout positions without changing the revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Leads', graph: fanOutJoin, layout });

    const patched = await app.inject({
      method: 'PATCH',
      url: `/workflows/${id}/layout`,
      payload: { positions: { name: { x: 324, y: 0 }, ghost: { x: 1, y: 1 } } },
    });

    expect(patched.statusCode).toBe(204);
    expect(patched.body).toBe('');
    const fetched = (await app.inject({ method: 'GET', url: `/workflows/${id}` })).json();
    expect(fetched).toMatchObject({
      draftRevision: 0,
      draftLayout: { positions: { trigger: { x: 0, y: 0 }, name: { x: 324, y: 0 } } },
    });
  });

  it('returns 404 when patching the layout of an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({
      method: 'PATCH',
      url: `/workflows/${missingId}/layout`,
      payload: { positions: {} },
    });

    expect(response.statusCode).toBe(404);
  });

  it('publishes a valid draft as version 1 with its layout', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Fan-out', graph: fanOutJoin, layout });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      kind: 'published',
      workflowId: id,
      version: 1,
      graph: fanOutJoin,
      layout,
    });
    const fetched = (await app.inject({ method: 'GET', url: `/workflows/${id}` })).json();
    expect(fetched).toMatchObject({ latestVersion: 1, hasUnpublishedChanges: false });
  });

  it('rejects publishing an empty draft', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Empty' });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string }> };
    expect(body.issues.some((issue) => issue.code === 'trigger_count')).toBe(true);
  });

  it('reports an unfilled parameter with its path when publishing', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({
      name: 'Delay',
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
          { id: 'wait', type: 'delay', typeVersion: 1, parameters: { unit: 'seconds' } },
        ],
        edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
      },
    });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string; path?: unknown }> };
    expect(body.issues).toContainEqual(
      expect.objectContaining({ code: 'missing_parameter', path: ['amount'] }),
    );
  });

  it('returns 404 for an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({ method: 'GET', url: `/workflows/${missingId}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ message: `Workflow ${missingId} not found` });
  });

  it('increments the published version and lists published versions', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Versioned', graph: fanOutJoin });
    await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ version: 2 });
    const listed = await app.inject({ method: 'GET', url: `/workflows/${id}/versions` });
    expect((listed.json() as Array<{ version: number }>).map((item) => item.version)).toEqual([
      1, 2,
    ]);
  });
});

const publishedVersionId = '00000000-0000-4000-8000-000000000010';
const publishedWorkflowId = '00000000-0000-4000-8000-000000000011';

function workflowRepoWithPublishedVersion(): FakeWorkflowRepo {
  return fakeWorkflowRepo(
    [
      {
        id: publishedWorkflowId,
        workspaceId,
        name: 'Published',
        draftGraph: fanOutJoin,
        draftLayout: { positions: {} },
        draftRevision: 0,
        latestVersion: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
    [
      {
        id: publishedVersionId,
        workspaceId,
        workflowId: publishedWorkflowId,
        kind: 'published',
        version: 1,
        graph: fanOutJoin,
        layout: { positions: {} },
        publishedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  );
}

describe('runs API', () => {
  it('starts a run against a published version', async () => {
    const launcher = fakeLauncher();
    app = appWith([localWorkspace], workflowRepoWithPublishedVersion(), { runLauncher: launcher });

    const response = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${publishedVersionId}/runs`,
      payload: { triggerPayload: { email: 'ada@example.com' } },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({
      status: 'queued',
      workflowVersionId: publishedVersionId,
      triggerPayload: { email: 'ada@example.com' },
    });
    expect(launcher.launches).toHaveLength(1);
    expect(launcher.launches[0]?.graph).toEqual(fanOutJoin);
  });

  it('returns 404 for an unknown version', async () => {
    app = appWith([localWorkspace], workflowRepoWithPublishedVersion());
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${missingId}/runs`,
      payload: { triggerPayload: {} },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      message: `WorkflowVersion ${missingId} not found`,
    });
  });

  it('marks the run failed when launch fails', async () => {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    const launcher = fakeLauncher({
      launch: async () => {
        throw new Error('hatchet unavailable');
      },
    });
    app = appWith([localWorkspace], workflowRepo, { runRepo, runLauncher: launcher });

    const start = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${publishedVersionId}/runs`,
      payload: { triggerPayload: {} },
    });

    expect(start.statusCode).toBe(503);
    expect(start.json()).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Failed to launch the run',
    });

    const runId = (start.json() as { id?: string }).id;
    expect(runId).toBeUndefined();

    const createdRun = runRepo.runRows[0];
    expect(createdRun).toBeDefined();

    const fetched = await app.inject({ method: 'GET', url: `/runs/${createdRun!.id}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ status: 'failed' });
  });

  it('returns 404 and leaves the run queued when the hatchet id update matches no row', async () => {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    runRepo.setHatchetRunId = async () => undefined;
    app = appWith([localWorkspace], workflowRepo, { runRepo });

    const start = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${publishedVersionId}/runs`,
      payload: { triggerPayload: {} },
    });

    const createdRun = runRepo.runRows[0];
    expect(createdRun).toBeDefined();
    expect(start.statusCode).toBe(404);
    expect(start.json()).toMatchObject({
      statusCode: 404,
      message: `Run ${createdRun!.id} not found`,
    });
    expect(createdRun!.status).toBe('queued');
  });

  it('does not mark the run failed when saving the hatchet id throws', async () => {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    runRepo.setHatchetRunId = async () => {
      throw new Error('database unavailable');
    };
    app = appWith([localWorkspace], workflowRepo, { runRepo });

    const start = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${publishedVersionId}/runs`,
      payload: { triggerPayload: {} },
    });

    expect(start.statusCode).not.toBe(503);
    const createdRun = runRepo.runRows[0];
    expect(createdRun).toBeDefined();
    expect(createdRun!.status).not.toBe('failed');
  });

  it('rejects trigger payloads above 256 KB', async () => {
    app = appWith([localWorkspace], workflowRepoWithPublishedVersion());

    const response = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${publishedVersionId}/runs`,
      payload: { triggerPayload: { blob: 'x'.repeat(300_000) } },
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({
      statusCode: 413,
      error: 'Payload Too Large',
      message: 'Trigger payload exceeds 256 KB',
    });
  });

  it('lists run events after a sequence cursor', async () => {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    const runId = '00000000-0000-4000-8000-000000000020';
    runRepo.runRows.push({
      id: runId,
      workspaceId,
      workflowVersionId: publishedVersionId,
      status: 'running',
      triggerPayload: {},
      hatchetRunId: 'hatchet-run-1',
      error: null,
      lastEventSeq: 3,
      startedAt: timestamp,
      finishedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    for (const seq of [1, 2, 3]) {
      runRepo.eventRows.push({
        id: crypto.randomUUID(),
        workspaceId,
        runId,
        stepId: null,
        seq,
        type: 'run.started',
        payload: {
          type: 'run.started',
          runId,
          seq,
          occurredAt: '2026-10-08T00:00:00.000Z',
        },
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    app = appWith([localWorkspace], workflowRepo, { runRepo });

    const response = await app.inject({
      method: 'GET',
      url: `/runs/${runId}/events?after=1`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as Array<{ seq: number }>;
    expect(body.map((event) => event.seq)).toEqual([2, 3]);
  });
});

describe('test runs API', () => {
  async function createWorkflow(payload: object): Promise<string> {
    const created = await app!.inject({ method: 'POST', url: '/workflows', payload });
    return (created.json() as { id: string }).id;
  }

  function testRun(id: string, triggerPayload: object = {}) {
    return app!.inject({
      method: 'POST',
      url: `/workflows/${id}/test-runs`,
      payload: { triggerPayload },
    });
  }

  it('runs the draft as a frozen test snapshot', async () => {
    const launcher = fakeLauncher();
    app = appWith([localWorkspace], emptyWorkflowRepo(), { runLauncher: launcher });
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id, { email: 'ada@example.com' });

    expect(response.statusCode).toBe(202);
    const run = response.json() as { workflowVersionId: string; status: string };
    expect(run.status).toBe('queued');
    expect(launcher.launches[0]?.graph).toEqual(fanOutJoin);
    const version = await app.inject({
      method: 'GET',
      url: `/workflow-versions/${run.workflowVersionId}`,
    });
    expect(version.json()).toMatchObject({ kind: 'test', workflowId: id, graph: fanOutJoin });
  });

  it('does not run a test snapshot through the version endpoint', async () => {
    const launcher = fakeLauncher();
    app = appWith([localWorkspace], emptyWorkflowRepo(), { runLauncher: launcher });
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });
    const { workflowVersionId } = (await testRun(id)).json() as { workflowVersionId: string };
    launcher.launches.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: `/workflow-versions/${workflowVersionId}/runs`,
      payload: { triggerPayload: {} },
    });

    expect(response.statusCode).toBe(404);
    expect(launcher.launches).toEqual([]);
  });

  it('reuses the snapshot while the draft graph is unchanged', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const first = (await testRun(id)).json() as { workflowVersionId: string };
    const second = (await testRun(id)).json() as { workflowVersionId: string };

    expect(second.workflowVersionId).toBe(first.workflowVersionId);
  });

  it('keeps test snapshots out of the versions list', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });
    await testRun(id);

    const listed = await app.inject({ method: 'GET', url: `/workflows/${id}/versions` });

    expect(listed.json()).toEqual([]);
  });

  it('rejects an invalid draft with its issues', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Empty' });

    const response = await testRun(id);

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string }> };
    expect(body.issues.some((issue) => issue.code === 'trigger_count')).toBe(true);
  });

  it('returns 404 for an unknown workflow', async () => {
    app = appWith([localWorkspace]);

    const response = await testRun('00000000-0000-4000-8000-000000000099');

    expect(response.statusCode).toBe(404);
    expect(typeof (response.json() as { message?: unknown }).message).toBe('string');
  });

  it('returns 503 when launching fails', async () => {
    const launcher = fakeLauncher({
      launch: async () => {
        throw new Error('hatchet unavailable');
      },
    });
    const workflowRepo = emptyWorkflowRepo();
    const runRepo = fakeRunRepo(workflowRepo);
    app = appWith([localWorkspace], workflowRepo, { runRepo, runLauncher: launcher });
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id);

    expect(response.statusCode).toBe(503);
    expect(runRepo.runRows).toHaveLength(1);
    expect(runRepo.runRows[0]?.status).toBe('failed');
  });

  it('rejects trigger payloads above 256 KB', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id, { blob: 'x'.repeat(300_000) });

    expect(response.statusCode).toBe(413);
    expect(typeof (response.json() as { message?: unknown }).message).toBe('string');
  });
});

describe('GET /workflows/:id/runs', () => {
  const workflowId = publishedWorkflowId;
  const versionId = publishedVersionId;

  function setup(count: number) {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    for (let index = 0; index < count; index += 1) {
      runRepo.runRows.push({
        id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
        workspaceId,
        workflowVersionId: versionId,
        status: 'succeeded',
        triggerPayload: {},
        hatchetRunId: null,
        error: null,
        lastEventSeq: 0,
        startedAt: null,
        finishedAt: null,
        createdAt: new Date(timestamp.getTime() + index * 1000),
        updatedAt: timestamp,
      });
    }
    return appWith([localWorkspace], workflowRepo, { runRepo });
  }

  it('returns the newest runs with a cursor and walks to the end', async () => {
    app = setup(3);
    const first = await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?limit=2` });
    expect(first.statusCode).toBe(200);
    const page = first.json();
    expect(page.items.map((item: { id: string }) => item.id.slice(-3))).toEqual(['102', '101']);
    expect(page.items[0]).toMatchObject({
      versionKind: 'published',
      version: 1,
      status: 'succeeded',
    });
    expect(page.items[0]).not.toHaveProperty('triggerPayload');
    expect(page.nextCursor).toEqual(expect.any(String));

    const second = await app.inject({
      method: 'GET',
      url: `/workflows/${workflowId}/runs?limit=2&before=${page.nextCursor}`,
    });
    expect(second.json().items.map((item: { id: string }) => item.id.slice(-3))).toEqual(['100']);
    expect(second.json().nextCursor).toBeNull();
  });

  it('returns 404 for an unknown workflow', async () => {
    app = setup(0);
    const response = await app.inject({
      method: 'GET',
      url: '/workflows/00000000-0000-4000-8000-000000000099/runs',
    });
    expect(response.statusCode).toBe(404);
  });

  it('rejects a cursor that cannot be decoded and an out-of-range limit', async () => {
    app = setup(1);
    expect(
      (await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?before=garbage` }))
        .statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?limit=51` }))
        .statusCode,
    ).toBe(400);
  });

  it('does not list runs of a workflow in another workspace', async () => {
    app = setup(1);
    // The principal's workspace owns the workflow; ask as a workspace that does not.
    const other = appWith([localWorkspace, otherWorkspace], emptyWorkflowRepo());
    const response = await other.inject({ method: 'GET', url: `/workflows/${workflowId}/runs` });
    expect(response.statusCode).toBe(404);
    await other.close();
  });
});
