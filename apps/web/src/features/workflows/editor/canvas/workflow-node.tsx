import { Trash, Warning } from '@phosphor-icons/react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Button } from '../../../../components/ui/button';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { handleFraction } from '../model/geometry';
import { getNodeSpec } from '../model/node-specs';
import type { WorkflowFlowNode } from '../store/build-view';
import { useEditorStore, useEditorStoreApi } from '../store/editor-store-context';
import { NodeCard } from './node-card';

export function WorkflowNode({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const requestDelete = useEditorStore((state) => state.requestDelete);
  const clearPulse = useEditorStore((state) => state.clearPulse);
  const store = useEditorStoreApi();
  const pulse = useEditorStore((state) =>
    state.ui.pulse?.nodeId === id ? state.ui.pulse.nonce : 0,
  );
  const running = useEditorStore((state) => state.ui.runningNodeIds.includes(id));
  const spec = getNodeSpec(data.nodeType);
  const label = data.name ?? getNodePresentation(data.nodeType).label;
  const count = data.issueCount ?? 1;

  return (
    <div className="group relative">
      {spec.deletable ? (
        <div
          className={cn(
            'absolute right-0 bottom-full pb-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100',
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

      <NodeCard
        nodeType={data.nodeType}
        name={data.name}
        selected={selected}
        issueLevel={data.issueLevel}
      />

      {running ? (
        <span
          data-running=""
          aria-hidden="true"
          className="node-running absolute inset-0 rounded-card"
        />
      ) : null}

      {pulse > 0 ? (
        // The key restarts the animation for every new request on the same node.
        <span
          key={pulse}
          aria-hidden="true"
          className="node-pulse absolute inset-0 rounded-card"
          onAnimationEnd={(event) => {
            if (event.animationName !== 'node-pulse') return;
            // A newer pulse (same or another node) must not be cleared by an older animation.
            const current = store.getState().ui.pulse;
            if (current?.nodeId === id && current.nonce === pulse) clearPulse();
          }}
        />
      ) : null}

      {data.issueLevel ? (
        <span
          role="img"
          aria-label={`${count} ${count === 1 ? 'problem' : 'problems'}`}
          className={cn(
            'pointer-events-none absolute -top-2 -left-2 flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full px-1 text-[11px] font-semibold',
            data.issueLevel === 'error'
              ? 'bg-danger text-label-inverse'
              : 'bg-warning text-label-primary',
          )}
        >
          <Warning className="size-3" weight="fill" aria-hidden="true" />
          {count}
        </span>
      ) : null}

      {spec.inputs === 1 ? (
        <Handle type="target" position={Position.Left} className="workflow-handle" />
      ) : null}
      {spec.outputs.map((handle) => (
        <Handle
          key={handle ?? 'output'}
          type="source"
          position={Position.Right}
          id={handle ?? undefined}
          style={{ top: `${handleFraction(handle) * 100}%` }}
          className="workflow-handle"
        />
      ))}
    </div>
  );
}
