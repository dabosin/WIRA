import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useWorkflowRepository } from './repository-context';
import type { WorkflowRepository, WorkflowSaveInput } from './stored-workflow';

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
    mutationFn: (name: string) => repository.create(name),
    onSuccess: (workflow) => {
      queryClient.setQueryData(workflowKeys.detail(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

export async function saveWorkflow(
  repository: WorkflowRepository,
  queryClient: QueryClient,
  input: WorkflowSaveInput,
): Promise<void> {
  const saved = await repository.save(input);
  queryClient.setQueryData(workflowKeys.detail(saved.id), saved);
  await queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
}
