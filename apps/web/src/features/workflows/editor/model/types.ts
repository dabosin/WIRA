import type { WorkflowGraph } from '@wira/contracts';

export interface XYPosition {
  x: number;
  y: number;
}

export interface EditorDocument {
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

/** One output of a node, which at most one edge may leave from. */
export interface AddTarget {
  sourceId: string;
  sourceHandle?: string;
}

export interface ConnectionInput {
  source: string;
  sourceHandle?: string | null;
  target: string;
}
