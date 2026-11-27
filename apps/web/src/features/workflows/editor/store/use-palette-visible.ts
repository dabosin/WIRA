import { useEditorStore } from './editor-store-context';

/** The sidebar shows the details panel while a node is selected, so the palette is hidden then. */
export function usePaletteVisible(): boolean {
  return useEditorStore(
    (state) => state.ui.palette.open && state.ui.selectedNodeId === null && !state.ui.runsOpen,
  );
}
