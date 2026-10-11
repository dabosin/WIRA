import { X } from '@phosphor-icons/react';
import { Button } from '../../../../components/ui/button';
import { getNodePresentation } from '../catalog';
import { useEditorStore } from '../store/editor-store-context';

export function NodeDetailsPanel() {
  const selectNode = useEditorStore((state) => state.selectNode);
  const node = useEditorStore((state) =>
    state.document.graph.nodes.find((item) => item.id === state.ui.selectedNodeId),
  );
  if (!node) return null;

  const { label, description, icon: Icon } = getNodePresentation(node.type);
  return (
    <aside
      aria-label="Node details"
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{node.name ?? label}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={() => selectNode(null)}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-sm text-label-secondary">{description}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-label-tertiary">Type</dt>
        <dd className="font-mono">{node.type}</dd>
        <dt className="text-label-tertiary">ID</dt>
        <dd className="truncate font-mono">{node.id}</dd>
      </dl>
      <p className="rounded-control border border-dashed border-stroke-strong px-3 py-4 text-center text-xs text-label-secondary">
        Parameters arrive with node definitions.
      </p>
    </aside>
  );
}
