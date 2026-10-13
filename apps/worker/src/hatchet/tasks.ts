import { NonRetryableError, type HatchetClient } from '@hatchet-dev/typescript-sdk/v1';
import {
  FINISH_DELAY_TASK,
  FINISH_RUN_TASK,
  FinishDelayTaskInput,
  FinishRunTaskInput,
  INTERPRETER_TASK,
  InterpreterInput,
  RUN_NODE_TASK,
  RunNodeInput,
  SKIP_NODE_TASK,
  START_DELAY_TASK,
  START_RUN_TASK,
  SkipNodeTaskInput,
  StartRunTaskInput,
  type JsonObject,
  type NodeResult,
  type WorkflowNode,
} from '@wira/contracts';
import { executeGraph } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';
import { finishDelayStep, startDelayStep } from '../steps/delay-step';
import { executeStep, type StepStore } from '../steps/execute-step';

async function nonRetryable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw new NonRetryableError(error instanceof Error ? error.message : 'task failed');
  }
}

export function createWorkerTasks(
  hatchet: HatchetClient,
  deps: { store: StepStore; registry: NodeRegistry },
) {
  const startRun = hatchet.task({
    name: START_RUN_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await deps.store.startRun(StartRunTaskInput.parse(raw));
      return { ok: true };
    },
  });

  const runNode = hatchet.task({
    name: RUN_NODE_TASK,
    executionTimeout: '5m',
    fn: (raw) =>
      nonRetryable(() => executeStep(deps.store, deps.registry, RunNodeInput.parse(raw))),
  });

  const startDelay = hatchet.task({
    name: START_DELAY_TASK,
    executionTimeout: '5m',
    fn: (raw) =>
      nonRetryable(() => startDelayStep(deps.store, deps.registry, RunNodeInput.parse(raw))),
  });

  const finishDelay = hatchet.task({
    name: FINISH_DELAY_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await nonRetryable(() => finishDelayStep(deps.store, FinishDelayTaskInput.parse(raw)));
      return { ok: true };
    },
  });

  const skipNode = hatchet.task({
    name: SKIP_NODE_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await nonRetryable(() => deps.store.skipStep(SkipNodeTaskInput.parse(raw)));
      return { ok: true };
    },
  });

  const finishRun = hatchet.task({
    name: FINISH_RUN_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await deps.store.finishRun(FinishRunTaskInput.parse(raw));
      return { ok: true };
    },
  });

  const interpreter = hatchet.durableTask({
    name: INTERPRETER_TASK,
    // Must cover the longest Delay (7 days); child tasks keep their own 5-minute timeouts.
    executionTimeout: '170h',
    fn: async (raw, ctx) => {
      const input = InterpreterInput.parse(raw);
      const scope = { workspaceId: input.workspaceId, runId: input.runId };
      await ctx.spawnChild(startRun, scope, { key: 'start-run' });

      const nodeInput = (node: WorkflowNode, inputs: JsonObject) => ({
        ...scope,
        node,
        inputs,
        triggerPayload: input.triggerPayload,
      });

      const runDelay = async (node: WorkflowNode, inputs: JsonObject): Promise<NodeResult> => {
        const { stepId, seconds } = await ctx.spawnChild(startDelay, nodeInput(node, inputs), {
          key: `node:${node.id}`,
        });
        await ctx.sleepFor(`${seconds}s`);
        await ctx.spawnChild(
          finishDelay,
          { ...scope, nodeId: node.id, stepId },
          { key: `delay-finish:${node.id}` },
        );
        return { output: {}, handle: null };
      };

      const result = await executeGraph(input.graph, {
        run: (node, inputs) =>
          deps.registry.get(node.type, node.typeVersion)?.execution === 'sleep'
            ? runDelay(node, inputs)
            : ctx.spawnChild(runNode, nodeInput(node, inputs), { key: `node:${node.id}` }),
        skip: async (node) => {
          await ctx.spawnChild(skipNode, { ...scope, node }, { key: `skip:${node.id}` });
        },
      });

      await ctx.spawnChild(
        finishRun,
        {
          ...scope,
          outcome: result.status,
          error:
            result.status === 'failed'
              ? {
                  message: `nodes failed: ${result.failedNodes.join(', ')}`,
                  failedNodes: result.failedNodes,
                }
              : null,
        },
        { key: 'finish-run' },
      );
      return { status: result.status };
    },
  });

  return { interpreter, startRun, runNode, startDelay, finishDelay, skipNode, finishRun };
}

export type WorkerTasks = ReturnType<typeof createWorkerTasks>;
