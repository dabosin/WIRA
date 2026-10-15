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
import { INVALID_EDGE_MARKER_ID } from '../store/build-view';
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

  it('marks a node that has problems with a count badge', async () => {
    renderCanvas(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
        ],
        [edge('trigger', 'wait')],
      ),
    );

    expect(await screen.findByRole('img', { name: '1 problem' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /problems$/ })).toBeNull();
  });

  it('shows a warning icon and the count inside the badge', async () => {
    renderCanvas(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
        ],
        [edge('trigger', 'wait')],
      ),
    );

    const badge = await screen.findByRole('img', { name: '1 problem' });
    expect(badge.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(badge.textContent).toBe('1');
  });

  it('defines the invalid-edge arrowhead exactly once', async () => {
    renderCanvas(twoNodes());
    await screen.findByText('Condition');
    expect(document.querySelectorAll(`marker#${INVALID_EDGE_MARKER_ID}`)).toHaveLength(1);
  });

  it('removes the pulse once its animation ends', async () => {
    const { getStore } = renderCanvas(twoNodes());
    await screen.findByText('Condition');
    act(() => getStore().getState().focusNode('condition', { select: false }));
    const pulse = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.node-pulse');
      if (!found) throw new Error('no pulse yet');
      return found;
    });

    fireEvent.animationEnd(pulse, { animationName: 'something-else' });
    expect(document.querySelector('.node-pulse')).toBeTruthy();

    fireEvent.animationEnd(pulse, { animationName: 'node-pulse' });
    await waitFor(() => expect(document.querySelector('.node-pulse')).toBeNull());
    expect(getStore().getState().ui.pulse).toBeNull();
  });

  it('shows no badge on a node without problems', async () => {
    renderCanvas(twoNodes());
    await screen.findByText('Condition');
    // The condition has no rules yet (a warning); the trigger has none.
    expect(screen.getAllByRole('img', { name: /problem/ })).toHaveLength(1);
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

  it('starts a connection from the output handle when the add button is pressed', async () => {
    renderCanvas(twoNodes());
    const button = await screen.findByRole('button', { name: 'Add node to the True output' });
    const handle = document.querySelector(
      '.react-flow__handle.source[data-nodeid="condition"][data-handleid="true"]',
    );
    expect(handle).toBeTruthy();
    const received: MouseEvent[] = [];
    handle?.addEventListener('mousedown', (event) => {
      if (event instanceof MouseEvent) received.push(event);
    });

    fireEvent.pointerDown(button, { button: 0, clientX: 40, clientY: 50 });

    expect(received).toHaveLength(1);
    expect(received[0]?.clientX).toBe(40);
    expect(received[0]?.clientY).toBe(50);
    expect(received[0]?.button).toBe(0);
  });

  describe('add button', () => {
    async function renderWithButton() {
      const canvas = renderCanvas(twoNodes());
      const button = await screen.findByRole('button', { name: 'Add node to the False output' });
      // The palette starts open, which would make "stays closed" assertions meaningless.
      act(() => canvas.getStore().getState().closePalette());
      return { ...canvas, button };
    }

    it('opens the palette for its output on a keyboard click', async () => {
      const { getStore, button } = await renderWithButton();

      fireEvent.click(button);

      expect(getStore().getState().ui.palette).toMatchObject({
        open: true,
        target: { sourceId: 'condition', sourceHandle: 'false' },
      });
    });

    it('opens the palette on a pointer click that barely moves', async () => {
      const { getStore, button } = await renderWithButton();

      fireEvent.pointerDown(button, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.click(button, { detail: 1, clientX: 12, clientY: 11 });

      expect(getStore().getState().ui.palette).toMatchObject({
        open: true,
        target: { sourceId: 'condition', sourceHandle: 'false' },
      });
    });

    it('does not open the palette after a drag that ends on the button', async () => {
      const { getStore, button } = await renderWithButton();

      fireEvent.pointerDown(button, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.click(button, { detail: 1, clientX: 30, clientY: 0 });

      expect(getStore().getState().ui.palette.open).toBe(false);
    });

    it('does not start a connection for a secondary button', async () => {
      const { button } = await renderWithButton();
      const handle = document.querySelector(
        '.react-flow__handle.source[data-nodeid="condition"][data-handleid="false"]',
      );
      const received: Event[] = [];
      handle?.addEventListener('mousedown', (event) => received.push(event));

      fireEvent.pointerDown(button, { button: 2 });

      expect(received).toHaveLength(0);
    });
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
