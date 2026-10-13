import type { JsonObject, NodeResult } from '@wira/contracts';

export interface NodeContext {
  workspaceId: string;
  runId: string;
  stepId: string;
  triggerPayload: JsonObject;
}

export type NodeImplementation = (
  parameters: JsonObject,
  inputs: JsonObject,
  ctx: NodeContext,
) => Promise<NodeResult>;
