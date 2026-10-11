import { Plus } from '@phosphor-icons/react';
import { isSameAddTarget } from '../model/outputs';
import type { AddTarget } from '../model/types';
import { useEditorStore } from '../store/editor-store-context';
import { useOutputPress } from './use-output-press';

/** The "+" at the end of an open output: a click opens the palette, a drag connects the output. */
export function AddNodeButton({
  target,
  label,
  x,
  y,
}: {
  target: AddTarget;
  label?: string;
  /** Centre of the button, in flow coordinates. */
  x: number;
  y: number;
}) {
  const openPalette = useEditorStore((state) => state.openPalette);
  const isActive = useEditorStore((state) => {
    const { open, target: current } = state.ui.palette;
    return open && current !== null && isSameAddTarget(current, target);
  });
  const press = useOutputPress(target, () => openPalette(target));

  return (
    <button
      type="button"
      aria-label={label ? `Add node to the ${label} output` : 'Add node'}
      aria-pressed={isActive}
      {...press}
      className="nodrag nopan cursor-pointer pointer-events-auto absolute flex size-4 items-center justify-center rounded-full border border-stroke-strong bg-surface-raised text-label-secondary hover:border-accent hover:text-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-label-inverse"
      style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
    >
      <Plus className="size-3" weight="bold" aria-hidden="true" />
    </button>
  );
}
