import { Trash } from '@phosphor-icons/react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Button } from '../../../../components/ui/button';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { handleFraction } from '../model/geometry';
import { getNodeSpec } from '../model/node-specs';
import { branchLabel } from '../model/outputs';
import type { WorkflowFlowNode } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';
import { NodeCard } from './node-card';

export function WorkflowNode({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const requestDelete = useEditorStore((state) => state.requestDelete);
  const spec = getNodeSpec(data.nodeType);
  const label = data.name ?? getNodePresentation(data.nodeType).label;

  return (
    <div className="group relative">
      {spec.deletable ? (
        <div
          className={cn(
            'absolute bottom-full left-0 pb-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100',
            selected && 'opacity-100',
          )}
        >
          <Button
            variant="secondary"
            size="icon"
            aria-label={`Delete ${label}`}
            className="nodrag nokey size-7"
            onClick={() => requestDelete(id)}
          >
            <Trash className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <NodeCard nodeType={data.nodeType} name={data.name} selected={selected} />

      {spec.inputs === 1 ? (
        <Handle type="target" position={Position.Left} className="workflow-handle" />
      ) : null}
      {spec.outputs.map((handle) => {
        const text = branchLabel(handle);
        const top = `${handleFraction(handle) * 100}%`;
        return (
          <div key={handle ?? 'output'}>
            <Handle
              type="source"
              position={Position.Right}
              id={handle ?? undefined}
              style={{ top }}
              className="workflow-handle"
            />
            {text ? (
              <span
                style={{ top }}
                className="pointer-events-none absolute right-3 -translate-y-1/2 text-[10px] font-semibold text-label-secondary uppercase"
              >
                {text}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
