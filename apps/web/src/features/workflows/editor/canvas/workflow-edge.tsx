import { X } from '@phosphor-icons/react';
import { BaseEdge, EdgeLabelRenderer, getSimpleBezierPath, type EdgeProps } from '@xyflow/react';
import { useRef, useState } from 'react';
import type { WorkflowFlowEdge } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';
import { EdgeLabel } from './edge-label';

const HIDE_DELAY_MS = 120;

export function WorkflowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<WorkflowFlowEdge>) {
  const dispatch = useEditorStore((state) => state.dispatch);
  const [hovered, setHovered] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const [path, labelX, labelY] = getSimpleBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  // The pointer crosses a gap between the SVG path and the HTML button; the delay bridges it.
  function show() {
    window.clearTimeout(hideTimer.current);
    setHovered(true);
  }

  function hide() {
    hideTimer.current = window.setTimeout(() => setHovered(false), HIDE_DELAY_MS);
  }

  return (
    <>
      <g onMouseEnter={show} onMouseLeave={hide}>
        <BaseEdge
          id={id}
          path={path}
          markerEnd={markerEnd}
          className={data?.invalid ? 'edge-invalid' : undefined}
        />
      </g>
      <EdgeLabelRenderer>
        {/* The delete button takes the label's place at the midpoint while it is shown. */}
        {data?.branchLabel && !(hovered || selected) ? (
          <EdgeLabel text={data.branchLabel} x={labelX} y={labelY} />
        ) : null}
        {hovered || selected ? (
          <button
            type="button"
            aria-label="Delete edge"
            onMouseEnter={show}
            onMouseLeave={hide}
            onClick={() => dispatch({ type: 'deleteEdge', edgeId: id })}
            className="nodrag nopan pointer-events-auto absolute flex size-5 items-center justify-center rounded-full border border-stroke-strong bg-surface-raised text-label-secondary shadow-overlay hover:border-danger hover:text-danger"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <X className="size-3" weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </EdgeLabelRenderer>
    </>
  );
}
