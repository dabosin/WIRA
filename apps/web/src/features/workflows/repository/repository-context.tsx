import { createContext, useContext, type ReactNode } from 'react';
import { createLocalStorageWorkflowRepository } from './local-storage-repository';
import type { WorkflowRepository } from './stored-workflow';

const WorkflowRepositoryContext = createContext<WorkflowRepository | null>(null);

let defaultRepository: WorkflowRepository | undefined;

function getDefaultRepository(): WorkflowRepository {
  defaultRepository ??= createLocalStorageWorkflowRepository(window.localStorage);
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
