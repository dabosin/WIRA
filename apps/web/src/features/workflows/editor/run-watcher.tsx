import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { runQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { useEditorStore } from './store/editor-store-context';

/** Follows the run the editor started and tells the store which nodes are running. Renders nothing. */
export function RunWatcher() {
  const repository = useWorkflowRepository();
  const runId = useEditorStore((state) => state.ui.activeRunId);
  const setActiveRun = useEditorStore((state) => state.setActiveRun);
  const setRunningNodes = useEditorStore((state) => state.setRunningNodes);
  const run = useQuery({ ...runQuery(repository, runId ?? ''), enabled: runId !== null });
  const { data, isError } = run;

  useEffect(() => {
    if (runId === null) return;
    if (isError || data?.status === 'succeeded' || data?.status === 'failed') {
      setActiveRun(null);
      return;
    }
    setRunningNodes(
      data ? data.steps.filter((step) => step.status === 'running').map((step) => step.nodeId) : [],
    );
  }, [data, isError, runId, setActiveRun, setRunningNodes]);

  return null;
}
