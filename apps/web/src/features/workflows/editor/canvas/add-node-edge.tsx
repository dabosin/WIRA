import { BaseEdge, EdgeLabelRenderer, getStraightPath, type EdgeProps } from '@xyflow/react';
import { ADD_BUTTON_SIZE } from '../model/geometry';
import type { AddFlowEdge } from '../store/build-view';
import { AddNodeButton } from './add-node-button';
import { EdgeLabel } from './edge-label';

/** The dashed stub from an open output to its "+" button. */
export function AddNodeEdge({ sourceX, sourceY, targetX, targetY, data }: EdgeProps<AddFlowEdge>) {
  if (!data) return null;
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });

  return (
    <>
      <BaseEdge path={path} className="add-node-edge" />
      <EdgeLabelRenderer>
        {data.branchLabel ? (
          <EdgeLabel
            text={data.branchLabel}
            x={(sourceX + targetX) / 2}
            y={(sourceY + targetY) / 2}
          />
        ) : null}
        <AddNodeButton
          target={data.target}
          label={data.branchLabel}
          x={targetX + ADD_BUTTON_SIZE / 2}
          y={targetY}
        />
      </EdgeLabelRenderer>
    </>
  );
}
