import { X } from '@phosphor-icons/react';
import type { DragEvent } from 'react';
import { Button } from '../../../../components/ui/button';
import { NodeCard } from '../canvas/node-card';
import { getNodePresentation, paletteEntries } from '../catalog';
import { NODE_TYPE_MIME, dragPreviewId } from '../dnd';
import { NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import { branchLabel } from '../model/outputs';
import { useEditorStore } from '../store/editor-store-context';

const GROUPS = paletteEntries();

function startDrag(event: DragEvent<HTMLElement>, nodeType: string) {
  event.dataTransfer.setData(NODE_TYPE_MIME, nodeType);
  event.dataTransfer.effectAllowed = 'move';
  const preview = window.document.getElementById(dragPreviewId(nodeType));
  if (preview) event.dataTransfer.setDragImage(preview, NODE_WIDTH / 2, NODE_HEIGHT / 2);
}

export function NodePalette() {
  const addFromPalette = useEditorStore((state) => state.addFromPalette);
  const closePalette = useEditorStore((state) => state.closePalette);
  const attachingAfter = useEditorStore((state) => {
    const { target } = state.ui.palette;
    const source = target && state.document.graph.nodes.find((item) => item.id === target.sourceId);
    if (!target || !source) return null;
    const label = source.name ?? getNodePresentation(source.type).label;
    const branch = branchLabel(target.sourceHandle);
    return branch ? `${label} (${branch})` : label;
  });

  return (
    <aside
      aria-label="Node palette"
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Add a node</h2>
        <Button variant="ghost" size="icon" aria-label="Close palette" onClick={closePalette}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {attachingAfter ? (
        <p className="rounded-control bg-accent-muted px-3 py-2 text-xs text-accent">
          Attaching after {attachingAfter}
        </p>
      ) : null}
      {GROUPS.map((group) => (
        <section key={group.name} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-label-tertiary uppercase">{group.name}</h3>
          <ul className="flex flex-col gap-1">
            {group.entries.map(({ type, label, description, icon: Icon }) => (
              <li key={type}>
                {/* Not a <button>: Firefox does not start a drag from a button. */}
                <div
                  role="button"
                  tabIndex={0}
                  draggable
                  onClick={() => addFromPalette(type)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    addFromPalette(type);
                  }}
                  onDragStart={(event) => startDrag(event, type)}
                  className="flex w-full cursor-grab items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none active:cursor-grabbing"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold">{label}</span>
                    <span className="truncate text-xs text-label-secondary">{description}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div aria-hidden="true" className="pointer-events-none fixed top-0 -left-[9999px]">
        {GROUPS.flatMap((group) => group.entries).map((entry) => (
          <div key={entry.type} id={dragPreviewId(entry.type)}>
            <NodeCard nodeType={entry.type} />
          </div>
        ))}
      </div>
    </aside>
  );
}
