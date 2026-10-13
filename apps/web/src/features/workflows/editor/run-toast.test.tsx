// @vitest-environment happy-dom

import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { renderApp } from '../../../test/render-app';

const POLL_MS = 1000;
const TOAST_MS = 5000;

afterEach(() => {
  vi.useRealTimers();
  toast.dismiss();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Opens the editor on real timers, then switches to fake ones for the polling. */
async function openEditor() {
  const repository = createFakeWorkflowRepository();
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
  return repository;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function clickRun() {
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  await advance(100);
}

describe('run toast', () => {
  it('keeps polling while the run is unfinished and ends on success', async () => {
    const repository = await openEditor();
    const real = repository.getRun.bind(repository);
    const getRun = vi.spyOn(repository, 'getRun');
    getRun
      .mockImplementationOnce(async (id) => ({ ...(await real(id)), status: 'queued' }))
      .mockImplementationOnce(async (id) => ({ ...(await real(id)), status: 'running' }));

    await clickRun();
    expect(screen.getByText('Running…')).toBeTruthy();
    expect(getRun).toHaveBeenCalledTimes(1);

    await advance(POLL_MS + 100);
    expect(getRun).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Running…')).toBeTruthy();

    await advance(POLL_MS + 100);
    expect(getRun).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Run succeeded')).toBeTruthy();

    await advance(POLL_MS * 3 + 100);
    expect(getRun).toHaveBeenCalledTimes(3);
  });

  it('stops polling and shows an error when the run status cannot be loaded', async () => {
    const repository = await openEditor();
    const getRun = vi.spyOn(repository, 'getRun').mockRejectedValue(new Error('offline'));

    await clickRun();

    expect(screen.getByText("Couldn't load the run status")).toBeTruthy();
    expect(screen.queryByText('Running…')).toBeNull();
    const calls = getRun.mock.calls.length;
    await advance(POLL_MS * 3 + 100);
    expect(getRun.mock.calls.length).toBe(calls);
  });

  it('dismisses the error toast by itself', async () => {
    const repository = await openEditor();
    vi.spyOn(repository, 'getRun').mockRejectedValue(new Error('offline'));

    const dismiss = vi.spyOn(toast, 'dismiss');
    await clickRun();
    expect(screen.getByText("Couldn't load the run status")).toBeTruthy();

    expect(dismiss).not.toHaveBeenCalled();
    await advance(TOAST_MS + 100);
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it('dismisses a finished run toast by itself', async () => {
    await openEditor();

    const dismiss = vi.spyOn(toast, 'dismiss');
    await clickRun();
    expect(screen.getByText('Run succeeded')).toBeTruthy();

    expect(dismiss).not.toHaveBeenCalled();
    await advance(TOAST_MS + 100);
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
