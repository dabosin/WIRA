import { createContext, useContext, type ReactNode } from 'react';
import { createApiWorkflowRepository } from './api-repository';
import type { DraftAutosaverOptions } from './draft-autosaver';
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

export type AutosaveTiming = Pick<DraftAutosaverOptions, 'debounceMs' | 'maxWaitMs'>;

const AutosaveTimingContext = createContext<AutosaveTiming>({});

/** Overrides the autosave debounce for everything below it. Tests use it; the app does not. */
export function AutosaveTimingProvider({
  timing,
  children,
}: {
  timing: AutosaveTiming;
  children: ReactNode;
}) {
  return <AutosaveTimingContext.Provider value={timing}>{children}</AutosaveTimingContext.Provider>;
}

export function useAutosaveTiming(): AutosaveTiming {
  return useContext(AutosaveTimingContext);
}
