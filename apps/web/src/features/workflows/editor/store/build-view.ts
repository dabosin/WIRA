import { MarkerType, type Edge, type EdgeMarker, type Node } from '@xyflow/react';
import { ADD_BUTTON_SIZE, NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import type { EditorIssue, IssueSeverity } from '../model/issues';
import { branchLabel, openOutputs } from '../model/outputs';
import { placeholderCenter } from '../model/placement';
import type { AddTarget, EditorDocument, XYPosition } from '../model/types';

export type WorkflowFlowNode = Node<
  { nodeType: string; name?: string; issueLevel?: IssueSeverity; issueCount?: number },
  'workflow'
>;
export type AddFlowNode = Node<{ target: AddTarget }, 'addNode'>;
export type EditorFlowNode = WorkflowFlowNode | AddFlowNode;
export type WorkflowFlowEdge = Edge<{ branchLabel?: string; invalid?: boolean }, 'workflow'>;
export type AddFlowEdge = Edge<{ target: AddTarget; branchLabel?: string }, 'addEdge'>;
export type EditorFlowEdge = WorkflowFlowEdge | AddFlowEdge;

export interface EditorView {
  nodes: EditorFlowNode[];
  edges: EditorFlowEdge[];
}

export const EDGE_MARKER: EdgeMarker = { type: MarkerType.ArrowClosed, width: 16, height: 16 };

/**
 * Id of the red arrowhead for invalid edges. React Flow only renders markers given as objects, so
 * a string `markerEnd` refers to the `<marker>` that `InvalidEdgeMarker` defines once on the canvas.
 */
export const INVALID_EDGE_MARKER_ID = 'wira-edge-arrow-invalid';

const ORIGIN: XYPosition = { x: 0, y: 0 };

export function addPlaceholderId(target: AddTarget): string {
  return `add:${target.sourceId}:${target.sourceHandle ?? ''}`;
}

function placeholderPosition(source: XYPosition, handle?: string): XYPosition {
  const center = placeholderCenter(source, handle);
  return { x: center.x - ADD_BUTTON_SIZE / 2, y: center.y - ADD_BUTTON_SIZE / 2 };
}

function issueData(entry: { level: IssueSeverity; count: number } | undefined) {
  return entry ? { issueLevel: entry.level, issueCount: entry.count } : {};
}

export function buildView(
  document: EditorDocument,
  previous?: EditorView,
  issues: readonly EditorIssue[] = [],
): EditorView {
  const previousNodes = new Map(
    (previous?.nodes ?? []).map((item): [string, EditorFlowNode] => [item.id, item]),
  );
  const previousEdges = new Map(
    (previous?.edges ?? []).map((item): [string, EditorFlowEdge] => [item.id, item]),
  );

  const byNode = new Map<string, { level: IssueSeverity; count: number }>();
  const invalidEdges = new Set<string>();
  for (const issue of issues) {
    if (issue.edgeId) invalidEdges.add(issue.edgeId);
    if (!issue.nodeId) continue;
    const entry = byNode.get(issue.nodeId);
    byNode.set(issue.nodeId, {
      level: issue.severity === 'error' || entry?.level === 'error' ? 'error' : 'warning',
      count: (entry?.count ?? 0) + 1,
    });
  }

  const workflowNodes = document.graph.nodes.map((item): WorkflowFlowNode => {
    const kept = previousNodes.get(item.id);
    return {
      id: item.id,
      type: 'workflow',
      position: document.positions[item.id] ?? ORIGIN,
      data: {
        nodeType: item.type,
        ...(item.name ? { name: item.name } : {}),
        ...issueData(byNode.get(item.id)),
      },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      deletable: false,
      selected: kept?.selected ?? false,
      ...(kept?.measured ? { measured: kept.measured } : {}),
    };
  });

  const workflowEdges = document.graph.edges.map((item): WorkflowFlowEdge => {
    const label = branchLabel(item.sourceHandle);
    return {
      id: item.id,
      type: 'workflow',
      source: item.source,
      sourceHandle: item.sourceHandle ?? null,
      target: item.target,
      targetHandle: item.targetHandle ?? null,
      data: {
        ...(label ? { branchLabel: label } : {}),
        ...(invalidEdges.has(item.id) ? { invalid: true } : {}),
      },
      markerEnd: invalidEdges.has(item.id) ? INVALID_EDGE_MARKER_ID : EDGE_MARKER,
      reconnectable: 'target',
      deletable: false,
      selected: previousEdges.get(item.id)?.selected ?? false,
    };
  });

  const placeholderNodes: AddFlowNode[] = [];
  const placeholderEdges: AddFlowEdge[] = [];
  for (const target of openOutputs(document)) {
    const source = document.positions[target.sourceId];
    if (!source) continue;
    const id = addPlaceholderId(target);
    const label = branchLabel(target.sourceHandle);
    placeholderNodes.push({
      id,
      type: 'addNode',
      position: placeholderPosition(source, target.sourceHandle),
      data: { target },
      width: ADD_BUTTON_SIZE,
      height: ADD_BUTTON_SIZE,
      draggable: false,
      selectable: false,
      connectable: false,
      deletable: false,
      focusable: false,
    });
    placeholderEdges.push({
      id: `add-edge:${target.sourceId}:${target.sourceHandle ?? ''}`,
      type: 'addEdge',
      source: target.sourceId,
      sourceHandle: target.sourceHandle ?? null,
      target: id,
      data: label ? { target, branchLabel: label } : { target },
      selectable: false,
      deletable: false,
      reconnectable: false,
      focusable: false,
    });
  }

  return {
    nodes: [...workflowNodes, ...placeholderNodes],
    edges: [...workflowEdges, ...placeholderEdges],
  };
}

/** Keeps a node's "+" placeholders attached while it is dragged, before the move is committed. */
export function movePlaceholders(
  nodes: EditorFlowNode[],
  nodeId: string,
  position: XYPosition,
): EditorFlowNode[] {
  return nodes.map((item) =>
    item.type === 'addNode' && item.data.target.sourceId === nodeId
      ? { ...item, position: placeholderPosition(position, item.data.target.sourceHandle) }
      : item,
  );
}
