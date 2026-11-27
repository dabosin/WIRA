import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { onDraftSaved, workflowKeys } from './queries';

describe('onDraftSaved', () => {
  it('writes the detail into the cache of an open editor and invalidates the list', async () => {
    const created = await seedWorkflow(createFakeWorkflowRepository(), 'Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.all, [created]);
    queryClient.setQueryData(workflowKeys.detail(created.id), created);
    const observer = new QueryObserver(queryClient, {
      queryKey: workflowKeys.detail(created.id),
      queryFn: () => created,
      staleTime: Infinity,
    });
    const unsubscribe = observer.subscribe(() => {});
    const saved = { ...created, draftRevision: 1 };

    onDraftSaved(queryClient, saved);
    unsubscribe();

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toEqual(saved);
    expect(queryClient.getQueryState(workflowKeys.all)?.isInvalidated).toBe(true);
  });

  it('leaves the detail cache alone after the editor was left, but still invalidates the list', async () => {
    const created = await seedWorkflow(createFakeWorkflowRepository(), 'Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.all, [created]);

    onDraftSaved(queryClient, { ...created, draftRevision: 1 });

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toBeUndefined();
    expect(queryClient.getQueryState(workflowKeys.all)?.isInvalidated).toBe(true);
  });
});
