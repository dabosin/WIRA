// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Toaster } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { DraftAutosaveError, type DraftAutosaver } from '../repository/draft-autosaver';
import { WorkflowRepositoryProvider } from '../repository/repository-context';
import { HeaderActions } from './header-actions';
import { doc, node } from './model/test-fixtures';
import { DraftAutosaverProvider } from './store/draft-autosaver-context';
import { EditorStoreProvider } from './store/editor-store-context';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stubSaver(flush: () => Promise<void>): DraftAutosaver {
  return {
    save: () => {},
    flush,
    getStatus: () => 'saved',
    subscribe: () => () => {},
    hasUnsavedChanges: () => false,
  };
}

async function renderActions(flush: () => Promise<void>) {
  const repository = createFakeWorkflowRepository();
  const created = await seedWorkflow(repository, 'Lead pipeline');
  render(
    <WorkflowRepositoryProvider repository={repository}>
      <QueryClientProvider client={new QueryClient()}>
        <DraftAutosaverProvider saver={stubSaver(flush)}>
          <EditorStoreProvider
            initial={{ id: created.id, ...doc([node('trigger', 'manual-trigger')], []) }}
            deps={{ save: () => {} }}
          >
            <HeaderActions workflowId={created.id} />
          </EditorStoreProvider>
        </DraftAutosaverProvider>
        <Toaster />
      </QueryClientProvider>
    </WorkflowRepositoryProvider>,
  );
  return {
    publish: vi.spyOn(repository, 'publish'),
    startTestRun: vi.spyOn(repository, 'startTestRun'),
  };
}

describe('flushing before Publish and Run', () => {
  it('flushes before publishing', async () => {
    const flush = vi.fn(async () => {});
    const { publish } = await renderActions(flush);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
      publish.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('flushes before running', async () => {
    const flush = vi.fn(async () => {});
    const { startTestRun } = await renderActions(flush);

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    await waitFor(() => expect(startTestRun).toHaveBeenCalled());
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
      startTestRun.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('does not publish when the flush fails', async () => {
    const flush = vi.fn(async () => {
      throw new DraftAutosaveError();
    });
    const { publish } = await renderActions(flush);

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByText('Save the workflow before publishing')).toBeTruthy();
    expect(publish).not.toHaveBeenCalled();
  });

  it('does not run when the flush fails', async () => {
    const flush = vi.fn(async () => {
      throw new DraftAutosaveError();
    });
    const { startTestRun } = await renderActions(flush);

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('Save the workflow before running')).toBeTruthy();
    expect(startTestRun).not.toHaveBeenCalled();
  });
});
