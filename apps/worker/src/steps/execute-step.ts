import type {
  FinishRunTaskInput,
  JsonObject,
  NodeResult,
  RunNodeInput,
  SkipNodeTaskInput,
  StartRunTaskInput,
} from '@wira/contracts';
import { PermanentNodeError, RetryableNodeError } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';

export interface StepRef {
  workspaceId: string;
  runId: string;
  nodeId: string;
  stepId: string;
}

export interface StepStore {
  startRun(input: StartRunTaskInput): Promise<void>;
  startStep(input: RunNodeInput): Promise<{ stepId: string }>;
  succeedStep(step: StepRef, output: JsonObject): Promise<void>;
  failStep(step: StepRef, message: string): Promise<void>;
  skipStep(input: SkipNodeTaskInput): Promise<void>;
  finishRun(input: FinishRunTaskInput): Promise<void>;
}

export async function executeStep(
  store: StepStore,
  registry: NodeRegistry,
  input: RunNodeInput,
): Promise<NodeResult> {
  const { stepId } = await store.startStep(input);
  const step: StepRef = {
    workspaceId: input.workspaceId,
    runId: input.runId,
    nodeId: input.node.id,
    stepId,
  };
  try {
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (!registered) {
      throw new PermanentNodeError(`unknown node ${input.node.type}@${input.node.typeVersion}`);
    }
    if (registered.execution !== 'task') {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} runs in the interpreter, not as a task`,
      );
    }
    const parameters = registered.definition.parameters.parse(input.node.parameters);
    const result = await registered.implementation(parameters, input.inputs, {
      workspaceId: input.workspaceId,
      runId: input.runId,
      stepId,
      triggerPayload: input.triggerPayload,
      carried: input.carried,
    });
    if (!registered.definition.outgoing.includes(result.handle)) {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} returned unknown handle ${result.handle}`,
      );
    }
    const output = registered.definition.output.parse(result.output);
    await store.succeedStep(step, output);
    return { output, handle: result.handle };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'node failed';
    await store.failStep(step, message);
    if (error instanceof PermanentNodeError || error instanceof RetryableNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}
