import { COLUMN_GAP, NODE_HEIGHT, NODE_WIDTH, ROW_GAP } from './geometry';
import { TRIGGER_TYPE } from './node-specs';
import type { EditorDocument, XYPosition } from './types';

/**
 * Gives nodes without a stored position a column by depth from the trigger
 * and a row by graph order. Nodes the trigger can't reach go in the last column.
 */
export function withFallbackPositions(document: EditorDocument): EditorDocument {
  const { nodes, edges } = document.graph;
  if (nodes.every((node) => document.positions[node.id])) return document;

  const depth = new Map<string, number>();
  const queue = nodes.filter((node) => node.type === TRIGGER_TYPE).map((node) => node.id);
  for (const id of queue) depth.set(id, 0);
  for (const current of queue) {
    for (const edge of edges) {
      if (edge.source === current && !depth.has(edge.target)) {
        depth.set(edge.target, (depth.get(current) ?? 0) + 1);
        queue.push(edge.target);
      }
    }
  }
  const unreachableColumn = Math.max(-1, ...depth.values()) + 1;

  const rowsUsed = new Map<number, number>();
  const layout: Record<string, XYPosition> = {};
  for (const node of nodes) {
    const column = depth.get(node.id) ?? unreachableColumn;
    const row = rowsUsed.get(column) ?? 0;
    rowsUsed.set(column, row + 1);
    layout[node.id] = {
      x: column * (NODE_WIDTH + COLUMN_GAP),
      y: row * (NODE_HEIGHT + ROW_GAP),
    };
  }
  return { ...document, positions: { ...layout, ...document.positions } };
}
