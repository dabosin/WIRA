import type {
  FinishRunTaskInput,
  JsonObject,
  NodeResult,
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
): Promise<NodeResult> {
  const { stepId } = await store.startStep(input);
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
    });
    if (!registered.definition.outgoing.includes(result.handle)) {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} returned unknown handle ${result.handle}`,
      );
    }
    const output = registered.definition.output.parse(result.output);
    await store.succeedStep(input.workspaceId, stepId, output);
    return { output, handle: result.handle };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'node failed';
    await store.failStep(input.workspaceId, stepId, message);
    if (error instanceof PermanentNodeError || error instanceof RetryableNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}
