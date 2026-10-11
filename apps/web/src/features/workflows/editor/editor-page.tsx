import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { saveWorkflow, workflowQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import type { StoredWorkflow } from '../repository/stored-workflow';
import { WorkflowCanvas } from './canvas/workflow-canvas';
import { DeleteNodeDialog } from './delete-node-dialog';
import { NodeDetailsPanel } from './details/node-details-panel';
import { EditorHeader } from './editor-header';
import { NodePalette } from './palette/node-palette';
import type { EditorDeps } from './store/editor-store';
import { EditorStoreProvider, useEditorStore } from './store/editor-store-context';
import { useEditorShortcuts } from './store/editor-shortcuts';
import { usePaletteVisible } from './store/use-palette-visible';

export function EditorPage() {
  const { workflowId } = useParams({ from: '/workflows/$workflowId' });
  const repository = useWorkflowRepository();
  // The open editor owns the document; saves only write it back to the cache.
  const workflow = useQuery({
    ...workflowQuery(repository, workflowId),
    staleTime: Infinity,
    // Drop the cache on leaving, so the next visit re-reads storage instead of a stale copy.
    gcTime: 0,
  });

  if (workflow.isPending) {
    return <p className="px-6 py-8 text-sm text-label-secondary">Loading workflow…</p>;
  }
  if (workflow.isError) {
    return (
      <p role="alert" className="px-6 py-8 text-sm text-danger">
        Could not load the workflow: {workflow.error.message}
      </p>
    );
  }
  if (!workflow.data) {
    return (
      <main className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
        <h1 className="text-xl font-semibold">Workflow not found</h1>
        <p className="text-sm text-label-secondary">
          It may have been deleted, or the link is wrong.
        </p>
        <Link to="/workflows" className="text-sm font-semibold text-accent hover:underline">
          Back to workflows
        </Link>
      </main>
    );
  }
  return <WorkflowEditor key={workflow.data.id} workflow={workflow.data} />;
}

function WorkflowEditor({ workflow }: { workflow: StoredWorkflow }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  // Built once: the store keeps the first `deps` it receives. The header reports save errors.
  const [deps] = useState<EditorDeps>(() => ({
    save: (snapshot) => saveWorkflow(repository, queryClient, snapshot),
  }));

  return (
    <EditorStoreProvider initial={workflow} deps={deps}>
      <EditorWorkspace name={workflow.name} />
    </EditorStoreProvider>
  );
}

function EditorWorkspace({ name }: { name: string }) {
  useEditorShortcuts();
  const hasSelection = useEditorStore((state) => state.ui.selectedNodeId !== null);
  const paletteVisible = usePaletteVisible();

  return (
    <div className="flex h-full flex-col">
      <EditorHeader name={name} />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <WorkflowCanvas />
        </div>
        {hasSelection ? <NodeDetailsPanel /> : paletteVisible ? <NodePalette /> : null}
      </div>
      <DeleteNodeDialog />
    </div>
  );
}
