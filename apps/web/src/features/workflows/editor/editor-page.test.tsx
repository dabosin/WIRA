// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { renderApp } from '../../../test/render-app';
import { createLocalStorageWorkflowRepository } from '../repository/local-storage-repository';
import type { WorkflowRepository } from '../repository/stored-workflow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const repository = createLocalStorageWorkflowRepository(memoryStorage());
  const created = await repository.create('Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

describe('EditorPage', () => {
  it('adds a node from the palette and saves it', async () => {
    const { repository, created } = await openEditor();

    fireEvent.click(paletteItem(/^Delay/));

    await waitFor(async () => {
      const saved = await repository.get(created.id);
      expect(saved?.graph.nodes.map((item) => item.type)).toEqual(['manual-trigger', 'delay']);
      expect(saved?.graph.edges).toHaveLength(1);
    });
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('deletes a node after confirmation', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Merge?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Merge' })).toBeNull());
    await waitFor(async () => {
      const saved = await repository.get(created.id);
      expect(saved?.graph.nodes.map((item) => item.type)).toEqual(['manual-trigger']);
    });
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
    await waitFor(async () => {
      const saved = await repository.get(created.id);
      expect(saved?.graph.nodes.map((item) => item.type)).toEqual(['manual-trigger']);
    });
  });

  it('shows the loading state first', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const created = await repository.create('Lead pipeline');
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
    const inner = createLocalStorageWorkflowRepository(memoryStorage());
    const created = await inner.create('Lead pipeline');
    const save = vi
      .fn<WorkflowRepository['save']>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockImplementation((input) => inner.save(input));
    renderApp(`/workflows/${created.id}`, { ...inner, save });
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(paletteItem(/^Delay/));
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't save");

    fireEvent.click(paletteItem(/^Merge/));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('shows the saved graph when the editor is entered again', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });

    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('re-reads storage when the editor is entered again', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Lead pipeline' }));
    await screen.findByRole('heading', { name: 'Lead pipeline' });
    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    await screen.findByRole('link', { name: 'Lead pipeline' });
    // Another tab saved a node in the meantime.
    await repository.save({
      id: created.id,
      graph: {
        ...created.graph,
        nodes: [
          ...created.graph.nodes,
          { id: 'delay-external', type: 'delay', typeVersion: 1, parameters: {} },
        ],
      },
      positions: { ...created.positions, 'delay-external': { x: 300, y: 0 } },
    });

    fireEvent.click(screen.getByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('shows a not-found state for an unknown id', async () => {
    renderApp('/workflows/missing', createLocalStorageWorkflowRepository(memoryStorage()));
    expect(await screen.findByRole('heading', { name: 'Workflow not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to workflows' })).toBeTruthy();
  });
});
