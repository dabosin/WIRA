// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from './home';

const workspace = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Local workspace',
  createdAt: '2026-10-06T00:00:00.000Z',
  updatedAt: '2026-10-06T00:00:00.000Z',
};

let queryClient: QueryClient | undefined;

function renderPage() {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  queryClient?.clear();
  queryClient = undefined;
  vi.unstubAllGlobals();
});

describe('HomePage', () => {
  it('shows health and workspace loading states', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );

    renderPage();

    expect(screen.getByText('Checking…')).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('shows API status ok and the workspace name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/health')) return Response.json({ status: 'ok' });
        return Response.json(workspace);
      }),
    );

    renderPage();

    expect(await screen.findByText('API status: ok')).toBeTruthy();
    expect(screen.getByText('Local workspace')).toBeTruthy();
  });

  it('shows error alerts when health and the workspace fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 })),
    );

    renderPage();

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      'API unreachable: GET /health failed with status 500',
      'Could not load the workspace: GET /workspaces/current failed with status 500',
    ]);
  });
});
