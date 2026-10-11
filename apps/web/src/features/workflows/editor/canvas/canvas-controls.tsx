import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CornersOut,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  type Icon,
} from '@phosphor-icons/react';
import { Panel, useReactFlow } from '@xyflow/react';
import { Button } from '../../../../components/ui/button';
import { useEditorStore } from '../store/editor-store-context';

function ControlButton({
  label,
  icon: IconComponent,
  onClick,
  disabled = false,
}: {
  label: string;
  icon: Icon;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <IconComponent className="size-4" aria-hidden="true" />
    </Button>
  );
}

export function CanvasControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);

  return (
    <Panel
      position="bottom-left"
      className="flex gap-1 rounded-card border border-stroke bg-surface-raised p-1 shadow-overlay"
    >
      <ControlButton
        label="Zoom in"
        icon={MagnifyingGlassPlus}
        onClick={() => void zoomIn({ duration: 200 })}
      />
      <ControlButton
        label="Zoom out"
        icon={MagnifyingGlassMinus}
        onClick={() => void zoomOut({ duration: 200 })}
      />
      <ControlButton
        label="Fit view"
        icon={CornersOut}
        onClick={() => void fitView({ padding: 0.2, maxZoom: 1, duration: 200 })}
      />
      <span className="mx-1 w-px bg-stroke" aria-hidden="true" />
      <ControlButton label="Undo" icon={ArrowCounterClockwise} disabled={!canUndo} onClick={undo} />
      <ControlButton label="Redo" icon={ArrowClockwise} disabled={!canRedo} onClick={redo} />
    </Panel>
  );
}
