import { Play, UploadSimple } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/button';
import { runListKey, workflowKeys } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { InvalidGraphApiError } from '../repository/workflow-repository';
import { showActionError, type HeaderAction } from './action-errors';
import { showRunToast } from './run-toast';
import { useDraftAutosaver, useSaveStatus } from './store/draft-autosaver-context';
import { useEditorStore, useEditorStoreApi } from './store/editor-store-context';

export function HeaderActions({ workflowId }: { workflowId: string }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  const saver = useDraftAutosaver();
  const conflict = useSaveStatus() === 'conflict';
  const store = useEditorStoreApi();
  const runInProgress = useEditorStore((state) => state.ui.activeRunId !== null);

  function reportFailure(action: HeaderAction, error: unknown) {
    showActionError(action, error, store.getState().document);
    if (error instanceof InvalidGraphApiError) store.getState().openProblems();
  }

  const publish = useMutation({
    mutationFn: async () => {
      await saver.flush();
      return repository.publish(workflowId);
    },
    onSuccess: (version) => {
      toast.success(`Published version ${version.version}`);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.detail(workflowId) });
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
    onError: (error) => reportFailure('publish', error),
  });

  const run = useMutation({
    mutationFn: async () => {
      await saver.flush();
      return repository.startTestRun(workflowId, { triggerPayload: {} });
    },
    onSuccess: (started) => {
      store.getState().setActiveRun(started.id);
      showRunToast(started.id);
      void queryClient.invalidateQueries({ queryKey: runListKey(workflowId) });
    },
    onError: (error) => reportFailure('run', error),
  });

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={conflict || publish.isPending}
        onClick={() => publish.mutate()}
      >
        <UploadSimple className="size-4" aria-hidden="true" />
        Publish
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={conflict || run.isPending || runInProgress}
        onClick={() => run.mutate()}
      >
        <Play className="size-4" aria-hidden="true" />
        Run
      </Button>
    </>
  );
}
