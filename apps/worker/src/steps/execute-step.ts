import type {
  FinishRunTaskInput,
  JsonObject,
  RunNodeInput,
  StartRunTaskInput,
} from '@wira/contracts';
import { PermanentNodeError, RetryableNodeError } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';

export interface StepStore {
  startRun(input: StartRunTaskInput): Promise<void>;
  startStep(input: RunNodeInput): Promise<{ stepId: string }>;
  succeedStep(workspaceId: string, stepId: string, output: JsonObject): Promise<void>;
  failStep(workspaceId: string, stepId: string, message: string): Promise<void>;
  finishRun(input: FinishRunTaskInput): Promise<void>;
}

export async function executeStep(
  store: StepStore,
  registry: NodeRegistry,
  input: RunNodeInput,
): Promise<JsonObject> {
  const { stepId } = await store.startStep(input);
  try {
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (!registered) {
      throw new PermanentNodeError(`unknown node ${input.node.type}@${input.node.typeVersion}`);
    }
    const parameters = registered.definition.parameters.parse(input.node.parameters);
    const output = await registered.implementation(parameters, input.inputs, {
      workspaceId: input.workspaceId,
      runId: input.runId,
      stepId,
      triggerPayload: input.triggerPayload,
    });
    const parsed = registered.definition.output.parse(output);
    await store.succeedStep(input.workspaceId, stepId, parsed);
    return parsed;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'node failed';
    await store.failStep(input.workspaceId, stepId, message);
    if (error instanceof PermanentNodeError || error instanceof RetryableNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}
