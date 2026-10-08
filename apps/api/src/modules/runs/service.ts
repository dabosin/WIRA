import type { Principal, RunEventView, RunView, StartRunRequest, StepView } from '@wira/contracts';
import { RunStatus, StepStatus } from '@wira/contracts';
import { LaunchError, NotFoundError } from '@wira/core';
import type { RunEventRow, RunRow, StepRow } from '@wira/db';
import type { RunLauncher } from '../../hatchet/launcher';
import type { RunRepo } from './repo';

export interface RunService {
  start(principal: Principal, versionId: string, input: StartRunRequest): Promise<RunView>;
  get(principal: Principal, runId: string): Promise<RunView>;
  listEvents(
    principal: Principal,
    runId: string,
    after: number | undefined,
  ): Promise<RunEventView[]>;
}

function toStepView(row: StepRow): StepView {
  return {
    id: row.id,
    nodeId: row.nodeId,
    nodeType: row.nodeType,
    nodeTypeVersion: row.nodeTypeVersion,
    status: StepStatus.parse(row.status),
    attempt: row.attempt,
    input: row.input,
    output: row.output,
    error: row.error,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

function toRunView(row: RunRow, steps: StepRow[]): RunView {
  return {
    id: row.id,
    workflowVersionId: row.workflowVersionId,
    status: RunStatus.parse(row.status),
    triggerPayload: row.triggerPayload,
    error: row.error,
    hatchetRunId: row.hatchetRunId,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    steps: steps.map(toStepView),
  };
}

function toRunEventView(row: RunEventRow): RunEventView {
  return {
    id: row.id,
    runId: row.runId,
    stepId: row.stepId,
    seq: row.seq,
    type: row.type,
    payload: row.payload as unknown as RunEventView['payload'],
    createdAt: row.createdAt.toISOString(),
  };
}

export function createRunService(repo: RunRepo, launcher: RunLauncher): RunService {
  return {
    async start(principal, versionId, input) {
      const version = await repo.findVersion(principal.workspaceId, versionId);
      if (!version) throw new NotFoundError('WorkflowVersion', versionId);
      const run = await repo.insertQueued(principal.workspaceId, {
        workflowVersionId: version.id,
        triggerPayload: input.triggerPayload,
      });
      let launched: { hatchetRunId: string };
      try {
        launched = await launcher.launch({
          workspaceId: principal.workspaceId,
          runId: run.id,
          graph: version.graph,
          triggerPayload: input.triggerPayload,
        });
      } catch {
        await repo.markLaunchFailed(principal.workspaceId, run.id);
        throw new LaunchError();
      }
      const updated = await repo.setHatchetRunId(
        principal.workspaceId,
        run.id,
        launched.hatchetRunId,
      );
      if (!updated) throw new NotFoundError('Run', run.id);
      return toRunView(updated, []);
    },

    async get(principal, runId) {
      const row = await repo.findRun(principal.workspaceId, runId);
      if (!row) throw new NotFoundError('Run', runId);
      const steps = await repo.listSteps(principal.workspaceId, runId);
      return toRunView(row, steps);
    },

    async listEvents(principal, runId, after) {
      const row = await repo.findRun(principal.workspaceId, runId);
      if (!row) throw new NotFoundError('Run', runId);
      const events = await repo.listRunEvents(principal.workspaceId, runId, after ?? 0);
      return events.map(toRunEventView);
    },
  };
}
