import { getNodeSpec } from './node-specs';
import type { AddTarget, EditorDocument } from './types';

export function toAddTarget(sourceId: string, handle: string | null | undefined): AddTarget {
  return handle ? { sourceId, sourceHandle: handle } : { sourceId };
}

export function isSameAddTarget(left: AddTarget, right: AddTarget): boolean {
  return (
    left.sourceId === right.sourceId && (left.sourceHandle ?? null) === (right.sourceHandle ?? null)
  );
}

export function openOutputs(document: EditorDocument): AddTarget[] {
  const used = new Set(
    document.graph.edges.map((edge) => `${edge.source}:${edge.sourceHandle ?? ''}`),
  );
  return document.graph.nodes.flatMap((node) =>
    getNodeSpec(node.type, node.typeVersion)
      .outputs.filter((handle) => !used.has(`${node.id}:${handle ?? ''}`))
      .map((handle) => toAddTarget(node.id, handle)),
  );
}

export function isOpenOutput(document: EditorDocument, target: AddTarget): boolean {
  return openOutputs(document).some((open) => isSameAddTarget(open, target));
}

const BRANCH_LABELS: Record<string, string> = { true: 'True', false: 'False' };

export function branchLabel(handle?: string | null): string | undefined {
  if (!handle || !Object.hasOwn(BRANCH_LABELS, handle)) return undefined;
  return BRANCH_LABELS[handle];
}
