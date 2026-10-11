import { Plus } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { workflowListQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { CreateWorkflowDialog } from './create-workflow-dialog';
import { WorkflowsTable } from './workflows-table';

export function WorkflowsPage() {
  const repository = useWorkflowRepository();
  const workflows = useQuery(workflowListQuery(repository));
  const [isCreateOpen, setCreateOpen] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Workflows</h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          Create workflow
        </Button>
      </div>
      {workflows.isPending ? (
        <p className="text-sm text-label-secondary">Loading workflows…</p>
      ) : workflows.isError ? (
        <p role="alert" className="text-sm text-danger">
          Could not load workflows: {workflows.error.message}
        </p>
      ) : workflows.data.length === 0 ? (
        <div className="rounded-card border border-dashed border-stroke-strong px-6 py-12 text-center">
          <p className="font-semibold">No workflows yet.</p>
          <p className="text-sm text-label-secondary">Create one to start building.</p>
        </div>
      ) : (
        <WorkflowsTable workflows={workflows.data} />
      )}
      <CreateWorkflowDialog open={isCreateOpen} onOpenChange={setCreateOpen} />
    </main>
  );
}
