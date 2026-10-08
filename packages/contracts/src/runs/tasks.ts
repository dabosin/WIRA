import { z } from 'zod';
import { JsonObject } from '../json';
import { WorkflowGraph, WorkflowNode } from '../workflow/graph';

export const INTERPRETER_TASK = 'wira-interpreter';
export const START_RUN_TASK = 'wira-start-run';
export const RUN_NODE_TASK = 'wira-run-node';
export const FINISH_RUN_TASK = 'wira-finish-run';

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
