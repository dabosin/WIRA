import { CheckCircle, CircleNotch, XCircle } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { runQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';

const FINISHED_TOAST_MS = 5000;

export function RunToast({ runId, toastId }: { runId: string; toastId: string }) {
  const repository = useWorkflowRepository();
  const run = useQuery(runQuery(repository, runId));
  const status = run.data?.status;
  const finished = status === 'succeeded' || status === 'failed' || run.isError;

  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => toast.dismiss(toastId), FINISHED_TOAST_MS);
    return () => clearTimeout(timer);
  }, [finished, toastId]);

  if (run.isError) {
    return (
      <span className="flex items-center gap-2 text-sm text-danger">
        <XCircle className="size-4" aria-hidden="true" />
        Couldn't load the run status
      </span>
    );
  }
  if (status === 'succeeded') {
    return (
      <span className="flex items-center gap-2 text-sm">
        <CheckCircle className="size-4 text-success" aria-hidden="true" />
        Run succeeded
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="flex items-center gap-2 text-sm text-danger">
        <XCircle className="size-4" aria-hidden="true" />
        Run failed: {run.data?.error?.message ?? 'unknown error'}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      <CircleNotch className="size-4 animate-spin" aria-hidden="true" />
      Running…
    </span>
  );
}

export function showRunToast(runId: string): void {
  const toastId = `run-${runId}`;
  toast(<RunToast runId={runId} toastId={toastId} />, { id: toastId, duration: Infinity });
}
