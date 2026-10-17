// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../api';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { renderApp } from '../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openEditor(repository = createFakeWorkflowRepository()) {
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

function button(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

describe('header actions', () => {
  it('publishes the draft and updates the badge', async () => {
    await openEditor();
    expect(screen.getByText('Not published')).toBeTruthy();

    fireEvent.click(button('Publish'));

    expect(await screen.findByText('Published version 1')).toBeTruthy();
    expect(await screen.findByText('Published · v1')).toBeTruthy();
  });

  it('shows unpublished changes after an edit to a published draft', async () => {
    await openEditor();
    fireEvent.click(button('Publish'));
    await screen.findByText('Published · v1');

    fireEvent.click(paletteItem(/^Delay/));

    expect(await screen.findByText('Unpublished changes')).toBeTruthy();
  });

  it('lists graph issues when publishing fails validation', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });

    fireEvent.click(button('Publish'));

    expect(await screen.findByText("Can't publish")).toBeTruthy();
    // The toast and the problems list both say it.
    expect((await screen.findAllByText(/needs exactly one trigger/)).length).toBeGreaterThanOrEqual(
      2,
    );
    expect(screen.getByText('Not published')).toBeTruthy();
  });

  it('opens the problems list when running fails validation', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });
    expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull();

    fireEvent.click(button('Run'));

    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
  });

  it('opens the problems list when publishing fails validation', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });
    expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull();

    fireEvent.click(button('Publish'));

    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
  });

  it('saves pending edits before publishing', async () => {
    const { repository } = await openEditor();
    const saveDraft = vi.spyOn(repository, 'saveDraft');
    const publish = vi.spyOn(repository, 'publish');
    fireEvent.click(paletteItem(/^Delay/));

    fireEvent.click(button('Publish'));

    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(saveDraft.mock.invocationCallOrder[0]).toBeLessThan(
      publish.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('test-runs the draft with an empty payload and reports the result', async () => {
    const { repository, created } = await openEditor();
    const startTestRun = vi.spyOn(repository, 'startTestRun');

    fireEvent.click(button('Run'));

    expect(await screen.findByText('Run succeeded')).toBeTruthy();
    expect(startTestRun).toHaveBeenCalledWith(created.id, { triggerPayload: {} });
  });

  it('shows the failure message of a failed run', async () => {
    const { repository } = await openEditor();
    const getRun = repository.getRun.bind(repository);
    vi.spyOn(repository, 'getRun').mockImplementation(async (id) => ({
      ...(await getRun(id)),
      status: 'failed',
      error: { message: 'transform blew up' },
    }));

    fireEvent.click(button('Run'));

    expect(await screen.findByText('Run failed: transform blew up')).toBeTruthy();
  });

  it('points at the worker when the run cannot start', async () => {
    const { repository } = await openEditor();
    vi.spyOn(repository, 'startTestRun').mockRejectedValue(
      new ApiError(503, { message: 'unavailable' }, 'POST failed with status 503'),
    );

    fireEvent.click(button('Run'));

    expect(await screen.findByText("Couldn't start the run. Is the worker running?")).toBeTruthy();
  });

  it('keeps Run disabled until the test run finishes', async () => {
    const { repository } = await openEditor();
    const real = repository.getRun.bind(repository);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(repository, 'getRun').mockImplementation(async (id) => {
      await gate;
      return real(id);
    });

    fireEvent.click(button('Run'));

    await waitFor(() => expect(screen.getByText('Running…')).toBeTruthy());
    expect(button('Run').disabled).toBe(true);

    release();

    await waitFor(() => expect(button('Run').disabled).toBe(false));
  });

  it('disables Publish and Run after a conflict', async () => {
    const { repository, created } = await openEditor();
    repository.saveFromElsewhere(created.id, created.draftGraph);

    fireEvent.click(paletteItem(/^Delay/));

    await screen.findByText('Changed elsewhere');
    expect(button('Publish').disabled).toBe(true);
    expect(button('Run').disabled).toBe(true);
  });
});
