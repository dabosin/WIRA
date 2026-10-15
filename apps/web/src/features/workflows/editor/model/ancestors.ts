import { nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export interface AncestorOption {
  id: string;
  label: string;
}

/** Every node upstream of `nodeId`, left to right: what a pointer in this node may refer to. */
export function ancestorsOf(document: EditorDocument, nodeId: string): AncestorOption[] {
  const parents = new Map<string, string[]>();
  for (const edge of document.graph.edges) {
    const list = parents.get(edge.target) ?? [];
    list.push(edge.source);
    parents.set(edge.target, list);
  }
  const found = new Set<string>();
  const stack = [...(parents.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || id === nodeId || found.has(id)) continue;
    found.add(id);
    stack.push(...(parents.get(id) ?? []));
  }
  const x = (id: string) => document.positions[id]?.x ?? 0;
  const y = (id: string) => document.positions[id]?.y ?? 0;
  return document.graph.nodes
    .filter((item) => found.has(item.id))
    .sort((a, b) => x(a.id) - x(b.id) || y(a.id) - y(b.id))
    .map((item) => ({ id: item.id, label: nodeLabel(item) }));
}
