import type { NodeDefinition } from '@wira/contracts';
import { manualTriggerDefinition, transformDefinition } from '@wira/contracts';
import { manualTrigger } from './manual-trigger';
import { transform } from './transform';
import type { NodeContext, NodeImplementation } from './types';

export type { NodeContext, NodeImplementation };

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
