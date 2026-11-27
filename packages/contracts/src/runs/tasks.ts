import { z } from 'zod';
import { JsonObject } from '../json';
import { WorkflowGraph, WorkflowNode } from '../workflow/graph';

export const INTERPRETER_TASK = 'wira-interpreter';
export const START_RUN_TASK = 'wira-start-run';
export const RUN_NODE_TASK = 'wira-run-node';
export const FINISH_RUN_TASK = 'wira-finish-run';
export const START_DELAY_TASK = 'wira-start-delay';
export const FINISH_DELAY_TASK = 'wira-finish-delay';
export const SKIP_NODE_TASK = 'wira-skip-node';

const scope = { workspaceId: z.uuid(), runId: z.uuid() };

export const InterpreterInput = z.object({
  ...scope,
  graph: WorkflowGraph,
  triggerPayload: JsonObject,
});
export type InterpreterInput = z.infer<typeof InterpreterInput>;

export const StartRunTaskInput = z.object(scope);
export type StartRunTaskInput = z.infer<typeof StartRunTaskInput>;

export const RunNodeInput = z.object({
  ...scope,
  node: WorkflowNode,
  inputs: JsonObject,
  triggerPayload: JsonObject,
  carried: z.array(z.string()).default([]),
});
export type RunNodeInput = z.infer<typeof RunNodeInput>;

export const RunError = z.object({
  message: z.string(),
  failedNodes: z.array(z.string()),
});
export type RunError = z.infer<typeof RunError>;

export const FinishRunTaskInput = z.object({
  ...scope,
  outcome: z.enum(['succeeded', 'failed']),
  error: RunError.nullable(),
});
export type FinishRunTaskInput = z.infer<typeof FinishRunTaskInput>;

export const NodeResult = z.object({
  output: JsonObject,
  handle: z.string().min(1).nullable(),
});
export type NodeResult = z.infer<typeof NodeResult>;

export const StartDelayResult = z.object({
  stepId: z.uuid(),
  seconds: z.number().int().positive(),
});
export type StartDelayResult = z.infer<typeof StartDelayResult>;

export const FinishDelayTaskInput = z.object({
  ...scope,
  nodeId: z.string().min(1),
  stepId: z.uuid(),
});
export type FinishDelayTaskInput = z.infer<typeof FinishDelayTaskInput>;

export const SkipNodeTaskInput = z.object({ ...scope, node: WorkflowNode });
export type SkipNodeTaskInput = z.infer<typeof SkipNodeTaskInput>;
