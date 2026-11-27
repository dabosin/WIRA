import type { WorkflowDetail } from '@wira/contracts';
import { cn } from '../../../lib/cn';

export function PublishBadge({ workflow }: { workflow: WorkflowDetail }) {
  const published = workflow.latestVersion > 0 && !workflow.hasUnpublishedChanges;
  const label =
    workflow.latestVersion === 0
      ? 'Not published'
      : published
        ? `Published · v${workflow.latestVersion}`
        : 'Unpublished changes';

  return (
    <span
      className={cn(
        'rounded-control border px-2 py-0.5 text-xs',
        published ? 'border-success text-success' : 'border-stroke-strong text-label-secondary',
      )}
    >
      {label}
    </span>
  );
}
