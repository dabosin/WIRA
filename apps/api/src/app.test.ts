import type { InterpreterInput, WorkflowGraph } from '@wira/contracts';
import { createLocalPrincipal, fanOutJoin } from '@wira/core';
import type { RunEventRow, RunRow, WorkflowRow, WorkflowVersionRow, WorkspaceRow } from '@wira/db';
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

function fakeWorkflowRepo(
  workflows: WorkflowRow[],
  versions: WorkflowVersionRow[] = [],
): WorkflowRepo {
  const workflowRows = [...workflows];
  const versionRows = [...versions];

  return {
    create: async (wsId, input) => {
      const row: WorkflowRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        name: input.name,
        draftGraph: input.draftGraph,
        latestVersion: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workflowRows.push(row);
      return row;
    },
    list: async (wsId) =>
      workflowRows
        .filter((row) => row.workspaceId === wsId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    find: async (wsId, workflowId) =>
      workflowRows.find((row) => row.workspaceId === wsId && row.id === workflowId),
    saveDraft: async (wsId, workflowId, graph) => {
      const row = workflowRows.find((item) => item.workspaceId === wsId && item.id === workflowId);
      if (!row) return undefined;
      row.draftGraph = graph;
      row.updatedAt = timestamp;
      return row;
    },
    publish: async (wsId, workflowId, graph) => {
      const row = workflowRows.find((item) => item.workspaceId === wsId && item.id === workflowId);
      if (!row) return undefined;
      row.latestVersion += 1;
      row.updatedAt = timestamp;
      const version: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        version: row.latestVersion,
        graph: structuredClone(graph),
        publishedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      versionRows.push(version);
      return version;
    },
    listVersions: async (wsId, workflowId) =>
      versionRows
        .filter((row) => row.workspaceId === wsId && row.workflowId === workflowId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    findVersion: async (wsId, versionId) =>
      versionRows.find((row) => row.workspaceId === wsId && row.id === versionId),
  };
}

function emptyWorkflowRepo(): WorkflowRepo {
  return fakeWorkflowRepo([]);
}

function fakeRunRepo(workflowRepo: WorkflowRepo): RunRepo & {
  runRows: RunRow[];
  eventRows: RunEventRow[];
} {
  const runRows: RunRow[] = [];
  const eventRows: RunEventRow[] = [];

  const repo: RunRepo & { runRows: RunRow[]; eventRows: RunEventRow[] } = {
    runRows,
    eventRows,
    findVersion: (wsId, versionId) => workflowRepo.findVersion(wsId, versionId),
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
  workflowRepo: WorkflowRepo = emptyWorkflowRepo(),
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
  it('creates a workflow with an empty draft graph', async () => {
    app = appWith([localWorkspace]);

    const response = await app.inject({
      method: 'POST',
      url: '/workflows',
      payload: { name: 'Leads' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      name: 'Leads',
      latestVersion: 0,
      draftGraph: { formatVersion: 1, nodes: [], edges: [] },
    });
  });

  it('saves and returns a draft graph', async () => {
    app = appWith([localWorkspace]);

    const created = await app.inject({
      method: 'POST',
      url: '/workflows',
      payload: { name: 'Leads' },
    });
    const { id } = created.json() as { id: string };
    const graph = fanOutJoin satisfies WorkflowGraph;

    const saved = await app.inject({
      method: 'PUT',
      url: `/workflows/${id}/draft`,
      payload: { graph },
    });
    expect(saved.statusCode).toBe(200);

    const fetched = await app.inject({ method: 'GET', url: `/workflows/${id}` });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toMatchObject({ id, draftGraph: graph });
  });

  it('publishes a valid draft as version 1', async () => {
    app = appWith([localWorkspace]);

    const created = await app.inject({
      method: 'POST',
      url: '/workflows',
      payload: { name: 'Fan-out' },
    });
    const { id } = created.json() as { id: string };
    await app.inject({
      method: 'PUT',
      url: `/workflows/${id}/draft`,
      payload: { graph: fanOutJoin },
    });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      workflowId: id,
      version: 1,
      graph: fanOutJoin,
    });
  });

  it('rejects publishing an empty draft', async () => {
    app = appWith([localWorkspace]);

    const created = await app.inject({
      method: 'POST',
      url: '/workflows',
      payload: { name: 'Empty' },
    });
    const { id } = created.json() as { id: string };

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string }> };
    expect(body.issues.some((issue) => issue.code === 'trigger_count')).toBe(true);
  });

  it('returns 404 for an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({ method: 'GET', url: `/workflows/${missingId}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      message: `Workflow ${missingId} not found`,
    });
  });

  it('increments the published version', async () => {
    app = appWith([localWorkspace]);

    const created = await app.inject({
      method: 'POST',
      url: '/workflows',
      payload: { name: 'Versioned' },
    });
    const { id } = created.json() as { id: string };
    await app.inject({
      method: 'PUT',
      url: `/workflows/${id}/draft`,
      payload: { graph: fanOutJoin },
    });
    await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ version: 2 });
  });
});

describe('runs API', () => {
  const publishedVersionId = '00000000-0000-4000-8000-000000000010';

  function workflowRepoWithPublishedVersion(): WorkflowRepo {
    const workflowId = '00000000-0000-4000-8000-000000000011';
    return fakeWorkflowRepo(
      [
        {
          id: workflowId,
          workspaceId,
          name: 'Published',
          draftGraph: fanOutJoin,
          latestVersion: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
      [
        {
          id: publishedVersionId,
          workspaceId,
          workflowId,
          version: 1,
          graph: fanOutJoin,
          publishedAt: timestamp,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    );
  }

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
