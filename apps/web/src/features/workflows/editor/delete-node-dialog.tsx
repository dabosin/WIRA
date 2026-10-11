import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../components/ui/dialog';
import { getNodePresentation } from './catalog';
import { useEditorStore } from './store/editor-store-context';

export function DeleteNodeDialog() {
  const cancelDelete = useEditorStore((state) => state.cancelDelete);
  const confirmDelete = useEditorStore((state) => state.confirmDelete);
  const label = useEditorStore((state) => {
    const nodeId = state.ui.pendingDeleteNodeId;
    const node = nodeId && state.document.graph.nodes.find((item) => item.id === nodeId);
    return node ? (node.name ?? getNodePresentation(node.type).label) : null;
  });

  return (
    <Dialog
      open={label !== null}
      onOpenChange={(open) => {
        if (!open) cancelDelete();
      }}
    >
      <DialogContent>
        <DialogTitle>Delete {label ?? 'node'}?</DialogTitle>
        <DialogDescription>Its connections are removed too. You can undo this.</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={cancelDelete}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirmDelete}>
            Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
