import { describe, expect, it, vi } from 'vitest';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorDocument } from '../model/types';
import { HISTORY_LIMIT, createEditorStore, type EditorDeps } from './editor-store';

const triggerOnly = doc([node('trigger', 'manual-trigger')], [], { trigger: { x: 0, y: 0 } });

function setup(document: EditorDocument = triggerOnly, save = vi.fn<EditorDeps['save']>()) {
  let next = 0;
  const store = createEditorStore(
    { id: 'workflow-1', graph: document.graph, positions: document.positions },
    { save, createId: () => `id-${++next}` },
  );
  return { store, save };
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
    expect(state.ui.focus).toMatchObject({ nodeId: 'delay-id-1', mode: 'reveal' });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(state.document);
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

  it('saves after each command, in order, with the document as of that call', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    const afterFirst = store.getState().document;
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    const afterSecond = store.getState().document;

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenNthCalledWith(1, afterFirst);
    expect(save).toHaveBeenNthCalledWith(2, afterSecond);
    expect(afterFirst.graph.nodes).toHaveLength(2);
    expect(afterSecond.graph.nodes).toHaveLength(3);
  });

  it('saves on undo and redo with the restored document', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });

    store.getState().undo();
    expect(save).toHaveBeenLastCalledWith(triggerOnly);
    expect(save.mock.lastCall?.[0]).toBe(store.getState().document);

    store.getState().redo();
    expect(save).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenLastCalledWith(store.getState().document);
  });

  it('selects a node that was added, and undo clears the selection', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    const id = store.getState().document.graph.nodes.at(-1)?.id;
    expect(store.getState().ui.selectedNodeId).toBe(id);
    expect(store.getState().view.nodes.find((item) => item.id === id)?.selected).toBe(true);

    store.getState().undo();
    expect(store.getState().ui.selectedNodeId).toBeNull();
  });

  it('does not select anything for other commands', () => {
    const { store } = setup(
      doc([node('trigger', 'manual-trigger'), node('wait', 'delay')], [edge('trigger', 'wait')]),
    );
    store.getState().dispatch({ type: 'renameNode', nodeId: 'wait', name: 'Pause' });
    expect(store.getState().ui.selectedNodeId).toBeNull();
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
    expect(state.ui.focus).toBeNull();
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

const withDelay = () =>
  setup(
    doc(
      [
        node('trigger', 'manual-trigger'),
        { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
      ],
      [edge('trigger', 'wait')],
    ),
  );

describe('issues', () => {
  it('derives issues on creation and after every change', () => {
    const { store } = withDelay();
    expect(store.getState().issues.map((issue) => issue.code)).toEqual(['missing_parameter']);
    const flagged = store.getState().view.nodes.find((item) => item.id === 'wait');
    expect(flagged?.type === 'workflow' && flagged.data).toMatchObject({
      issueLevel: 'warning',
      issueCount: 1,
    });

    store.getState().dispatch({
      type: 'updateParameters',
      nodeId: 'wait',
      parameters: { amount: 2, unit: 'seconds' },
    });

    expect(store.getState().issues).toEqual([]);
    store.getState().undo();
    expect(store.getState().issues.map((issue) => issue.code)).toEqual(['missing_parameter']);
  });
});

describe('parameter edits and undo', () => {
  const edit = (amount: number) => ({
    type: 'updateParameters' as const,
    nodeId: 'wait',
    parameters: { amount, unit: 'seconds' },
  });

  it('records one history entry and one save per applied edit', () => {
    const { store, save } = withDelay();
    store.getState().dispatch(edit(1));
    store.getState().dispatch(edit(12));
    expect(store.getState().past).toHaveLength(2);
    expect(save).toHaveBeenCalledTimes(2);
    store.getState().undo();
    expect(store.getState().document.graph.nodes[1]?.parameters).toEqual({
      amount: 1,
      unit: 'seconds',
    });
  });

  it('bumps the history epoch on undo and redo only', () => {
    const { store } = withDelay();
    store.getState().dispatch(edit(1));
    expect(store.getState().historyEpoch).toBe(0);
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().historyEpoch).toBe(2);
  });
});

describe('focusNode and problems', () => {
  it('centres the node, selects it and aims at a field', () => {
    const { store } = withDelay();
    store.getState().openProblems();
    expect(store.getState().ui.problemsOpen).toBe(true);

    store.getState().focusNode('wait', { select: true, field: ['amount'] });

    const { ui } = store.getState();
    expect(ui.problemsOpen).toBe(false);
    expect(ui.selectedNodeId).toBe('wait');
    expect(ui.focus).toMatchObject({ nodeId: 'wait', mode: 'center' });
    expect(ui.focusField).toEqual({ nodeId: 'wait', path: ['amount'] });
    expect(ui.pulse?.nodeId).toBe('wait');
    const selected = store.getState().view.nodes.find((item) => item.id === 'wait');
    expect(selected?.selected).toBe(true);
  });

  it('does not select when asked only to focus, and repeats with a new nonce', () => {
    const { store } = withDelay();
    store.getState().focusNode('wait', { select: false });
    const first = store.getState().ui.focus?.nonce;
    expect(store.getState().ui.selectedNodeId).toBeNull();
    expect(store.getState().ui.focusField).toBeNull();
    store.getState().focusNode('wait', { select: false });
    expect(store.getState().ui.focus?.nonce).not.toBe(first);
  });

  it('clears the pulse', () => {
    const { store } = withDelay();
    store.getState().focusNode('wait', { select: false });
    expect(store.getState().ui.pulse?.nodeId).toBe('wait');
    store.getState().clearPulse();
    expect(store.getState().ui.pulse).toBeNull();
  });

  it('ignores a node that does not exist and clears the field request', () => {
    const { store } = withDelay();
    store.getState().focusNode('ghost', { select: true, field: ['x'] });
    expect(store.getState().ui.focus).toBeNull();
    store.getState().focusNode('wait', { select: true, field: ['amount'] });
    store.getState().clearFocusField();
    expect(store.getState().ui.focusField).toBeNull();
  });
});

describe('run watching', () => {
  it('keeps the running node list stable when it does not change', () => {
    const { store } = setup();
    store.getState().setActiveRun('run-1');
    store.getState().setRunningNodes(['a', 'b']);
    const before = store.getState().ui.runningNodeIds;
    store.getState().setRunningNodes(['a', 'b']);
    expect(store.getState().ui.runningNodeIds).toBe(before);
  });

  it('clears the running nodes when the run is cleared', () => {
    const { store } = setup();
    store.getState().setActiveRun('run-1');
    store.getState().setRunningNodes(['a']);
    store.getState().setActiveRun(null);
    expect(store.getState().ui.runningNodeIds).toEqual([]);
    expect(store.getState().ui.activeRunId).toBeNull();
  });
});
