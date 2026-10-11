import { Handle, Position } from '@xyflow/react';

/** Invisible end point of a "+" stub edge; the button itself is drawn by AddNodeEdge. */
export function AddNodePlaceholder() {
  return (
    <div className="size-4" aria-hidden="true">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        className="add-node-anchor"
      />
    </div>
  );
}
