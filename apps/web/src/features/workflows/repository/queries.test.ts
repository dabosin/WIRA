import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { createLocalStorageWorkflowRepository } from './local-storage-repository';
import { saveWorkflow, workflowKeys } from './queries';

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
});
