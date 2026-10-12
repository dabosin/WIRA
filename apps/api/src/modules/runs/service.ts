import type { Principal, RunEventView, RunView, StartRunRequest, StepView } from '@wira/contracts';
import { RunStatus, StepStatus, nodeDefinitions } from '@wira/contracts';
import { InvalidGraphError, LaunchError, NotFoundError, validateGraph } from '@wira/core';
import type { RunEventRow, RunRow, StepRow, WorkflowVersionRow } from '@wira/db';
import type { RunLauncher } from '../../hatchet/launcher';
import type { RunRepo } from './repo';

export interface RunService {
  start(principal: Principal, versionId: string, input: StartRunRequest): Promise<RunView>;
  startTest(principal: Principal, workflowId: string, input: StartRunRequest): Promise<RunView>;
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
  async function launch(
    principal: Principal,
    version: WorkflowVersionRow,
    input: StartRunRequest,
  ): Promise<RunView> {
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
  }

  return {
    async start(principal, versionId, input) {
      const version = await repo.findVersion(principal.workspaceId, versionId);
      // Test snapshots only run through POST /workflows/:id/test-runs.
      if (version?.kind !== 'published') throw new NotFoundError('WorkflowVersion', versionId);
      return launch(principal, version, input);
    },

    async startTest(principal, workflowId, input) {
      const workflow = await repo.findWorkflow(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
      if (issues.length > 0) throw new InvalidGraphError(issues);
      const version = await repo.freezeTestSnapshot(principal.workspaceId, workflowId, {
        graph: workflow.draftGraph,
        layout: workflow.draftLayout,
      });
      if (!version) throw new NotFoundError('Workflow', workflowId);
      return launch(principal, version, input);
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
