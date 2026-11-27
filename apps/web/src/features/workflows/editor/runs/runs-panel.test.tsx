// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RunView } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeWorkflowRepository,
  seedWorkflow,
} from '../../../../test/fake-workflow-repository';
import { renderApp } from '../../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const repository = createFakeWorkflowRepository();
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

describe('runs panel', () => {
  it('says there are no runs yet', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    expect(await screen.findByText(/No runs yet/)).toBeTruthy();
  });

  it('lists a started run and swaps with the palette', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('Run succeeded');

    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });
    expect(await within(panel).findByText('Test')).toBeTruthy();
    expect(await within(panel).findByText('Succeeded')).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Close runs' }));
    expect(screen.getByRole('complementary', { name: 'Node palette' })).toBeTruthy();
  });

  it('expands a run to show its steps', async () => {
    const { repository } = await openEditor();
    const real = repository.getRun.bind(repository);
    vi.spyOn(repository, 'getRun').mockImplementation(async (id): Promise<RunView> => ({
      ...(await real(id)),
      steps: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          nodeId: 'trigger',
          nodeType: 'manual-trigger',
          nodeTypeVersion: 1,
          status: 'failed',
          attempt: 2,
          input: { email: 'ada@example.com' },
          output: null,
          error: { message: 'boom' },
          startedAt: '2026-10-17T10:00:00.000Z',
          finishedAt: '2026-10-17T10:00:01.500Z',
        },
      ],
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('Run succeeded');
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });

    fireEvent.click(await within(panel).findByRole('button', { name: /Test/ }));

    expect(await within(panel).findByText('Manual trigger')).toBeTruthy();
    expect(within(panel).getByText('Failed')).toBeTruthy();
    expect(within(panel).getByText(/attempt 2/i)).toBeTruthy();
    expect(within(panel).getByText('1.5 s')).toBeTruthy();
    expect(within(panel).getByText('boom')).toBeTruthy();
  });

  it('loads more runs on request', async () => {
    const { repository, created } = await openEditor();
    for (let index = 0; index < 21; index += 1) {
      await repository.startTestRun(created.id, { triggerPayload: {} });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });
    await waitFor(() => expect(within(panel).getAllByText('Test')).toHaveLength(20));

    fireEvent.click(within(panel).getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(panel).getAllByText('Test')).toHaveLength(21));
    expect(within(panel).queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});
