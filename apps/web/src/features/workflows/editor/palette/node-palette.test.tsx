// @vitest-environment happy-dom

import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NODE_TYPE_MIME } from '../dnd';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { NodePalette } from './node-palette';

afterEach(cleanup);

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderPalette() {
  let store: EditorStore | undefined;
  render(
    <EditorStoreProvider
      initial={{
        id: 'workflow-1',
        ...doc(
          [node('trigger', 'manual-trigger'), node('condition', 'condition')],
          [edge('trigger', 'condition')],
        ),
      }}
      deps={{ save: vi.fn(async () => {}) }}
    >
      <NodePalette />
      <StoreProbe
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  return () => {
    if (!store) throw new Error('store probe has not run');
    return store;
  };
}

describe('NodePalette', () => {
  it('lists Transform in the Data group', () => {
    renderPalette();
    expect(screen.getByRole('heading', { name: 'Data' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Transform/ })).toBeTruthy();
  });

  it('starts a move drag that carries the node type', () => {
    renderPalette();
    const item = screen.getByRole('button', { name: /^Delay/ });
    const setData = vi.fn();
    // Testing Library copies `dataTransfer` onto the event, so read the value back from the event.
    const event = createEvent.dragStart(item, {
      dataTransfer: { setData, setDragImage: vi.fn(), effectAllowed: 'none' },
    });

    fireEvent(item, event);

    expect(setData).toHaveBeenCalledWith(NODE_TYPE_MIME, 'delay');
    expect((event as DragEvent).dataTransfer?.effectAllowed).toBe('move');
  });

  it('is draggable without being a native <button>, which Firefox cannot drag', () => {
    renderPalette();
    const item = screen.getByRole('button', { name: /^Delay/ });
    expect(item.tagName).not.toBe('BUTTON');
    expect(item.getAttribute('draggable')).toBe('true');
  });

  it.each(['Enter', ' '])('adds the node from the keyboard with %j', (key) => {
    const getStore = renderPalette();
    const item = screen.getByRole('button', { name: /^Delay/ });
    expect(item.tabIndex).toBe(0);

    const event = createEvent.keyDown(item, { key });
    fireEvent(item, event);

    expect(event.defaultPrevented).toBe(true);
    expect(
      getStore()
        .getState()
        .document.graph.nodes.map((n) => n.type),
    ).toContain('delay');
  });

  it('ignores other keys', () => {
    const getStore = renderPalette();
    const before = getStore().getState().document.graph.nodes.length;

    fireEvent.keyDown(screen.getByRole('button', { name: /^Delay/ }), { key: 'a' });

    expect(getStore().getState().document.graph.nodes).toHaveLength(before);
  });

  it('names the output a new node will attach to', () => {
    const getStore = renderPalette();
    expect(screen.queryByText(/Attaching after/)).toBeNull();

    act(() => getStore().getState().openPalette({ sourceId: 'condition', sourceHandle: 'true' }));

    expect(screen.getByText('Attaching after Condition (True)')).toBeTruthy();
  });

  it('attaches the added node to the chosen output and clears the banner', () => {
    const getStore = renderPalette();
    act(() => getStore().getState().openPalette({ sourceId: 'condition', sourceHandle: 'false' }));

    fireEvent.click(screen.getByRole('button', { name: /^Delay/ }));

    const { edges } = getStore().getState().document.graph;
    expect(edges.at(-1)).toMatchObject({ source: 'condition', sourceHandle: 'false' });
    expect(screen.queryByText(/Attaching after/)).toBeNull();
  });
});
