import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';

export function NodeCard({
  nodeType,
  name,
  selected = false,
  className,
}: {
  nodeType: string;
  name?: string;
  selected?: boolean;
  className?: string;
}) {
  const { label, icon: Icon } = getNodePresentation(nodeType);
  return (
    <div
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={cn(
        'flex items-center gap-3 rounded-card border border-(--node-border) bg-(image:--node-surface) px-3 text-label-primary shadow-sm',
        selected && 'shadow-node',
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name ?? label}</span>
    </div>
  );
}
