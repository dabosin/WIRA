import { conditionDefinition } from './condition';
import { delayDefinition } from './delay';
import { manualTriggerDefinition } from './manual-trigger';
import { mergeDefinition } from './merge';
import { transformDefinition } from './transform';
import type { NodeDefinition } from './definition';

export const nodeDefinitions: readonly NodeDefinition[] = [
  manualTriggerDefinition,
  transformDefinition,
  conditionDefinition,
  mergeDefinition,
  delayDefinition,
];
