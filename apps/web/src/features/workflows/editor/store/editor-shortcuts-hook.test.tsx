// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doc, node } from '../model/test-fixtures';
import type { EditorStore } from './editor-store';
import { useEditorShortcuts } from './editor-shortcuts';
import { EditorStoreProvider, useEditorStoreApi } from './editor-store-context';

afterEach(cleanup);

function Harness({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  useEditorShortcuts();
  return null;
}

function renderHarness() {
  let store: EditorStore | undefined;
  render(
    <EditorStoreProvider
      initial={{ id: 'workflow-1', ...doc([node('trigger', 'manual-trigger')]) }}
      deps={{ save: vi.fn(async () => {}) }}
    >
      <Harness
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  if (!store) throw new Error('harness has not run');
  return store;
}

describe('useEditorShortcuts', () => {
  it('undoes on Ctrl+Z', () => {
    const store = renderHarness();
    act(() => {
      store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    });
    expect(store.getState().document.graph.nodes).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    expect(store.getState().document.graph.nodes).toHaveLength(1);
  });

  it('ignores undo and redo while the delete dialog is open', () => {
    const store = renderHarness();
    act(() => {
      store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
      store.getState().requestDelete(store.getState().document.graph.nodes[1]?.id ?? '');
    });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(store.getState().document.graph.nodes).toHaveLength(2);
    expect(store.getState().ui.pendingDeleteNodeId).not.toBeNull();

    act(() => store.getState().cancelDelete());
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(store.getState().document.graph.nodes).toHaveLength(1);

    act(() => {
      store.getState().requestDelete('trigger');
    });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(store.getState().document.graph.nodes).toHaveLength(1);
  });
});
