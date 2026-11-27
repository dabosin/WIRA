import { ArrowLeft, ClockCounterClockwise, Plus } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import type { WorkflowDetail } from '@wira/contracts';
import { Button } from '../../../components/ui/button';
import { HeaderActions } from './header-actions';
import { ProblemsButton } from './problems/problems-button';
import { PublishBadge } from './publish-badge';
import { SaveStatusIndicator } from './save-status';
import { useEditorStore } from './store/editor-store-context';
import { usePaletteVisible } from './store/use-palette-visible';
import { useRunsVisible } from './store/use-runs-visible';

export function EditorHeader({ workflow }: { workflow: WorkflowDetail }) {
  const paletteVisible = usePaletteVisible();
  const openPalette = useEditorStore((state) => state.openPalette);
  const closePalette = useEditorStore((state) => state.closePalette);
  const runsVisible = useRunsVisible();
  const openRuns = useEditorStore((state) => state.openRuns);
  const closeRuns = useEditorStore((state) => state.closeRuns);

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-stroke bg-surface-raised px-4">
      <Link
        to="/workflows"
        className="flex items-center gap-1 text-sm text-label-secondary hover:text-label-primary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Workflows
      </Link>
      <span className="text-label-tertiary" aria-hidden="true">
        /
      </span>
      <h1 className="min-w-0 truncate text-sm font-semibold">{workflow.name}</h1>
      <div className="ml-auto flex items-center gap-3">
        <SaveStatusIndicator />
        <PublishBadge workflow={workflow} />
        <ProblemsButton />
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={runsVisible}
          onClick={() => (runsVisible ? closeRuns() : openRuns())}
        >
          <ClockCounterClockwise className="size-4" aria-hidden="true" />
          Runs
        </Button>
        <HeaderActions workflowId={workflow.id} />
        <Button
          size="sm"
          variant={paletteVisible ? 'secondary' : 'default'}
          aria-pressed={paletteVisible}
          // openPalette() also deselects, so one click swaps the details panel for the palette.
          onClick={() => (paletteVisible ? closePalette() : openPalette())}
        >
          <Plus className="size-4" aria-hidden="true" />
          Nodes
        </Button>
      </div>
    </div>
  );
}
