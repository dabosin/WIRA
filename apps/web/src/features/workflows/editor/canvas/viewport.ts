import type { Rect, Viewport } from '@xyflow/react';
import { z } from 'zod';
import { NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import type { XYPosition } from '../model/types';

export interface CanvasSize {
  width: number;
  height: number;
}

const VIEWPORT_INSET = 96;
const FOCUS_PADDING = 48;
const MIN_INITIAL_ZOOM = 0.25;

const StoredViewport = z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() });

function viewportKey(workflowId: string): string {
  return `wira.viewport.${workflowId}`;
}

/** `window.localStorage` itself can throw (blocked storage, sandboxed frames), so access it guarded. */
export function viewportStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readViewport(storage: Storage | null, workflowId: string): Viewport | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(viewportKey(workflowId));
    if (raw === null) return null;
    const parsed = StoredViewport.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeViewport(
  storage: Storage | null,
  workflowId: string,
  viewport: Viewport,
): void {
  if (!storage) return;
  try {
    storage.setItem(viewportKey(workflowId), JSON.stringify(viewport));
  } catch {
    // Viewport memory is best effort; a full storage must not break panning.
  }
}

/** Fits the graph anchored to the left edge and centred vertically, never zooming past 100%. */
export function initialViewport(bounds: Rect, size: CanvasSize): Viewport {
  const zoom = Math.max(
    MIN_INITIAL_ZOOM,
    Math.min(
      1,
      (size.width - 2 * VIEWPORT_INSET) / Math.max(bounds.width, 1),
      (size.height - 2 * VIEWPORT_INSET) / Math.max(bounds.height, 1),
    ),
  );
  return {
    x: VIEWPORT_INSET - bounds.x * zoom,
    y: size.height / 2 - (bounds.y + bounds.height / 2) * zoom,
    zoom,
  };
}

/** A viewport centred on the node, or `null` when the node is already comfortably visible. */
export function bringIntoView(
  position: XYPosition,
  viewport: Viewport,
  size: CanvasSize,
): Viewport | null {
  const { zoom } = viewport;
  const left = position.x * zoom + viewport.x;
  const top = position.y * zoom + viewport.y;
  const visible =
    left >= FOCUS_PADDING &&
    top >= FOCUS_PADDING &&
    left + NODE_WIDTH * zoom <= size.width - FOCUS_PADDING &&
    top + NODE_HEIGHT * zoom <= size.height - FOCUS_PADDING;
  if (visible) return null;
  return {
    x: size.width / 2 - (position.x + NODE_WIDTH / 2) * zoom,
    y: size.height / 2 - (position.y + NODE_HEIGHT / 2) * zoom,
    zoom,
  };
}
