import {
  ADD_BUTTON_SIZE,
  ADD_EDGE_LENGTH,
  ADD_TARGET_HIT_RADIUS,
  BRANCH_OFFSET,
  COLUMN_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  handleFraction,
} from './geometry';
import { openOutputs } from './outputs';
import type { AddTarget, EditorDocument, XYPosition } from './types';

const ORIGIN: XYPosition = { x: 0, y: 0 };
const BRANCH_DIRECTION: Record<string, number> = { true: -1, false: 1 };

export function attachedPosition(document: EditorDocument, target: AddTarget): XYPosition {
  const source = document.positions[target.sourceId] ?? ORIGIN;
  const handle = target.sourceHandle;
  const direction =
    handle && Object.hasOwn(BRANCH_DIRECTION, handle) ? (BRANCH_DIRECTION[handle] ?? 0) : 0;
  return {
    x: source.x + NODE_WIDTH + COLUMN_GAP,
    y: source.y + direction * BRANCH_OFFSET,
  };
}

export function freePosition(document: EditorDocument): XYPosition {
  const positions = Object.values(document.positions);
  if (positions.length === 0) return { x: 0, y: 0 };
  return {
    x: Math.max(...positions.map((position) => position.x)) + NODE_WIDTH + COLUMN_GAP,
    y: Math.min(...positions.map((position) => position.y)),
  };
}

export function placeholderCenter(sourcePosition: XYPosition, handle?: string | null): XYPosition {
  return {
    x: sourcePosition.x + NODE_WIDTH + ADD_EDGE_LENGTH + ADD_BUTTON_SIZE / 2,
    y: sourcePosition.y + NODE_HEIGHT * handleFraction(handle),
  };
}

/** The open output whose "+" placeholder is nearest to `point`, if one is within reach. */
export function findAddTargetAt(
  document: EditorDocument,
  point: XYPosition,
  excludeSourceId?: string,
): AddTarget | null {
  let best: AddTarget | null = null;
  let bestDistance = ADD_TARGET_HIT_RADIUS;
  for (const target of openOutputs(document)) {
    const source = document.positions[target.sourceId];
    if (target.sourceId === excludeSourceId || !source) continue;
    const center = placeholderCenter(source, target.sourceHandle);
    const distance = Math.hypot(center.x - point.x, center.y - point.y);
    if (distance <= bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}
