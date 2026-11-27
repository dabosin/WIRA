// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { RunView } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { renderApp } from '../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('running node highlight', () => {
  it('marks the node of a running step and clears it when the run finishes', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    const triggerId = created.draftGraph.nodes[0]!.id;
    const real = repository.getRun.bind(repository);
    const getRun = vi.spyOn(repository, 'getRun');
    getRun.mockImplementationOnce(async (id): Promise<RunView> => ({
      ...(await real(id)),
      status: 'running',
      steps: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          nodeId: triggerId,
          nodeType: 'manual-trigger',
          nodeTypeVersion: 1,
          status: 'running',
          attempt: 1,
          input: null,
          output: null,
          error: null,
          startedAt: '2026-10-17T10:00:00.000Z',
          finishedAt: null,
        },
      ],
    }));
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    await waitFor(() => expect(document.querySelector('[data-running]')).not.toBeNull());
    await waitFor(() => expect(document.querySelector('[data-running]')).toBeNull(), {
      timeout: 3000,
    });
  });
});
