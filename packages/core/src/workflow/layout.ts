import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';

export function keepKnownPositions(graph: WorkflowGraph, layout: WorkflowLayout): WorkflowLayout {
  const ids = new Set(graph.nodes.map((node) => node.id));
  return {
    ...layout,
    positions: Object.fromEntries(Object.entries(layout.positions).filter(([id]) => ids.has(id))),
  };
}
