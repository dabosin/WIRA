import { NonRetryableError, type HatchetClient } from '@hatchet-dev/typescript-sdk/v1';
import {
  FINISH_RUN_TASK,
  FinishRunTaskInput,
  INTERPRETER_TASK,
  InterpreterInput,
  RUN_NODE_TASK,
  RunNodeInput,
  START_RUN_TASK,
  StartRunTaskInput,
} from '@wira/contracts';
import { executeGraph } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';
import { executeStep, type StepStore } from '../steps/execute-step';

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
    fn: async (raw) => {
      try {
        return await executeStep(deps.store, deps.registry, RunNodeInput.parse(raw));
      } catch (error) {
        throw new NonRetryableError(error instanceof Error ? error.message : 'node failed');
      }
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
    executionTimeout: '1h',
    fn: async (raw, ctx) => {
      const input = InterpreterInput.parse(raw);
      await ctx.spawnChild(
        startRun,
        { workspaceId: input.workspaceId, runId: input.runId },
        { key: 'start-run' },
      );
      const result = await executeGraph(input.graph, {
        run: async (node, inputs) => ({
          output: await ctx.spawnChild(
            runNode,
            {
              workspaceId: input.workspaceId,
              runId: input.runId,
              node,
              inputs,
              triggerPayload: input.triggerPayload,
            },
            { key: `node:${node.id}` },
          ),
          handle: null,
        }),
        skip: async () => {},
      });
      await ctx.spawnChild(
        finishRun,
        {
          workspaceId: input.workspaceId,
          runId: input.runId,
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

  return { interpreter, startRun, runNode, finishRun };
}

export type WorkerTasks = ReturnType<typeof createWorkerTasks>;
