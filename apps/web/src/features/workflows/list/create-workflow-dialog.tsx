import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Input } from '../../../components/ui/input';
import { useCreateWorkflow } from '../repository/queries';

export function CreateWorkflowDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const createWorkflow = useCreateWorkflow();
  const [name, setName] = useState('');
  const trimmed = name.trim();

  function close() {
    setName('');
    createWorkflow.reset();
    onOpenChange(false);
  }

  function handleOpenChange(next: boolean) {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (createWorkflow.isPending) return;
    close();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed) return;
    createWorkflow.mutate(trimmed, {
      onSuccess: (workflow) => {
        close();
        void navigate({ to: '/workflows/$workflowId', params: { workflowId: workflow.id } });
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogTitle>Create workflow</DialogTitle>
          <DialogDescription>The workflow starts with a manual trigger.</DialogDescription>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Name
            <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          </label>
          {createWorkflow.isError ? (
            <p role="alert" className="text-sm text-danger">
              Could not create the workflow: {createWorkflow.error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => handleOpenChange(false)}
              disabled={createWorkflow.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || createWorkflow.isPending}>
              Create
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
