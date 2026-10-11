import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { createLocalStorageWorkflowRepository } from './local-storage-repository';
import { saveWorkflow, workflowKeys } from './queries';
import type { WorkflowRepository } from './stored-workflow';

describe('saveWorkflow', () => {
  it('saves, updates the detail cache and invalidates the list', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const created = await repository.create('Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.all, [created]);

    await saveWorkflow(repository, queryClient, {
      id: created.id,
      graph: { ...created.graph, nodes: [] },
      positions: {},
    });

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toMatchObject({
      graph: { nodes: [] },
    });
    expect(queryClient.getQueryState(workflowKeys.all)?.isInvalidated).toBe(true);
  });

  it('does not replace the cache with an older save that settles late', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const created = await repository.create('Lead pipeline');
    const base = { id: created.id, positions: created.positions };
    const older = { ...created, updatedAt: '2026-01-01T00:00:01.000Z' };
    const newer = {
      ...created,
      graph: { ...created.graph, nodes: [] },
      updatedAt: '2026-01-01T00:00:02.000Z',
    };
    const resolvers: Array<() => void> = [];
    const slowRepository: WorkflowRepository = {
      ...repository,
      save: (input) =>
        new Promise((resolve) => {
          resolvers.push(() => resolve(input.graph.nodes.length === 0 ? newer : older));
        }),
    };
    const queryClient = new QueryClient();

    const first = saveWorkflow(slowRepository, queryClient, { ...base, graph: created.graph });
    const second = saveWorkflow(slowRepository, queryClient, {
      ...base,
      graph: { ...created.graph, nodes: [] },
    });
    resolvers[1]?.();
    await second;
    resolvers[0]?.();
    await first;

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toBe(newer);
  });

  it('replaces the cache when two saves share a timestamp', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage(), () => new Date(0));
    const created = await repository.create('Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.detail(created.id), created);

    await saveWorkflow(repository, queryClient, {
      id: created.id,
      graph: { ...created.graph, nodes: [] },
      positions: {},
    });

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toMatchObject({
      graph: { nodes: [] },
    });
  });
});
