import type { WorkflowEdge, WorkflowNode } from '@wira/contracts';
import type { EditorDocument, XYPosition } from './types';

export function node(id: string, type: string): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

export function edge(source: string, target: string, sourceHandle?: string): WorkflowEdge {
  return {
    id: `${source}${sourceHandle ? `:${sourceHandle}` : ''}->${target}`,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
  };
}

/** Nodes without an explicit position sit 300 px apart on one row. */
export function doc(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
  positions: Record<string, XYPosition> = {},
): EditorDocument {
  const defaults = Object.fromEntries(
    nodes.map((item, index) => [item.id, { x: index * 300, y: 0 }]),
  );
  return { graph: { formatVersion: 1, nodes, edges }, positions: { ...defaults, ...positions } };
}
