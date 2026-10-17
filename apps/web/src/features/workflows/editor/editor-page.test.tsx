// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { renderApp } from '../../../test/render-app';
import type { WorkflowRepository } from '../repository/workflow-repository';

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

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

async function savedNodeTypes(repository: WorkflowRepository, id: string) {
  return (await repository.get(id))?.draftGraph.nodes.map((item) => item.type);
}

describe('EditorPage', () => {
  it('adds a node from the palette and saves it', async () => {
    const { repository, created } = await openEditor();

    fireEvent.click(paletteItem(/^Delay/));

    await waitFor(async () => {
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger', 'delay']);
      expect((await repository.get(created.id))?.draftGraph.edges).toHaveLength(1);
    });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('opens the details panel of a node that was just added', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    expect(await screen.findByRole('complementary', { name: 'Node details' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
  });

  it('deletes a node after confirmation', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Merge?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Merge' })).toBeNull());
    await waitFor(async () =>
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger']),
    );
  });

  it('keeps the node when the delete dialog is cancelled', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Delete Merge' })).toBeTruthy();
  });

  it('undoes with the keyboard shortcut and saves the result', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Delay' })).toBeNull());
    await waitFor(async () =>
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger']),
    );
  });

  it('shows the loading state first', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    renderApp(`/workflows/${created.id}`, repository);

    expect(await screen.findByText('Loading workflow…')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Lead pipeline' })).toBeTruthy();
  });

  it('shows the details panel for a selected node and brings the palette back on close', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    const card = (await screen.findByRole('button', { name: 'Delete Delay' })).closest(
      '.react-flow__node',
    );
    if (!card) throw new Error('the Delay node is not rendered');

    fireEvent.click(card);

    const details = await screen.findByRole('complementary', { name: 'Node details' });
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
    fireEvent.click(within(details).getByRole('button', { name: 'Close details' }));
    expect(await screen.findByRole('complementary', { name: 'Node palette' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
  });

  it('shows the palette in one click on "Nodes" while a node is selected', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    const card = (await screen.findByRole('button', { name: 'Delete Delay' })).closest(
      '.react-flow__node',
    );
    if (!card) throw new Error('the Delay node is not rendered');
    fireEvent.click(card);
    await screen.findByRole('complementary', { name: 'Node details' });
    const toggle = screen.getByRole('button', { name: 'Nodes' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);

    expect(await screen.findByRole('complementary', { name: 'Node palette' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('closes and reopens the palette from the header toggle', async () => {
    await openEditor();
    const toggle = screen.getByRole('button', { name: 'Nodes' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(screen.getByRole('complementary', { name: 'Node palette' })).toBeTruthy();
  });

  it('reports a failed save in the header until the next save succeeds', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    vi.spyOn(repository, 'saveDraft').mockRejectedValueOnce(new Error('offline'));
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(paletteItem(/^Delay/));
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't save");

    fireEvent.click(screen.getByRole('button', { name: 'Nodes' }));
    fireEvent.click(paletteItem(/^Merge/));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(await savedNodeTypes(repository, created.id)).toEqual([
      'manual-trigger',
      'delay',
      'merge',
    ]);
  });

  it('stops saving and offers a reload when the draft changed elsewhere', async () => {
    const { repository, created } = await openEditor();
    repository.saveFromElsewhere(created.id, created.draftGraph);
    const saveDraft = vi.spyOn(repository, 'saveDraft');

    fireEvent.click(paletteItem(/^Delay/));

    expect((await screen.findByRole('alert')).textContent).toContain('Changed elsewhere');
    fireEvent.click(screen.getByRole('button', { name: 'Nodes' }));
    fireEvent.click(paletteItem(/^Merge/));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saveDraft).toHaveBeenCalledTimes(1);

    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows "Saving…" while a save is in flight', async () => {
    const { repository } = await openEditor();
    const saveDraft = repository.saveDraft.bind(repository);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(repository, 'saveDraft').mockImplementationOnce(async (...args) => {
      await gate;
      return saveDraft(...args);
    });

    fireEvent.click(paletteItem(/^Delay/));
    // 'Saving…' also shows while the debounce waits, so check the request itself is held open.
    await waitFor(() => expect(spy).toHaveBeenCalledOnce());
    expect(await screen.findByText('Saving…')).toBeTruthy();

    release();
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('sends a save the debounce still holds when the editor is left', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    const saveDraft = vi.spyOn(repository, 'saveDraft');
    // A debounce far longer than the test: only the unmount flush can send the edit.
    const view = renderApp(`/workflows/${created.id}`, repository, { debounceMs: 60_000 });
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(paletteItem(/^Delay/));
    expect(saveDraft).not.toHaveBeenCalled();
    view.unmount();

    await waitFor(() => expect(saveDraft).toHaveBeenCalledOnce());
    expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger', 'delay']);
  });

  it('does not cache a save that finishes after the editor was left', async () => {
    const { repository, created } = await openEditor();
    const saveDraft = repository.saveDraft.bind(repository);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(repository, 'saveDraft').mockImplementationOnce(async (...args) => {
      await gate;
      return saveDraft(...args);
    });
    fireEvent.click(paletteItem(/^Delay/));
    await waitFor(() => expect(spy).toHaveBeenCalledOnce());

    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    await screen.findByRole('link', { name: 'Lead pipeline' });
    release();
    await waitFor(() => expect(spy).toHaveReturned());
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Another tab saved a node after our save landed.
    repository.saveFromElsewhere(created.id, {
      ...created.draftGraph,
      nodes: [
        ...created.draftGraph.nodes,
        { id: 'merge-external', type: 'merge', typeVersion: 1, parameters: {} },
      ],
    });

    fireEvent.click(screen.getByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Merge' })).toBeTruthy();
  });

  it('opens a workflow without positions laid out and saves nothing until the first edit', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({
      name: 'Imported',
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
          { id: 'wait', type: 'delay', typeVersion: 1, parameters: {} },
        ],
        edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
      },
    });
    const saveDraft = vi.spyOn(repository, 'saveDraft');
    const patchLayout = vi.spyOn(repository, 'patchLayout');

    renderApp(`/workflows/${created.id}`, repository);

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(patchLayout).not.toHaveBeenCalled();

    fireEvent.click(paletteItem(/^Merge/));
    await waitFor(async () =>
      expect(
        Object.keys((await repository.get(created.id))?.draftLayout.positions ?? {}),
      ).toHaveLength(3),
    );
  });

  it('shows the saved graph when the editor is entered again', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });
    await screen.findByText('Saved');

    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('re-reads the server when the editor is entered again', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    await screen.findByRole('link', { name: 'Lead pipeline' });
    // Another tab saved a node in the meantime.
    repository.saveFromElsewhere(created.id, {
      ...created.draftGraph,
      nodes: [
        ...created.draftGraph.nodes,
        { id: 'delay-external', type: 'delay', typeVersion: 1, parameters: {} },
      ],
    });

    fireEvent.click(screen.getByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('shows a not-found state for an unknown id', async () => {
    renderApp('/workflows/missing', createFakeWorkflowRepository());
    expect(await screen.findByRole('heading', { name: 'Workflow not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to workflows' })).toBeTruthy();
  });
});
