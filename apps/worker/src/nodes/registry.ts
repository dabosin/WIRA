import type { JsonObject, NodeDefinition } from '@wira/contracts';
import { manualTriggerDefinition, transformDefinition } from '@wira/contracts';
import { manualTrigger } from './manual-trigger';
import { transform } from './transform';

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
) => Promise<JsonObject>;

export interface NodeRegistry {
  get(
    type: string,
    version: number,
  ): { definition: NodeDefinition; implementation: NodeImplementation } | undefined;
}

const registeredNodes: {
  definition: NodeDefinition;
  implementation: NodeImplementation;
}[] = [
  { definition: manualTriggerDefinition, implementation: manualTrigger },
  { definition: transformDefinition, implementation: transform },
];

export const workerNodeRegistry: NodeRegistry = {
  get(type, version) {
    return registeredNodes.find(
      (node) => node.definition.type === type && node.definition.version === version,
    );
  },
};
