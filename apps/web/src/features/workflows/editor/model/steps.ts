import { alwaysRunBefore } from '@wira/core';
import { isUtilityNode, nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export interface StepOption {
  id: string;
  label: string;
}

/** The steps a pointer in `nodeId` may name: those that have run whenever it runs, left to right. */
export function pickableSteps(document: EditorDocument, nodeId: string): StepOption[] {
  const certain = new Set(alwaysRunBefore(document.graph, nodeId));
  const x = (id: string) => document.positions[id]?.x ?? 0;
  const y = (id: string) => document.positions[id]?.y ?? 0;
  return document.graph.nodes
    .filter((item) => certain.has(item.id))
    .sort((a, b) => x(a.id) - x(b.id) || y(a.id) - y(b.id))
    .map((item) => ({ id: item.id, label: nodeLabel(item) }));
}

/** The nearest earlier step that is not a utility node, found along single-parent edges. */
export function defaultStep(document: EditorDocument, nodeId: string): string | undefined {
  const pickable = new Set(pickableSteps(document, nodeId).map((step) => step.id));
  const seen = new Set([nodeId]);
  let current = nodeId;
  for (;;) {
    const parents = document.graph.edges.filter((item) => item.target === current);
    const parentId = parents.length === 1 ? parents[0]?.source : undefined;
    if (parentId === undefined || seen.has(parentId)) return undefined;
    seen.add(parentId);
    const parent = document.graph.nodes.find((item) => item.id === parentId);
    if (!parent) return undefined;
    if (!isUtilityNode(parent)) return pickable.has(parentId) ? parentId : undefined;
    current = parentId;
  }
}
