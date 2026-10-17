import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type { WorkflowDetail } from '@wira/contracts';
import { newWorkflowDocument } from '../editor/model/new-workflow';
import { useWorkflowRepository } from './repository-context';
import type { WorkflowRepository } from './workflow-repository';

export const workflowKeys = {
  all: ['workflows'] as const,
  detail: (id: string) => ['workflows', id] as const,
};

export function workflowListQuery(repository: WorkflowRepository) {
  return queryOptions({ queryKey: workflowKeys.all, queryFn: () => repository.list() });
}

export function workflowQuery(repository: WorkflowRepository, id: string) {
  return queryOptions({ queryKey: workflowKeys.detail(id), queryFn: () => repository.get(id) });
}

export function useCreateWorkflow() {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => {
      const document = newWorkflowDocument();
      return repository.create({
        name,
        graph: document.graph,
        layout: { positions: document.positions },
      });
    },
    onSuccess: (workflow) => {
      queryClient.setQueryData(workflowKeys.detail(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

/**
 * Called by the draft autosaver after a full save; the saver sends one request at a time, so
 * details arrive in order. A save can finish after the editor was left; nobody observes the
 * detail then, and caching it would make the next visit trust it instead of reading the server.
 */
export function onDraftSaved(queryClient: QueryClient, detail: WorkflowDetail): void {
  const key = workflowKeys.detail(detail.id);
  const observed =
    (queryClient.getQueryCache().find({ queryKey: key, exact: true })?.getObserversCount() ?? 0) >
    0;
  if (observed) queryClient.setQueryData(key, detail);
  void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
}

const RUN_POLL_INTERVAL_MS = 1000;

export function runQuery(repository: WorkflowRepository, id: string) {
  return queryOptions({
    queryKey: ['runs', id] as const,
    queryFn: () => repository.getRun(id),
    // The toast and the canvas watcher subscribe together. Without this, the second
    // subscriber treats the just-fetched run as stale and refetches immediately.
    staleTime: RUN_POLL_INTERVAL_MS,
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const status = query.state.data?.status;
      return status === 'succeeded' || status === 'failed' ? false : RUN_POLL_INTERVAL_MS;
    },
  });
}

export const runListKey = (workflowId: string) => ['workflows', workflowId, 'runs'] as const;

export function runListQuery(repository: WorkflowRepository, workflowId: string) {
  return infiniteQueryOptions({
    queryKey: runListKey(workflowId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      repository.listRuns(workflowId, pageParam === undefined ? undefined : { before: pageParam }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const unfinished = query.state.data?.pages.some((page) =>
        page.items.some((run) => run.status === 'queued' || run.status === 'running'),
      );
      return unfinished ? RUN_POLL_INTERVAL_MS : false;
    },
  });
}
