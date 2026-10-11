import type { WorkflowGraph } from '@wira/contracts';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyCommand, type EditorCommand } from '../model/commands';
import { withFallbackPositions } from '../model/fallback-layout';
import { isOpenOutput } from '../model/outputs';
import type { AddTarget, EditorDocument, XYPosition } from '../model/types';
import {
  buildView,
  movePlaceholders,
  type EditorFlowEdge,
  type EditorFlowNode,
  type EditorView,
} from './build-view';

export const HISTORY_LIMIT = 50;

export interface EditorSnapshot {
  id: string;
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

export interface EditorDeps {
  save: (snapshot: EditorSnapshot) => Promise<void>;
  createId?: () => string;
}

export interface EditorUiState {
  selectedNodeId: string | null;
  palette: { open: boolean; target: AddTarget | null };
  pendingDeleteNodeId: string | null;
  focusNodeId: string | null;
}

export interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
  view: EditorView;
  ui: EditorUiState;
  saveStatus: 'saved' | 'error';
  dispatch: (command: EditorCommand) => boolean;
  undo: () => void;
  redo: () => void;
  onNodesChange: (changes: NodeChange<EditorFlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorFlowEdge>[]) => void;
  selectNode: (nodeId: string | null) => void;
  openPalette: (target?: AddTarget | null) => void;
  closePalette: () => void;
  addFromPalette: (nodeType: string) => void;
  requestDelete: (nodeId: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;
  clearFocus: () => void;
}

export type EditorStore = StoreApi<EditorState>;

type HistoryState = Pick<EditorState, 'document' | 'past' | 'future'>;

function withSelection(view: EditorView, nodeId: string | null): EditorView {
  return {
    ...view,
    nodes: view.nodes.map((item) =>
      Boolean(item.selected) === (item.id === nodeId)
        ? item
        : { ...item, selected: item.id === nodeId },
    ),
  };
}

export function createEditorStore(initial: EditorSnapshot, deps: EditorDeps): EditorStore {
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const document = withFallbackPositions({ graph: initial.graph, positions: initial.positions });

  return createStore<EditorState>()((set, get) => {
    let latestSave = 0;

    /**
     * Saves immediately after every accepted change, so several can be in flight at once.
     * Only the newest one reports a status: a slow older save that settles late must not overwrite it.
     */
    async function persist(): Promise<void> {
      const { workflowId, document: current } = get();
      latestSave += 1;
      const sequence = latestSave;
      let status: EditorState['saveStatus'] = 'saved';
      try {
        await deps.save({ id: workflowId, graph: current.graph, positions: current.positions });
      } catch {
        status = 'error';
      }
      if (sequence === latestSave) set({ saveStatus: status });
    }

    /** Applies a new history state, rebuilds the view, drops UI state that points at removed nodes, and saves. */
    function commit(next: HistoryState, focusNodeId?: string | null): void {
      set((state) => {
        const nodeIds = new Set(next.document.graph.nodes.map((item) => item.id));
        const keep = (id: string | null) => (id !== null && nodeIds.has(id) ? id : null);
        const { target } = state.ui.palette;
        return {
          ...next,
          view: buildView(next.document, state.view),
          ui: {
            selectedNodeId: keep(state.ui.selectedNodeId),
            pendingDeleteNodeId: keep(state.ui.pendingDeleteNodeId),
            focusNodeId: keep(focusNodeId === undefined ? state.ui.focusNodeId : focusNodeId),
            palette: {
              open: state.ui.palette.open,
              target: target && isOpenOutput(next.document, target) ? target : null,
            },
          },
        };
      });
      void persist();
    }

    return {
      workflowId: initial.id,
      document,
      past: [],
      future: [],
      view: buildView(document),
      ui: {
        selectedNodeId: null,
        palette: { open: true, target: null },
        pendingDeleteNodeId: null,
        focusNodeId: null,
      },
      saveStatus: 'saved',

      dispatch: (command) => {
        const state = get();
        const next = applyCommand(state.document, command, createId);
        if (next === state.document) {
          // A drag that snaps back to the same cell still moved the view node.
          if (command.type === 'moveNode') set({ view: buildView(state.document, state.view) });
          return false;
        }
        commit(
          {
            document: next,
            past: [...state.past, state.document].slice(-HISTORY_LIMIT),
            future: [],
          },
          command.type === 'addNode' ? (next.graph.nodes.at(-1)?.id ?? null) : undefined,
        );
        return true;
      },

      undo: () => {
        const { past, future, document: current } = get();
        const previous = past.at(-1);
        if (!previous) return;
        commit({ document: previous, past: past.slice(0, -1), future: [current, ...future] });
      },

      redo: () => {
        const { past, future, document: current } = get();
        const [next, ...rest] = future;
        if (!next) return;
        commit({ document: next, past: [...past, current].slice(-HISTORY_LIMIT), future: rest });
      },

      onNodesChange: (changes) => {
        const relevant = changes.filter(
          (change) =>
            change.type === 'position' || change.type === 'dimensions' || change.type === 'select',
        );
        if (relevant.length === 0) return;
        set((state) => {
          let nodes = applyNodeChanges(relevant, state.view.nodes);
          for (const change of relevant) {
            if (change.type === 'position' && change.position) {
              nodes = movePlaceholders(nodes, change.id, change.position);
            }
          }
          const selectionChanged = relevant.some((change) => change.type === 'select');
          const selectedNodeId = selectionChanged
            ? (nodes.find((item) => item.type === 'workflow' && item.selected)?.id ?? null)
            : state.ui.selectedNodeId;
          return { view: { ...state.view, nodes }, ui: { ...state.ui, selectedNodeId } };
        });
      },

      onEdgesChange: (changes) => {
        const relevant = changes.filter((change) => change.type === 'select');
        if (relevant.length === 0) return;
        set((state) => ({
          view: { ...state.view, edges: applyEdgeChanges(relevant, state.view.edges) },
        }));
      },

      selectNode: (nodeId) =>
        set((state) => ({
          view: withSelection(state.view, nodeId),
          ui: { ...state.ui, selectedNodeId: nodeId },
        })),

      openPalette: (target = null) =>
        set((state) => ({
          view: withSelection(state.view, null),
          ui: { ...state.ui, selectedNodeId: null, palette: { open: true, target } },
        })),

      closePalette: () =>
        set((state) => ({ ui: { ...state.ui, palette: { open: false, target: null } } })),

      addFromPalette: (nodeType) => {
        const { target } = get().ui.palette;
        get().dispatch(
          target
            ? { type: 'addNode', nodeType, attachTo: target }
            : { type: 'addNode', nodeType, autoConnect: true },
        );
        set((state) => ({ ui: { ...state.ui, palette: { ...state.ui.palette, target: null } } }));
      },

      requestDelete: (nodeId) =>
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: nodeId } })),

      cancelDelete: () => set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } })),

      confirmDelete: () => {
        const nodeId = get().ui.pendingDeleteNodeId;
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } }));
        if (nodeId) get().dispatch({ type: 'deleteNode', nodeId });
      },

      clearFocus: () => set((state) => ({ ui: { ...state.ui, focusNodeId: null } })),
    };
  });
}
