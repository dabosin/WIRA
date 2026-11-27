import {
  appendRunEvent,
  finishStep,
  insertSkippedStep,
  markRunFinished,
  markRunRunning,
  upsertRunningStep,
  type Database,
} from '@wira/db';
import type { StepRef, StepStore } from './execute-step';

export function createDbStepStore(db: Database): StepStore {
  return {
    async startRun(input) {
      await markRunRunning(db, input.workspaceId, input.runId);
      const occurredAt = new Date().toISOString();
      const payload = { type: 'run.started' as const, runId: input.runId, occurredAt };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: null,
        payload,
      });
    },

    async startStep(input) {
      const step = await upsertRunningStep(db, input.workspaceId, {
        runId: input.runId,
        nodeId: input.node.id,
        nodeType: input.node.type,
        nodeTypeVersion: input.node.typeVersion,
        input: input.inputs,
      });
      const occurredAt = new Date().toISOString();
      const payload = {
        type: 'step.started' as const,
        runId: input.runId,
        occurredAt,
        stepId: step.id,
        nodeId: input.node.id,
      };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: step.id,
        payload,
      });
      return { stepId: step.id };
    },

    async succeedStep(step, output) {
      await finishStep(db, step.workspaceId, step.stepId, { status: 'succeeded', output });
      await appendStepEvent(db, step, { type: 'step.succeeded' });
    },

    async failStep(step, message) {
      await finishStep(db, step.workspaceId, step.stepId, {
        status: 'failed',
        error: { message },
      });
      await appendStepEvent(db, step, { type: 'step.failed', message });
    },

    async skipStep(input) {
      const row = await insertSkippedStep(db, input.workspaceId, {
        runId: input.runId,
        nodeId: input.node.id,
        nodeType: input.node.type,
        nodeTypeVersion: input.node.typeVersion,
      });
      if (!row) return;
      await appendStepEvent(
        db,
        {
          workspaceId: input.workspaceId,
          runId: input.runId,
          nodeId: input.node.id,
          stepId: row.id,
        },
        { type: 'step.skipped' },
      );
    },

    async finishRun(input) {
      await markRunFinished(db, input.workspaceId, input.runId, input.outcome, input.error);
      const occurredAt = new Date().toISOString();
      const payload =
        input.outcome === 'succeeded'
          ? { type: 'run.succeeded' as const, runId: input.runId, occurredAt }
          : {
              type: 'run.failed' as const,
              runId: input.runId,
              occurredAt,
              message: input.error?.message ?? 'run failed',
            };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: null,
        payload,
      });
    },
  };
}

async function appendStepEvent(
  db: Database,
  step: StepRef,
  event:
    | { type: 'step.succeeded' }
    | { type: 'step.skipped' }
    | { type: 'step.failed'; message: string },
): Promise<void> {
  const base = {
    runId: step.runId,
    occurredAt: new Date().toISOString(),
    stepId: step.stepId,
    nodeId: step.nodeId,
  };
  await appendRunEvent(db, step.workspaceId, {
    runId: step.runId,
    stepId: step.stepId,
    payload: { ...base, ...event },
  });
}
