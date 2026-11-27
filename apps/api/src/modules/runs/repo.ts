import type { JsonObject, WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import {
  findRun,
  findVersion,
  findWorkflow,
  freezeTestSnapshot,
  insertRun,
  listRunEvents,
  listRunsForWorkflow,
  listSteps,
  markRunFinished,
  setRunHatchetId,
  type Database,
  type RunListCursor,
  type RunListRow,
  type RunEventRow,
  type RunRow,
  type StepRow,
  type WorkflowVersionRow,
  type WorkflowWithState,
} from '@wira/db';

export interface RunRepo {
  findVersion(workspaceId: string, versionId: string): Promise<WorkflowVersionRow | undefined>;
  findWorkflow(workspaceId: string, workflowId: string): Promise<WorkflowWithState | undefined>;
  freezeTestSnapshot(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout },
  ): Promise<WorkflowVersionRow | undefined>;
  insertQueued(
    workspaceId: string,
    input: { workflowVersionId: string; triggerPayload: JsonObject },
  ): Promise<RunRow>;
  setHatchetRunId(
    workspaceId: string,
    runId: string,
    hatchetRunId: string,
  ): Promise<RunRow | undefined>;
  markLaunchFailed(workspaceId: string, runId: string): Promise<void>;
  findRun(workspaceId: string, runId: string): Promise<RunRow | undefined>;
  listForWorkflow(
    workspaceId: string,
    workflowId: string,
    options: { limit: number; before?: RunListCursor },
  ): Promise<RunListRow[]>;
  listSteps(workspaceId: string, runId: string): Promise<StepRow[]>;
  listRunEvents(workspaceId: string, runId: string, afterSeq: number): Promise<RunEventRow[]>;
}

export function createRunRepo(db: Database): RunRepo {
  return {
    findVersion: (workspaceId, versionId) => findVersion(db, workspaceId, versionId),
    findWorkflow: (workspaceId, workflowId) => findWorkflow(db, workspaceId, workflowId),
    freezeTestSnapshot: (workspaceId, workflowId, input) =>
      freezeTestSnapshot(db, workspaceId, workflowId, input),
    insertQueued: (workspaceId, input) => insertRun(db, workspaceId, input),
    setHatchetRunId: (workspaceId, runId, hatchetRunId) =>
      setRunHatchetId(db, workspaceId, runId, hatchetRunId),
    markLaunchFailed: async (workspaceId, runId) => {
      await markRunFinished(db, workspaceId, runId, 'failed', {
        message: 'Failed to launch the run',
        failedNodes: [],
      });
    },
    findRun: (workspaceId, runId) => findRun(db, workspaceId, runId),
    listForWorkflow: (workspaceId, workflowId, options) =>
      listRunsForWorkflow(db, workspaceId, workflowId, options),
    listSteps: (workspaceId, runId) => listSteps(db, workspaceId, runId),
    listRunEvents: (workspaceId, runId, afterSeq) =>
      listRunEvents(db, workspaceId, runId, afterSeq),
  };
}
