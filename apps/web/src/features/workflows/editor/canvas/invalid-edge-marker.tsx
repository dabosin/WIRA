import { INVALID_EDGE_MARKER_ID } from '../store/build-view';

/**
 * The arrowhead for invalid edges, defined once for the whole canvas. React Flow's own markers live
 * in a separate root-level `<defs>` and take their colour from the canvas, so they cannot follow a
 * per-edge CSS variable. This one uses the same geometry as `EDGE_MARKER` (ArrowClosed, 16x16).
 */
export function InvalidEdgeMarker() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="invalid-edge-marker">
      <defs>
        <marker
          id={INVALID_EDGE_MARKER_ID}
          markerWidth="16"
          markerHeight="16"
          viewBox="-10 -10 20 20"
          markerUnits="strokeWidth"
          orient="auto-start-reverse"
          refX="0"
          refY="0"
        >
          <polyline
            className="invalid-edge-arrowhead"
            strokeLinecap="round"
            strokeLinejoin="round"
            points="-5,-4 0,0 -5,4 -5,-4"
          />
        </marker>
      </defs>
    </svg>
  );
}
