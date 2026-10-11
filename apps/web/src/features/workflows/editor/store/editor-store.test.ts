import { describe, expect, it, vi } from 'vitest';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorDocument } from '../model/types';
import { HISTORY_LIMIT, createEditorStore, type EditorDeps } from './editor-store';

const triggerOnly = doc([node('trigger', 'manual-trigger')], [], { trigger: { x: 0, y: 0 } });

function setup(
  document: EditorDocument = triggerOnly,
  save = vi.fn<EditorDeps['save']>(async () => {}),
) {
  let next = 0;
  const store = createEditorStore(
    { id: 'workflow-1', graph: document.graph, positions: document.positions },
    { save, createId: () => `id-${++next}` },
  );
  return { store, save };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushPromises() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createEditorStore', () => {
  it('fills in missing positions without history or saving', () => {
    const { store, save } = setup({
      ...doc(
        [node('trigger', 'manual-trigger'), node('delay', 'delay')],
        [edge('trigger', 'delay')],
      ),
      positions: {},
    });
    expect(store.getState().document.positions).toEqual({
      trigger: { x: 0, y: 0 },
      delay: { x: 324, y: 0 },
    });
    expect(store.getState().past).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('dispatch', () => {
  it('applies a command, records history, focuses the new node and saves once', () => {
    const { store, save } = setup();
    expect(
      store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true }),
    ).toBe(true);
    const state = store.getState();
    expect(state.document.graph.nodes.map((item) => item.id)).toEqual(['trigger', 'delay-id-1']);
    expect(state.past).toHaveLength(1);
    expect(state.view.nodes.some((item) => item.id === 'delay-id-1')).toBe(true);
    expect(state.ui.focusNodeId).toBe('delay-id-1');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      id: 'workflow-1',
      graph: state.document.graph,
      positions: state.document.positions,
    });
  });

  it('ignores a rejected command', () => {
    const { store, save } = setup();
    const before = store.getState();
    expect(before.dispatch({ type: 'deleteNode', nodeId: 'trigger' })).toBe(false);
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().past).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it('caps the history', () => {
    const { store } = setup();
    for (let step = 1; step <= HISTORY_LIMIT + 5; step += 1) {
      store
        .getState()
        .dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: step * 12, y: 0 } });
    }
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
  });

  it('reports a failed save and recovers on the next one', async () => {
    const save = vi
      .fn<EditorDeps['save']>()
      .mockRejectedValueOnce(new Error('quota exceeded'))
      .mockResolvedValue(undefined);
    const { store } = setup(triggerOnly, save);
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('error'));
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('saved'));
  });

  it('saves after each command, in order, with the document as of that call', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    const afterFirst = store.getState().document;
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    const afterSecond = store.getState().document;

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(1, {
      id: 'workflow-1',
      graph: afterFirst.graph,
      positions: afterFirst.positions,
    });
    expect(save).toHaveBeenNthCalledWith(2, {
      id: 'workflow-1',
      graph: afterSecond.graph,
      positions: afterSecond.positions,
    });
    expect(afterFirst.graph.nodes).toHaveLength(2);
    expect(afterSecond.graph.nodes).toHaveLength(3);
  });

  it('keeps the newest save result when an older save fails afterwards', async () => {
    const first = deferred();
    const second = deferred();
    const save = vi
      .fn<EditorDeps['save']>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { store } = setup(triggerOnly, save);
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });

    second.resolve();
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('saved'));
    first.reject(new Error('stale failure'));
    await flushPromises();
    expect(store.getState().saveStatus).toBe('saved');
  });

  it('keeps the newest save result when an older save succeeds afterwards', async () => {
    const first = deferred();
    const second = deferred();
    const save = vi
      .fn<EditorDeps['save']>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { store } = setup(triggerOnly, save);
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });

    second.reject(new Error('latest failure'));
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('error'));
    first.resolve();
    await flushPromises();
    expect(store.getState().saveStatus).toBe('error');
  });
});

describe('view changes', () => {
  it('keeps drag positions in the view until moveNode commits them', () => {
    const { store } = setup();
    store
      .getState()
      .onNodesChange([
        { type: 'position', id: 'trigger', position: { x: 100, y: 50 }, dragging: true },
      ]);
    let state = store.getState();
    expect(state.document.positions.trigger).toEqual({ x: 0, y: 0 });
    expect(state.view.nodes.find((item) => item.id === 'trigger')?.position).toEqual({
      x: 100,
      y: 50,
    });
    expect(state.view.nodes.find((item) => item.id === 'add:trigger:')?.position).toEqual({
      x: 384,
      y: 72,
    });
    expect(state.past).toEqual([]);

    state.dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: 100, y: 50 } });
    state = store.getState();
    expect(state.document.positions.trigger).toEqual({ x: 96, y: 48 });
    expect(state.past).toHaveLength(1);
  });

  it('puts the view back when a drag snaps to the same cell', () => {
    const { store, save } = setup();
    store
      .getState()
      .onNodesChange([
        { type: 'position', id: 'trigger', position: { x: 5, y: 3 }, dragging: true },
      ]);
    expect(
      store.getState().dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: 5, y: 3 } }),
    ).toBe(false);
    expect(store.getState().view.nodes.find((item) => item.id === 'trigger')?.position).toEqual({
      x: 0,
      y: 0,
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('ignores remove changes from React Flow', () => {
    const { store } = setup();
    store.getState().onNodesChange([{ type: 'remove', id: 'trigger' }]);
    const state = store.getState();
    expect(state.view.nodes.some((item) => item.id === 'trigger')).toBe(true);
    expect(state.document.graph.nodes.map((item) => item.id)).toEqual(['trigger']);
    expect(state.past).toEqual([]);
  });

  it('applies edge selection to the view and ignores other edge changes', () => {
    const { store, save } = setup(
      doc([node('trigger', 'manual-trigger'), node('delay', 'delay')], [edge('trigger', 'delay')]),
    );
    const edgeId = 'trigger->delay';
    const selected = () => store.getState().view.edges.find((item) => item.id === edgeId)?.selected;

    store.getState().onEdgesChange([{ type: 'select', id: edgeId, selected: true }]);
    expect(selected()).toBe(true);

    store.getState().onEdgesChange([{ type: 'remove', id: edgeId }]);
    expect(store.getState().view.edges.some((item) => item.id === edgeId)).toBe(true);
    expect(selected()).toBe(true);
    expect(store.getState().document.graph.edges).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('syncs selection from React Flow and clears it when the palette opens', () => {
    const { store } = setup();
    store.getState().onNodesChange([{ type: 'select', id: 'trigger', selected: true }]);
    expect(store.getState().ui.selectedNodeId).toBe('trigger');

    store.getState().openPalette();
    expect(store.getState().ui.selectedNodeId).toBeNull();
    expect(store.getState().view.nodes.find((item) => item.id === 'trigger')?.selected).toBe(false);
  });
});

describe('undo and redo', () => {
  it('restores snapshots, saves each time and drops redo after a new command', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    const added = store.getState().document;

    store.getState().undo();
    expect(store.getState().document.graph.nodes).toHaveLength(1);
    expect(store.getState().future).toEqual([added]);

    store.getState().redo();
    expect(store.getState().document).toBe(added);
    expect(save).toHaveBeenCalledTimes(3);

    store.getState().undo();
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    expect(store.getState().future).toEqual([]);
  });

  it('drops the selection when undo removes the selected node', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    store.getState().selectNode('delay-id-1');
    expect(store.getState().view.nodes.find((item) => item.id === 'delay-id-1')?.selected).toBe(
      true,
    );
    store.getState().undo();
    expect(store.getState().ui.selectedNodeId).toBeNull();
  });
});

describe('undo and redo edge cases', () => {
  it('clears a pending delete when undo removes that node', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    store.getState().requestDelete('delay-id-1');
    store.getState().undo();
    expect(store.getState().ui.pendingDeleteNodeId).toBeNull();
  });

  it('caps the history while redoing', () => {
    const { store } = setup();
    const moves = HISTORY_LIMIT + 5;
    for (let step = 1; step <= moves; step += 1) {
      store
        .getState()
        .dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: step * 12, y: 0 } });
    }
    while (store.getState().past.length > 0) store.getState().undo();
    expect(store.getState().future).toHaveLength(HISTORY_LIMIT);

    let longest = 0;
    while (store.getState().future.length > 0) {
      store.getState().redo();
      longest = Math.max(longest, store.getState().past.length);
    }
    expect(longest).toBe(HISTORY_LIMIT);
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('palette and deletion', () => {
  it('adds from the palette at the chosen output and clears the target', () => {
    const { store } = setup(
      doc([node('condition', 'condition')], [], { condition: { x: 0, y: 0 } }),
    );
    store.getState().openPalette({ sourceId: 'condition', sourceHandle: 'false' });
    store.getState().addFromPalette('delay');
    const state = store.getState();
    expect(state.document.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'condition', sourceHandle: 'false', target: 'delay-id-1' },
    ]);
    expect(state.ui.palette).toEqual({ open: true, target: null });
  });

  it('auto-connects a palette add without a target', () => {
    const { store } = setup();
    store.getState().addFromPalette('delay');
    expect(store.getState().document.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'trigger', target: 'delay-id-1' },
    ]);
  });

  it('deletes a node after confirmation and clears stale UI state', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    store.getState().requestDelete('delay-id-1');
    expect(store.getState().ui.pendingDeleteNodeId).toBe('delay-id-1');

    store.getState().confirmDelete();
    const state = store.getState();
    expect(state.ui.pendingDeleteNodeId).toBeNull();
    expect(state.ui.focusNodeId).toBeNull();
    expect(state.document.graph.nodes.map((item) => item.id)).toEqual(['trigger']);
  });

  it('cancels a delete request for the trigger without changing anything', () => {
    const { store, save } = setup();
    const before = store.getState().document;
    store.getState().requestDelete('trigger');
    store.getState().confirmDelete();
    const state = store.getState();
    expect(state.ui.pendingDeleteNodeId).toBeNull();
    expect(state.document).toBe(before);
    expect(state.past).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it('drops the palette target when undo removes its source node', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    store.getState().openPalette({ sourceId: 'delay-id-1' });
    expect(store.getState().ui.palette.target).toEqual({ sourceId: 'delay-id-1' });
    store.getState().undo();
    expect(store.getState().ui.palette).toEqual({ open: true, target: null });
  });

  it('drops the palette target once its output is no longer open', () => {
    const { store } = setup();
    store.getState().openPalette({ sourceId: 'trigger' });
    expect(store.getState().ui.palette.target).toEqual({ sourceId: 'trigger' });
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    expect(store.getState().ui.palette).toEqual({ open: true, target: null });
  });
});
