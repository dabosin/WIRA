import { createContext, useContext, type ReactNode } from 'react';
import { createApiWorkflowRepository } from './api-repository';
import type { WorkflowRepository } from './workflow-repository';

const WorkflowRepositoryContext = createContext<WorkflowRepository | null>(null);

let defaultRepository: WorkflowRepository | undefined;

function getDefaultRepository(): WorkflowRepository {
  defaultRepository ??= createApiWorkflowRepository();
  return defaultRepository;
}

export function WorkflowRepositoryProvider({
  repository,
  children,
}: {
  repository: WorkflowRepository;
  children: ReactNode;
}) {
  return (
    <WorkflowRepositoryContext.Provider value={repository}>
      {children}
    </WorkflowRepositoryContext.Provider>
  );
}

export function useWorkflowRepository(): WorkflowRepository {
  return useContext(WorkflowRepositoryContext) ?? getDefaultRepository();
}
