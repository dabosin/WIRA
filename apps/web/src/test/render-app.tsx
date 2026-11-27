import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import {
  AutosaveTimingProvider,
  WorkflowRepositoryProvider,
  type AutosaveTiming,
} from '../features/workflows/repository/repository-context';
import type { WorkflowRepository } from '../features/workflows/repository/workflow-repository';
import { createAppRouter } from '../router';
import { mockReactFlow } from './react-flow-mock';

/** Page tests send saves at once by default; pass `autosave` to test the real debounce. */
export function renderApp(
  path: string,
  repository: WorkflowRepository,
  autosave: AutosaveTiming = { debounceMs: 0 },
) {
  mockReactFlow();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ status: 'ok' })),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const view = render(
    <WorkflowRepositoryProvider repository={repository}>
      <AutosaveTimingProvider timing={autosave}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </AutosaveTimingProvider>
    </WorkflowRepositoryProvider>,
  );
  return { ...view, router };
}
