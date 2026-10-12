import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { WorkflowRepositoryProvider } from '../features/workflows/repository/repository-context';
import type { WorkflowRepository } from '../features/workflows/repository/workflow-repository';
import { createAppRouter } from '../router';
import { mockReactFlow } from './react-flow-mock';

export function renderApp(path: string, repository: WorkflowRepository) {
  mockReactFlow();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ status: 'ok' })),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const view = render(
    <WorkflowRepositoryProvider repository={repository}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </WorkflowRepositoryProvider>,
  );
  return { ...view, router };
}
