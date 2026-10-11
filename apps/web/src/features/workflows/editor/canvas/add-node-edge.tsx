import { Plus } from '@phosphor-icons/react';
import { BaseEdge, EdgeLabelRenderer, getStraightPath, type EdgeProps } from '@xyflow/react';
import { ADD_BUTTON_SIZE } from '../model/geometry';
import { isSameAddTarget } from '../model/outputs';
import type { AddFlowEdge } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';

export function AddNodeEdge({ sourceX, sourceY, targetX, targetY, data }: EdgeProps<AddFlowEdge>) {
  const openPalette = useEditorStore((state) => state.openPalette);
  const isActive = useEditorStore((state) => {
    const { open, target } = state.ui.palette;
    return open && target !== null && data !== undefined && isSameAddTarget(target, data.target);
  });
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  if (!data) return null;

  const label = data.branchLabel;
  return (
    <>
      <BaseEdge path={path} className="add-node-edge" />
      <EdgeLabelRenderer>
        {label ? (
          <span
            className="pointer-events-none absolute text-[10px] font-semibold text-label-secondary uppercase"
            style={{
              transform: `translate(-50%, -100%) translate(${(sourceX + targetX) / 2}px, ${sourceY - 2}px)`,
            }}
          >
            {label}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={label ? `Add node to the ${label} output` : 'Add node'}
          aria-pressed={isActive}
          onClick={() => openPalette(data.target)}
          className="nodrag nopan pointer-events-auto absolute flex size-4 items-center justify-center rounded-full border border-stroke-strong bg-surface-raised text-label-secondary hover:border-accent hover:text-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-label-inverse"
          style={{
            transform: `translate(-50%, -50%) translate(${targetX + ADD_BUTTON_SIZE / 2}px, ${targetY}px)`,
          }}
        >
          <Plus className="size-3" weight="bold" aria-hidden="true" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
