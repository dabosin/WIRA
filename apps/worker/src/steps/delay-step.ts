import {
  DelayOutput,
  type FinishDelayTaskInput,
  type RunNodeInput,
  type StartDelayResult,
} from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';
import type { StepRef, StepStore } from './execute-step';

export async function startDelayStep(
  store: StepStore,
  registry: NodeRegistry,
  input: RunNodeInput,
): Promise<StartDelayResult> {
  const { stepId } = await store.startStep(input);
  const step: StepRef = {
    workspaceId: input.workspaceId,
    runId: input.runId,
    nodeId: input.node.id,
    stepId,
  };
  try {
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (registered?.execution !== 'sleep') {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} is not a node that waits`,
      );
    }
    return { stepId, seconds: registered.seconds(input.node.parameters) };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'delay failed';
    await store.failStep(step, message);
    if (error instanceof PermanentNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}

export async function finishDelayStep(
  store: StepStore,
  input: FinishDelayTaskInput,
): Promise<void> {
  await store.succeedStep(input, DelayOutput.parse({}));
}
