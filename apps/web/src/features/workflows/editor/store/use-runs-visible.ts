import { useEditorStore } from './editor-store-context';

/** A selected node takes the sidebar over, so the runs panel only shows while nothing is selected. */
export function useRunsVisible(): boolean {
  return useEditorStore((state) => state.ui.runsOpen && state.ui.selectedNodeId === null);
}
