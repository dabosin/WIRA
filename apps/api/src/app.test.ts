import type { WorkflowGraph } from '@wira/contracts';
import { createLocalPrincipal, fanOutJoin } from '@wira/core';
import type { WorkflowRow, WorkflowVersionRow, WorkspaceRow } from '@wira/db';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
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
    publish: async (wsId, workflowId) => {
      const row = workflowRows.find((item) => item.workspaceId === wsId && item.id === workflowId);
      if (!row) return undefined;
      row.latestVersion += 1;
      row.updatedAt = timestamp;
      const version: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        version: row.latestVersion,
        graph: structuredClone(row.draftGraph),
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

function appWith(rows: WorkspaceRow[], workflowRepo: WorkflowRepo = emptyWorkflowRepo()) {
  return buildApp({
    principal: createLocalPrincipal({ userId, workspaceId }),
    workspaceRepo: fakeRepo(rows),
    workflowRepo,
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
