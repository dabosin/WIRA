import {
  appendRunEvent,
  finishStep,
  markRunFinished,
  markRunRunning,
  upsertRunningStep,
  type Database,
} from '@wira/db';
import type { StepStore } from './execute-step';

interface OpenStep {
  runId: string;
  nodeId: string;
}

export function createDbStepStore(db: Database): StepStore {
  // Step events carry runId and nodeId. succeedStep and failStep only receive the step id,
  // so keep those fields from startStep. Both calls run in the same run-node task.
  const openSteps = new Map<string, OpenStep>();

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
      openSteps.set(step.id, { runId: input.runId, nodeId: input.node.id });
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

    async succeedStep(workspaceId, stepId, output) {
      const open = openStep(openSteps, stepId);
      await finishStep(db, workspaceId, stepId, { status: 'succeeded', output });
      await appendStepEvent(db, workspaceId, stepId, open, { type: 'step.succeeded' });
      openSteps.delete(stepId);
    },

    async failStep(workspaceId, stepId, message) {
      const open = openStep(openSteps, stepId);
      await finishStep(db, workspaceId, stepId, { status: 'failed', error: { message } });
      await appendStepEvent(db, workspaceId, stepId, open, { type: 'step.failed', message });
      openSteps.delete(stepId);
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

function openStep(openSteps: Map<string, OpenStep>, stepId: string): OpenStep {
  const open = openSteps.get(stepId);
  if (!open) throw new Error(`step ${stepId} was not started`);
  return open;
}

async function appendStepEvent(
  db: Database,
  workspaceId: string,
  stepId: string,
  open: OpenStep,
  event: { type: 'step.succeeded' } | { type: 'step.failed'; message: string },
): Promise<void> {
  const occurredAt = new Date().toISOString();
  const payload =
    event.type === 'step.failed'
      ? {
          type: 'step.failed' as const,
          runId: open.runId,
          occurredAt,
          stepId,
          nodeId: open.nodeId,
          message: event.message,
        }
      : {
          type: 'step.succeeded' as const,
          runId: open.runId,
          occurredAt,
          stepId,
          nodeId: open.nodeId,
        };
  await appendRunEvent(db, workspaceId, {
    runId: open.runId,
    stepId,
    payload,
  });
}
