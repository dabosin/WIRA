import type { JsonObject, NodeResult } from '@wira/contracts';

export interface NodeContext {
  workspaceId: string;
  runId: string;
  stepId: string;
  triggerPayload: JsonObject;
  /** Steps whose output the engine passes on; only Merge reads it. */
  carried: string[];
}

export type NodeImplementation = (
  parameters: JsonObject,
  inputs: JsonObject,
  ctx: NodeContext,
) => Promise<NodeResult>;
