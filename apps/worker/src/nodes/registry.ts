import type { JsonObject, NodeDefinition } from '@wira/contracts';
import {
  conditionDefinition,
  delayDefinition,
  manualTriggerDefinition,
  mergeDefinition,
  transformDefinition,
} from '@wira/contracts';
import { condition } from './condition';
import { delaySecondsFor } from './delay';
import { manualTrigger } from './manual-trigger';
import { merge } from './merge';
import { transform } from './transform';
import type { NodeContext, NodeImplementation } from './types';

export type { NodeContext, NodeImplementation };

export type RegisteredNode =
  | { definition: NodeDefinition; execution: 'task'; implementation: NodeImplementation }
  | { definition: NodeDefinition; execution: 'sleep'; seconds(parameters: JsonObject): number };

export interface NodeRegistry {
  get(type: string, version: number): RegisteredNode | undefined;
}

const registeredNodes: RegisteredNode[] = [
  { definition: manualTriggerDefinition, execution: 'task', implementation: manualTrigger },
  { definition: transformDefinition, execution: 'task', implementation: transform },
  { definition: conditionDefinition, execution: 'task', implementation: condition },
  { definition: mergeDefinition, execution: 'task', implementation: merge },
  { definition: delayDefinition, execution: 'sleep', seconds: delaySecondsFor },
];

export const workerNodeRegistry: NodeRegistry = {
  get(type, version) {
    return registeredNodes.find(
      (node) => node.definition.type === type && node.definition.version === version,
    );
  },
};
