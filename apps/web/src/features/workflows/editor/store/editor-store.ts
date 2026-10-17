import type { WorkflowGraph } from '@wira/contracts';
import type { FieldPath } from '@wira/core';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyCommand, type EditorCommand } from '../model/commands';
import { withFallbackPositions } from '../model/fallback-layout';
import { editorIssues, type EditorIssue } from '../model/issues';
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
  /** Called after every accepted change, undo and redo; must not throw. */
  save: (document: EditorDocument) => void;
  createId?: () => string;
}

/** Asks the canvas to move: `reveal` pans only when the node is off screen, `center` always centres. */
export interface FocusRequest {
  nodeId: string;
  mode: 'center' | 'reveal';
  nonce: number;
}

export interface FocusFieldRequest {
  nodeId: string;
  path: FieldPath;
}

export interface EditorUiState {
  selectedNodeId: string | null;
  palette: { open: boolean; target: AddTarget | null };
  runsOpen: boolean;
  pendingDeleteNodeId: string | null;
  focus: FocusRequest | null;
  focusField: FocusFieldRequest | null;
  /** The node to highlight once; cleared when the animation ends (the nonce restarts it). */
  pulse: { nodeId: string; nonce: number } | null;
  problemsOpen: boolean;
  /** The test run started from this editor, until it finishes. */
  activeRunId: string | null;
  runningNodeIds: readonly string[];
}

export interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
  view: EditorView;
  issues: EditorIssue[];
  /** Incremented by undo and redo; keys local form drafts so they reset. */
  historyEpoch: number;
  ui: EditorUiState;
  dispatch: (command: EditorCommand) => boolean;
  undo: () => void;
  redo: () => void;
  onNodesChange: (changes: NodeChange<EditorFlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorFlowEdge>[]) => void;
  selectNode: (nodeId: string | null) => void;
  openPalette: (target?: AddTarget | null) => void;
  closePalette: () => void;
  openRuns: () => void;
  closeRuns: () => void;
  addFromPalette: (nodeType: string) => void;
  requestDelete: (nodeId: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;
  clearFocus: () => void;
  clearPulse: () => void;
  focusNode: (nodeId: string, options: { select: boolean; field?: FieldPath }) => void;
  clearFocusField: () => void;
  openProblems: () => void;
  setProblemsOpen: (open: boolean) => void;
  /** Remembers the run and clears any highlighted nodes. */
  setActiveRun: (runId: string | null) => void;
  /** Keeps the previous array when the ids are unchanged. */
  setRunningNodes: (nodeIds: readonly string[]) => void;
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
  const initialIssues = editorIssues(document);
  let nonce = 0;

  return createStore<EditorState>()((set, get) => {
    /** Applies a new history state, rebuilds the view and issues, drops UI state that points at removed nodes, and saves. */
    function commit(next: HistoryState, focusNodeId?: string | null, bumpEpoch = false): void {
      const issues = editorIssues(next.document);
      set((state) => {
        const nodeIds = new Set(next.document.graph.nodes.map((item) => item.id));
        const keep = (id: string | null) => (id !== null && nodeIds.has(id) ? id : null);
        const { target } = state.ui.palette;
        const focus: FocusRequest | null =
          focusNodeId === undefined
            ? state.ui.focus && nodeIds.has(state.ui.focus.nodeId)
              ? state.ui.focus
              : null
            : focusNodeId !== null && nodeIds.has(focusNodeId)
              ? { nodeId: focusNodeId, mode: 'reveal', nonce: ++nonce }
              : null;
        return {
          ...next,
          issues,
          historyEpoch: state.historyEpoch + (bumpEpoch ? 1 : 0),
          view: buildView(next.document, state.view, issues),
          ui: {
            ...state.ui,
            selectedNodeId: keep(state.ui.selectedNodeId),
            pendingDeleteNodeId: keep(state.ui.pendingDeleteNodeId),
            focus,
            focusField:
              state.ui.focusField && nodeIds.has(state.ui.focusField.nodeId)
                ? state.ui.focusField
                : null,
            pulse: state.ui.pulse && nodeIds.has(state.ui.pulse.nodeId) ? state.ui.pulse : null,
            palette: {
              open: state.ui.palette.open,
              target: target && isOpenOutput(next.document, target) ? target : null,
            },
          },
        };
      });
      deps.save(next.document);
    }

    return {
      workflowId: initial.id,
      document,
      past: [],
      future: [],
      view: buildView(document, undefined, initialIssues),
      issues: initialIssues,
      historyEpoch: 0,
      ui: {
        selectedNodeId: null,
        palette: { open: true, target: null },
        runsOpen: false,
        pendingDeleteNodeId: null,
        focus: null,
        focusField: null,
        pulse: null,
        problemsOpen: false,
        activeRunId: null,
        runningNodeIds: [],
      },

      dispatch: (command) => {
        const state = get();
        const next = applyCommand(state.document, command, createId);
        if (next === state.document) {
          // A drag that snaps back to the same cell still moved the view node.
          if (command.type === 'moveNode') {
            set({ view: buildView(state.document, state.view, state.issues) });
          }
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
        if (command.type === 'addNode') {
          const added = get().document.graph.nodes.at(-1)?.id;
          if (added) get().selectNode(added);
        }
        return true;
      },

      undo: () => {
        const { past, future, document: current } = get();
        const previous = past.at(-1);
        if (!previous) return;
        commit(
          { document: previous, past: past.slice(0, -1), future: [current, ...future] },
          undefined,
          true,
        );
      },

      redo: () => {
        const { past, future, document: current } = get();
        const [next, ...rest] = future;
        if (!next) return;
        commit(
          { document: next, past: [...past, current].slice(-HISTORY_LIMIT), future: rest },
          undefined,
          true,
        );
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

      selectNode: (nodeId) => {
        set((state) => ({
          view: withSelection(state.view, nodeId),
          ui: { ...state.ui, selectedNodeId: nodeId },
        }));
      },

      openPalette: (target = null) => {
        set((state) => ({
          view: withSelection(state.view, null),
          ui: {
            ...state.ui,
            selectedNodeId: null,
            runsOpen: false,
            palette: { open: true, target },
          },
        }));
      },

      openRuns: () => {
        set((state) => ({
          view: withSelection(state.view, null),
          ui: { ...state.ui, selectedNodeId: null, runsOpen: true },
        }));
      },

      closeRuns: () => set((state) => ({ ui: { ...state.ui, runsOpen: false } })),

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

      clearFocus: () => set((state) => ({ ui: { ...state.ui, focus: null } })),

      clearPulse: () => set((state) => ({ ui: { ...state.ui, pulse: null } })),

      focusNode: (nodeId, options) => {
        if (!get().document.graph.nodes.some((item) => item.id === nodeId)) return;
        nonce += 1;
        set((state) => ({
          view: options.select ? withSelection(state.view, nodeId) : state.view,
          ui: {
            ...state.ui,
            selectedNodeId: options.select ? nodeId : state.ui.selectedNodeId,
            focus: { nodeId, mode: 'center', nonce },
            focusField: options.select && options.field ? { nodeId, path: options.field } : null,
            pulse: { nodeId, nonce },
            problemsOpen: false,
          },
        }));
      },

      clearFocusField: () => set((state) => ({ ui: { ...state.ui, focusField: null } })),

      openProblems: () => set((state) => ({ ui: { ...state.ui, problemsOpen: true } })),

      setProblemsOpen: (open) => set((state) => ({ ui: { ...state.ui, problemsOpen: open } })),

      setActiveRun: (runId) =>
        set((state) => ({ ui: { ...state.ui, activeRunId: runId, runningNodeIds: [] } })),

      setRunningNodes: (nodeIds) =>
        set((state) => {
          const same =
            state.ui.runningNodeIds.length === nodeIds.length &&
            state.ui.runningNodeIds.every((id, index) => id === nodeIds[index]);
          return same ? state : { ui: { ...state.ui, runningNodeIds: nodeIds } };
        }),
    };
  });
}
