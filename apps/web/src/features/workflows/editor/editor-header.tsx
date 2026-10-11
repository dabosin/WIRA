import { ArrowLeft, CheckCircle, Plus, WarningCircle } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/button';
import { useEditorStore } from './store/editor-store-context';
import { usePaletteVisible } from './store/use-palette-visible';

export function EditorHeader({ name }: { name: string }) {
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const paletteVisible = usePaletteVisible();
  const openPalette = useEditorStore((state) => state.openPalette);
  const closePalette = useEditorStore((state) => state.closePalette);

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
      <h1 className="min-w-0 truncate text-sm font-semibold">{name}</h1>
      <div className="ml-auto flex items-center gap-3">
        {saveStatus === 'error' ? (
          <span role="alert" className="flex items-center gap-1 text-xs text-danger">
            <WarningCircle className="size-4" aria-hidden="true" />
            Couldn't save
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs text-label-secondary">
            <CheckCircle className="size-4 text-success" aria-hidden="true" />
            Saved
          </span>
        )}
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
