import { createLocalPrincipal } from '@wira/core';
import type { WorkspaceRow } from '@wira/db';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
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

function appWith(rows: WorkspaceRow[]) {
  return buildApp({
    principal: createLocalPrincipal({ userId, workspaceId }),
    workspaceRepo: fakeRepo(rows),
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
