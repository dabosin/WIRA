import { TRIGGER_TYPE } from './node-specs';
import type { EditorDocument } from './types';

export function newWorkflowDocument(
  createId: () => string = () => crypto.randomUUID(),
): EditorDocument {
  const triggerId = `${TRIGGER_TYPE}-${createId()}`;
  return {
    graph: {
      formatVersion: 1,
      nodes: [{ id: triggerId, type: TRIGGER_TYPE, typeVersion: 1, parameters: {} }],
      edges: [],
    },
    positions: { [triggerId]: { x: 0, y: 0 } },
  };
}
