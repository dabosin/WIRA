import type { WorkflowEdge } from '@wira/contracts';
import { getNodeSpec } from './node-specs';
import type { ConnectionInput, EditorDocument } from './types';

/** The single rule set behind React Flow's isValidConnection and every connecting command. */
export function canConnect(
  document: EditorDocument,
  connection: ConnectionInput,
  ignoreEdgeId?: string,
): boolean {
  const { nodes } = document.graph;
  const source = nodes.find((node) => node.id === connection.source);
  const target = nodes.find((node) => node.id === connection.target);
  if (!source || !target || source.id === target.id) return false;

  const handle = connection.sourceHandle ?? null;
  if (!getNodeSpec(source.type, source.typeVersion).outputs.includes(handle)) return false;
  const targetSpec = getNodeSpec(target.type, target.typeVersion);
  if (targetSpec.inputs === 0) return false;

  const edges = document.graph.edges.filter((edge) => edge.id !== ignoreEdgeId);
  const outputUsed = edges.some(
    (edge) => edge.source === source.id && (edge.sourceHandle ?? null) === handle,
  );
  if (outputUsed) return false;
  if (!targetSpec.acceptsManyIncoming && edges.some((edge) => edge.target === target.id)) {
    return false;
  }
  return !reaches(edges, target.id, source.id);
}

function reaches(edges: readonly WorkflowEdge[], from: string, to: string): boolean {
  const queue = [from];
  const seen = new Set(queue);
  for (const current of queue) {
    if (current === to) return true;
    for (const edge of edges) {
      if (edge.source === current && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
}
