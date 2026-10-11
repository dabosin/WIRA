import {
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AddTarget } from '../model/types';

/** Pointer travel, in px, that still counts as a click rather than the start of a drag. */
const CLICK_SLOP_PX = 4;

interface Point {
  x: number;
  y: number;
}

/**
 * The real output handle behind an add target. React Flow puts `data-nodeid` and `data-handleid`
 * on every handle, and leaves `data-handleid` off a handle that has no id. Comparing the values
 * here avoids building a selector out of ids.
 */
export function findOutputHandle(root: ParentNode, target: AddTarget): HTMLElement | null {
  const wanted = target.sourceHandle ?? null;
  for (const handle of root.querySelectorAll<HTMLElement>('.react-flow__handle.source')) {
    if (handle.dataset.nodeid === target.sourceId && (handle.dataset.handleid ?? null) === wanted) {
      return handle;
    }
  }
  return null;
}

/** A press that ended within the slop of where it started. No recorded press counts as a click. */
export function isClick(start: Point | null, end: Point): boolean {
  return start === null || Math.hypot(end.x - start.x, end.y - start.y) <= CLICK_SLOP_PX;
}

/**
 * Event props that make a button stand in for an output handle. Pressing it hands the press to
 * the real handle, so React Flow draws the connection from there when the pointer is dragged. A
 * click with no real movement runs `onClick` instead.
 */
export function useOutputPress(target: AddTarget, onClick: () => void) {
  const pressStart = useRef<Point | null>(null);

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    pressStart.current = { x: event.clientX, y: event.clientY };
    // React Flow starts a connection from `mousedown` on a handle. Search only inside this flow,
    // so a second editor on the page cannot answer.
    const flow = event.currentTarget.closest('.react-flow');
    findOutputHandle(flow ?? document, target)?.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        clientX: event.clientX,
        clientY: event.clientY,
        view: window,
      }),
    );
  }

  function handleClick(event: ReactMouseEvent<HTMLElement>) {
    const start = pressStart.current;
    pressStart.current = null;
    // `detail` is 0 for a keyboard click, which has no pointer press to compare against.
    const dragged = event.detail !== 0 && !isClick(start, { x: event.clientX, y: event.clientY });
    if (!dragged) onClick();
  }

  return { onPointerDown: handlePointerDown, onClick: handleClick };
}
