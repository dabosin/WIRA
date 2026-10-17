import { emptyGraph, emptyLayout, type WorkflowDetail } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../../../api';
import { createApiWorkflowRepository } from './api-repository';
import { DraftConflictError, InvalidGraphApiError } from './workflow-repository';

const id = '00000000-0000-4000-8000-000000000001';
const detail: WorkflowDetail = {
  id,
  name: 'Leads',
  latestVersion: 0,
  createdAt: '2026-10-12T00:00:00.000Z',
  updatedAt: '2026-10-12T00:00:00.000Z',
  draftGraph: emptyGraph,
  draftLayout: emptyLayout,
  draftRevision: 0,
  hasUnpublishedChanges: true,
};

function stubFetch(response: () => Response) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createApiWorkflowRepository', () => {
  const repository = createApiWorkflowRepository();

  it('lists runs with the page size and cursor', async () => {
    const page = { items: [], nextCursor: null };
    const fetchMock = stubFetch(() => Response.json(page));
    expect(await repository.listRuns(id)).toEqual(page);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/workflows/${id}/runs?limit=20`);
    await repository.listRuns(id, { before: 'abc' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/workflows/${id}/runs?limit=20&before=abc`);
  });

  it('reads a workflow', async () => {
    stubFetch(() => Response.json(detail));
    expect(await repository.get(id)).toEqual(detail);
  });

  it('returns null for an unknown workflow id (404)', async () => {
    stubFetch(() => Response.json({ message: 'not found' }, { status: 404 }));
    expect(await repository.get(id)).toBeNull();
  });

  it('returns null for a malformed workflow id (400)', async () => {
    stubFetch(() => Response.json({ message: 'bad id' }, { status: 400 }));
    expect(await repository.get('missing')).toBeNull();
  });

  it('lists workflows', async () => {
    const { draftGraph, draftLayout, draftRevision, hasUnpublishedChanges, ...summary } = detail;
    void draftGraph;
    void draftLayout;
    void draftRevision;
    void hasUnpublishedChanges;
    const fetchMock = stubFetch(() => Response.json([summary]));
    expect(await repository.list()).toEqual([summary]);
    expect(fetchMock).toHaveBeenCalledWith('/api/workflows', {
      method: 'GET',
      headers: undefined,
      body: undefined,
    });
  });

  it('creates a workflow', async () => {
    const fetchMock = stubFetch(() => Response.json(detail));
    expect(await repository.create({ name: 'Leads' })).toEqual(detail);
    expect(fetchMock).toHaveBeenCalledWith('/api/workflows', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"Leads"}',
    });
  });

  it('saves a draft', async () => {
    const saved = { ...detail, draftRevision: 1 };
    const fetchMock = stubFetch(() => Response.json(saved));
    const input = { graph: emptyGraph, layout: emptyLayout, baseRevision: 0 };
    expect(await repository.saveDraft(id, input)).toEqual(saved);
    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${id}/draft`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  });

  it('publishes a version', async () => {
    const published = {
      kind: 'published',
      id: '00000000-0000-4000-8000-000000000002',
      workflowId: id,
      version: 1,
      publishedAt: '2026-10-12T00:00:00.000Z',
      createdAt: '2026-10-12T00:00:00.000Z',
      graph: emptyGraph,
      layout: emptyLayout,
    };
    const fetchMock = stubFetch(() => Response.json(published));
    expect(await repository.publish(id)).toEqual(published);
    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${id}/versions`, {
      method: 'POST',
      headers: undefined,
      body: undefined,
    });
  });

  const run = {
    id: '00000000-0000-4000-8000-000000000003',
    workflowVersionId: '00000000-0000-4000-8000-000000000002',
    status: 'queued',
    triggerPayload: {},
    error: null,
    hatchetRunId: null,
    startedAt: null,
    finishedAt: null,
    createdAt: '2026-10-12T00:00:00.000Z',
    steps: [],
  };

  it('starts a test run', async () => {
    const fetchMock = stubFetch(() => Response.json(run));
    expect(await repository.startTestRun(id, { triggerPayload: {} })).toEqual(run);
    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${id}/test-runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"triggerPayload":{}}',
    });
  });

  it('reads a run', async () => {
    const fetchMock = stubFetch(() => Response.json(run));
    expect(await repository.getRun(run.id)).toEqual(run);
    expect(fetchMock).toHaveBeenCalledWith(`/api/runs/${run.id}`, {
      method: 'GET',
      headers: undefined,
      body: undefined,
    });
  });

  it('keeps a 422 without graph issues as ApiError', async () => {
    stubFetch(() => Response.json({ message: 'x' }, { status: 422 }));
    const error = await repository.publish(id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(InvalidGraphApiError);
  });

  it('keeps a 409 outside saveDraft as ApiError', async () => {
    stubFetch(() => Response.json({ message: 'conflict' }, { status: 409 }));
    const error = await repository.publish(id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(DraftConflictError);
  });

  it('rejects a response that does not match the contract', async () => {
    stubFetch(() => Response.json({ id: 'nope' }));
    await expect(repository.get(id)).rejects.toThrow(z.ZodError);
  });

  it('turns a 409 on saveDraft into DraftConflictError', async () => {
    stubFetch(() => Response.json({ message: 'conflict' }, { status: 409 }));
    await expect(
      repository.saveDraft(id, { graph: emptyGraph, layout: emptyLayout, baseRevision: 0 }),
    ).rejects.toBeInstanceOf(DraftConflictError);
  });

  it('turns a 422 on publish and test runs into InvalidGraphApiError with issues', async () => {
    const issues = [{ code: 'trigger_count', message: 'expected exactly one trigger, found 0' }];
    const invalid = () =>
      Response.json(
        { statusCode: 422, error: 'Unprocessable Entity', message: 'invalid', issues },
        { status: 422 },
      );
    stubFetch(invalid);
    await expect(repository.publish(id)).rejects.toMatchObject({ issues });
    stubFetch(invalid);
    await expect(repository.startTestRun(id, { triggerPayload: {} })).rejects.toBeInstanceOf(
      InvalidGraphApiError,
    );
  });

  it('keeps other failures as ApiError', async () => {
    stubFetch(() => new Response('boom', { status: 500 }));
    await expect(repository.list()).rejects.toBeInstanceOf(ApiError);
  });

  it('patches the layout', async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    await repository.patchLayout(id, { positions: { trigger: { x: 12, y: 0 } } });
    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${id}/layout`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: '{"positions":{"trigger":{"x":12,"y":0}}}',
    });
  });
});
