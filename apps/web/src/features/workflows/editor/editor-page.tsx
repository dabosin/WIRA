import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { WorkflowDetail } from '@wira/contracts';
import { useEffect, useState } from 'react';
import { createDraftAutosaver } from '../repository/draft-autosaver';
import { onDraftSaved, workflowQuery } from '../repository/queries';
import { useAutosaveTiming, useWorkflowRepository } from '../repository/repository-context';
import { WorkflowCanvas } from './canvas/workflow-canvas';
import { DeleteNodeDialog } from './delete-node-dialog';
import { NodeDetailsPanel } from './details/node-details-panel';
import { EditorHeader } from './editor-header';
import { RunWatcher } from './run-watcher';
import { RunsPanel } from './runs/runs-panel';
import { NodePalette } from './palette/node-palette';
import { DraftAutosaverProvider } from './store/draft-autosaver-context';
import type { EditorDeps } from './store/editor-store';
import { EditorStoreProvider, useEditorStore } from './store/editor-store-context';
import { useEditorShortcuts } from './store/editor-shortcuts';
import { usePaletteVisible } from './store/use-palette-visible';
import { useRunsVisible } from './store/use-runs-visible';

export function EditorPage() {
  const { workflowId } = useParams({ from: '/workflows/$workflowId' });
  const repository = useWorkflowRepository();
  // The open editor owns the document; the query only feeds header data (name, publish state).
  const workflow = useQuery({
    ...workflowQuery(repository, workflowId),
    staleTime: Infinity,
    // Drop the cache on leaving, so the next visit reads the server instead of a stale copy.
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

function WorkflowEditor({ workflow }: { workflow: WorkflowDetail }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  const autosaveTiming = useAutosaveTiming();
  // Built once per opened workflow, like the store. Later query updates only refresh header data.
  const [initial] = useState(() => ({
    id: workflow.id,
    graph: workflow.draftGraph,
    positions: workflow.draftLayout.positions,
  }));
  const [saver] = useState(() =>
    createDraftAutosaver({
      repository,
      workflowId: workflow.id,
      confirmed: { graph: initial.graph, positions: initial.positions },
      revision: workflow.draftRevision,
      onSaved: (detail) => onDraftSaved(queryClient, detail),
      ...autosaveTiming,
    }),
  );
  const [deps] = useState<EditorDeps>(() => ({ save: (document) => saver.save(document) }));

  // Leaving the editor sends a save the debounce still holds, so reopening the workflow reads it.
  // StrictMode runs this cleanup once on mount too; with nothing pending `flush` resolves at once.
  useEffect(
    () => () => {
      // The editor is gone, so a failure surfaces nowhere; the next open loads what the server has.
      saver.flush().catch(() => {});
    },
    [saver],
  );

  useEffect(() => {
    function warnAboutUnsavedChanges(event: BeforeUnloadEvent) {
      if (saver.hasUnsavedChanges()) event.preventDefault();
    }
    window.addEventListener('beforeunload', warnAboutUnsavedChanges);
    return () => window.removeEventListener('beforeunload', warnAboutUnsavedChanges);
  }, [saver]);

  return (
    <DraftAutosaverProvider saver={saver}>
      <EditorStoreProvider initial={initial} deps={deps}>
        <EditorWorkspace workflow={workflow} />
      </EditorStoreProvider>
    </DraftAutosaverProvider>
  );
}

function EditorWorkspace({ workflow }: { workflow: WorkflowDetail }) {
  useEditorShortcuts();
  const hasSelection = useEditorStore((state) => state.ui.selectedNodeId !== null);
  const paletteVisible = usePaletteVisible();
  const runsVisible = useRunsVisible();

  return (
    <div className="flex h-full flex-col">
      <RunWatcher />
      <EditorHeader workflow={workflow} />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <WorkflowCanvas />
        </div>
        {hasSelection ? (
          <NodeDetailsPanel />
        ) : runsVisible ? (
          <RunsPanel workflowId={workflow.id} />
        ) : paletteVisible ? (
          <NodePalette />
        ) : null}
      </div>
      <DeleteNodeDialog />
    </div>
  );
}
