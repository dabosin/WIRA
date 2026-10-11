// @vitest-environment happy-dom

import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockReactFlow } from '../../../../test/react-flow-mock';
import { NODE_TYPE_MIME } from '../dnd';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { WorkflowCanvas } from './workflow-canvas';

beforeAll(mockReactFlow);
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderCanvas(document: ReturnType<typeof doc>) {
  const save = vi.fn(async () => {});
  let store: EditorStore | undefined;
  render(
    <div style={{ width: 800, height: 600 }}>
      <EditorStoreProvider initial={{ id: 'workflow-1', ...document }} deps={{ save }}>
        <WorkflowCanvas />
        <StoreProbe
          onStore={(value) => {
            store = value;
          }}
        />
      </EditorStoreProvider>
    </div>,
  );
  return {
    save,
    getStore(): EditorStore {
      if (!store) throw new Error('store probe has not run');
      return store;
    },
  };
}

function dropData(types: string[], data: Record<string, string> = {}) {
  return {
    types,
    dropEffect: 'none',
    getData: (type: string) => data[type] ?? '',
  };
}

const twoNodes = () =>
  doc(
    [node('trigger', 'manual-trigger'), node('condition', 'condition')],
    [edge('trigger', 'condition')],
  );

describe('WorkflowCanvas', () => {
  it('renders the workflow nodes and the delete action for deletable ones', async () => {
    renderCanvas(twoNodes());

    expect(await screen.findByText('Manual trigger')).toBeTruthy();
    expect(screen.getByText('Condition')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Condition' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete Manual trigger' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('requests deletion when the delete action is clicked', async () => {
    const { getStore } = renderCanvas(twoNodes());
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Condition' }));
    expect(getStore().getState().ui.pendingDeleteNodeId).toBe('condition');
  });

  it('renders a node of an unknown type such as "constructor" with the fallback', async () => {
    renderCanvas(doc([node('trigger', 'manual-trigger'), node('odd', 'constructor')]));
    expect(await screen.findByText('constructor')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete constructor' })).toBeTruthy();
  });

  it('commits a keyboard move as an undoable moveNode', async () => {
    const { getStore, save } = renderCanvas(twoNodes());
    await screen.findByText('Condition');
    const before = getStore().getState().document.positions['condition'];
    expect(before).toBeDefined();

    act(() => getStore().getState().selectNode('condition'));
    const element = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-id="condition"]');
      if (!found || !found.classList.contains('selected')) throw new Error('not selected yet');
      return found;
    });
    fireEvent.keyDown(element, { key: 'ArrowRight' });

    await waitFor(() => expect(getStore().getState().past).toHaveLength(1));
    const after = getStore().getState().document.positions['condition'];
    expect(after).toEqual({ x: (before?.x ?? 0) + 12, y: before?.y });
    expect(save).toHaveBeenCalledTimes(1);

    act(() => getStore().getState().undo());
    expect(getStore().getState().document.positions['condition']).toEqual(before);
  });

  it('adds a node when a palette item is dropped on the canvas', async () => {
    const { getStore } = renderCanvas(twoNodes());
    await screen.findByText('Condition');
    const pane = screen.getByTestId('rf__wrapper');
    const dataTransfer = dropData([NODE_TYPE_MIME], { [NODE_TYPE_MIME]: 'delay' });

    const dragOver = createEvent.dragOver(pane, { dataTransfer });
    const notCancelled = fireEvent(pane, dragOver);
    expect(notCancelled).toBe(false);
    expect((dragOver as DragEvent).dataTransfer?.dropEffect).toBe('move');

    fireEvent.drop(pane, { dataTransfer, clientX: 5000, clientY: 5000 });
    const types = getStore()
      .getState()
      .document.graph.nodes.map((item) => item.type);
    expect(types).toEqual(['manual-trigger', 'condition', 'delay']);
  });

  it('ignores drags that do not carry a node type', async () => {
    const { getStore } = renderCanvas(twoNodes());
    await screen.findByText('Condition');
    const pane = screen.getByTestId('rf__wrapper');
    const dataTransfer = dropData(['text/plain'], { 'text/plain': 'hello' });

    expect(fireEvent.dragOver(pane, { dataTransfer })).toBe(true);
    expect(fireEvent.drop(pane, { dataTransfer })).toBe(true);
    expect(getStore().getState().document.graph.nodes).toHaveLength(2);
  });
});
