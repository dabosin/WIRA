import type { XYPosition } from './types';

export const NODE_WIDTH = 228;
export const NODE_HEIGHT = 60;
export const GRID = 12;
export const COLUMN_GAP = 96;
export const ROW_GAP = 48;
export const BRANCH_OFFSET = 60;
export const ADD_BUTTON_SIZE = 16;
export const ADD_EDGE_LENGTH = 56;
export const ADD_TARGET_HIT_RADIUS = 40;

const HANDLE_FRACTIONS: Record<string, number> = { true: 0.3, false: 0.7 };

/** Vertical position of an output handle as a fraction of the node height. */
export function handleFraction(handle?: string | null): number {
  return handle && Object.hasOwn(HANDLE_FRACTIONS, handle)
    ? (HANDLE_FRACTIONS[handle] ?? 0.5)
    : 0.5;
}

export function snap(value: number): number {
  return Math.round(value / GRID) * GRID || 0;
}

export function snapPosition(position: XYPosition): XYPosition {
  return { x: snap(position.x), y: snap(position.y) };
}
