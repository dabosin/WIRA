import '@xyflow/react/dist/style.css';
import './canvas.css';

import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useStoreApi,
  useStore as useFlowStore,
  type Connection,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
  type OnNodeDrag,
} from '@xyflow/react';
import { useCallback, useEffect, useRef, type DragEvent } from 'react';
import { NODE_TYPE_MIME } from '../dnd';
import { canConnect } from '../model/connection-rules';
import { GRID, NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import { getNodeSpec } from '../model/node-specs';
import { findAddTargetAt } from '../model/placement';
import type { EditorFlowEdge, EditorFlowNode } from '../store/build-view';
import { useEditorStore, useEditorStoreApi } from '../store/editor-store-context';
import { AddNodeEdge } from './add-node-edge';
import { AddNodePlaceholder } from './add-node-placeholder';
import { CanvasControls } from './canvas-controls';
import { InvalidEdgeMarker } from './invalid-edge-marker';
import {
  bringIntoView,
  initialViewport,
  readViewport,
  viewportStorage,
  writeViewport,
} from './viewport';
import { WorkflowEdge } from './workflow-edge';
import { WorkflowNode } from './workflow-node';

const nodeTypes = { workflow: WorkflowNode, addNode: AddNodePlaceholder } satisfies NodeTypes;
const edgeTypes = { workflow: WorkflowEdge, addEdge: AddNodeEdge } satisfies EdgeTypes;

/** The details panel opens in the same update and narrows the canvas; wait for the resize. */
const CENTER_DELAY_MS = 60;
const MIN_FOCUS_ZOOM = 0.75;

export function WorkflowCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

function Canvas() {
  const store = useEditorStoreApi();
  const workflowId = useEditorStore((state) => state.workflowId);
  const nodes = useEditorStore((state) => state.view.nodes);
  const edges = useEditorStore((state) => state.view.edges);
  const storeOnNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const { screenToFlowPosition } = useReactFlow<EditorFlowNode, EditorFlowEdge>();
  const reconnectingEdgeId = useRef<string | null>(null);
  const mouseDragging = useRef(false);

  const isValidConnection = useCallback(
    (connection: EditorFlowEdge | Connection) =>
      canConnect(
        store.getState().document,
        {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
        reconnectingEdgeId.current ?? undefined,
      ),
    [store],
  );

  const onConnect = useCallback(
    (connection: Connection) =>
      store.getState().dispatch({
        type: 'connect',
        connection: {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
      }),
    [store],
  );

  const onReconnect = useCallback(
    (oldEdge: EditorFlowEdge, connection: Connection) =>
      store.getState().dispatch({
        type: 'reconnect',
        edgeId: oldEdge.id,
        connection: {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
      }),
    [store],
  );

  /**
   * React Flow also moves a selected node with the arrow keys. That emits `position` changes
   * without any drag callback, and the store applies them to the view only. Position changes that
   * arrive outside a mouse drag are therefore committed as `moveNode`, so they are saved and undoable.
   *
   * Mouse drags emit the final `position` change (`dragging: false`) *before* `onNodeDragStop`, and
   * skip `onNodeDragStop` entirely when a drag is aborted. That final change is recognised as the
   * tail of the drag and clears the flag, so a drag can never leave the flag stuck.
   */
  const onNodesChange = useCallback(
    (changes: NodeChange<EditorFlowNode>[]) => {
      const { document, dispatch } = store.getState();
      const forwarded: NodeChange<EditorFlowNode>[] = [];
      for (const change of changes) {
        if (change.type !== 'position') {
          forwarded.push(change);
          continue;
        }
        if (change.dragging === true) {
          forwarded.push(change);
          continue;
        }
        if (mouseDragging.current) {
          mouseDragging.current = false;
          forwarded.push(change);
          continue;
        }
        const isWorkflowNode = document.graph.nodes.some((item) => item.id === change.id);
        if (isWorkflowNode && change.position) {
          dispatch({ type: 'moveNode', nodeId: change.id, position: change.position });
        } else {
          forwarded.push(change);
        }
      }
      if (forwarded.length > 0) storeOnNodesChange(forwarded);
    },
    [store, storeOnNodesChange],
  );

  const onNodeDragStart: OnNodeDrag<EditorFlowNode> = useCallback(() => {
    mouseDragging.current = true;
  }, []);

  const onNodeDragStop: OnNodeDrag<EditorFlowNode> = useCallback(
    (_event, dragged) => {
      mouseDragging.current = false;
      if (dragged.type !== 'workflow') return;
      const { document, dispatch } = store.getState();
      const canAttach =
        getNodeSpec(dragged.data.nodeType).inputs === 1 &&
        !document.graph.edges.some((item) => item.target === dragged.id);
      const attachTo = canAttach
        ? findAddTargetAt(
            document,
            { x: dragged.position.x, y: dragged.position.y + NODE_HEIGHT / 2 },
            dragged.id,
          )
        : null;
      dispatch({
        type: 'moveNode',
        nodeId: dragged.id,
        position: dragged.position,
        ...(attachTo ? { attachTo } : {}),
      });
    },
    [store],
  );

  const onDragOver = useCallback((event: DragEvent) => {
    if (!event.dataTransfer.types.includes(NODE_TYPE_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      const nodeType = event.dataTransfer.getData(NODE_TYPE_MIME);
      if (!nodeType) return;
      event.preventDefault();
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const { document, dispatch } = store.getState();
      const attachTo = findAddTargetAt(document, point);
      dispatch(
        attachTo
          ? { type: 'addNode', nodeType, attachTo }
          : {
              type: 'addNode',
              nodeType,
              position: { x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 },
            },
      );
    },
    [screenToFlowPosition, store],
  );

  return (
    <ReactFlow<EditorFlowNode, EditorFlowEdge>
      className="workflow-canvas"
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onReconnect={onReconnect}
      onReconnectStart={(_event, reconnecting) => {
        reconnectingEdgeId.current = reconnecting.id;
      }}
      onReconnectEnd={() => {
        reconnectingEdgeId.current = null;
      }}
      isValidConnection={isValidConnection}
      onNodeDragStart={onNodeDragStart}
      onNodeDragStop={onNodeDragStop}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onMoveEnd={(_event, viewport) => writeViewport(viewportStorage(), workflowId, viewport)}
      connectionLineType={ConnectionLineType.SimpleBezier}
      defaultMarkerColor={null}
      deleteKeyCode={null}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      snapToGrid
      snapGrid={[GRID, GRID]}
      minZoom={0.25}
      maxZoom={2}
    >
      <Background variant={BackgroundVariant.Dots} gap={GRID * 2} size={1} />
      <CanvasControls />
      <InvalidEdgeMarker />
      <InitialViewport workflowId={workflowId} />
      <FocusNode />
    </ReactFlow>
  );
}

/** Restores the stored viewport, or fits the graph, once the nodes have been measured. */
function InitialViewport({ workflowId }: { workflowId: string }) {
  const initialized = useNodesInitialized();
  const width = useFlowStore((state) => state.width);
  const height = useFlowStore((state) => state.height);
  const { getNodes, getNodesBounds, setViewport } = useReactFlow<EditorFlowNode, EditorFlowEdge>();
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current || !initialized || width === 0 || height === 0) return;
    applied.current = true;
    const stored = readViewport(viewportStorage(), workflowId);
    void setViewport(stored ?? initialViewport(getNodesBounds(getNodes()), { width, height }));
  }, [getNodes, getNodesBounds, height, initialized, setViewport, width, workflowId]);

  return null;
}

/** Moves the viewport for `ui.focus`: pan when a new node is off screen, centre for the problems list. */
function FocusNode() {
  const focus = useEditorStore((state) => state.ui.focus);
  const clearFocus = useEditorStore((state) => state.clearFocus);
  const editor = useEditorStoreApi();
  const flow = useStoreApi();
  const { getViewport, setViewport, setCenter } = useReactFlow();

  useEffect(() => {
    if (!focus) return;
    const apply = () => {
      const position = editor.getState().document.positions[focus.nodeId];
      // Read the size now: opening the details panel changes it after the request.
      const { width, height } = flow.getState();
      if (position && width > 0 && height > 0) {
        if (focus.mode === 'center') {
          void setCenter(position.x + NODE_WIDTH / 2, position.y + NODE_HEIGHT / 2, {
            zoom: Math.max(getViewport().zoom, MIN_FOCUS_ZOOM),
            duration: 300,
          });
        } else {
          const next = bringIntoView(position, getViewport(), { width, height });
          if (next) void setViewport(next, { duration: 200 });
        }
      }
      clearFocus();
    };

    if (focus.mode === 'reveal') {
      apply();
      return;
    }
    const timer = window.setTimeout(apply, CENTER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [clearFocus, editor, flow, focus, getViewport, setCenter, setViewport]);

  return null;
}
