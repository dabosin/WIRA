import { manualTriggerDefinition } from './manual-trigger';
import { transformDefinition } from './transform';
import type { NodeDefinition } from './definition';

export const nodeDefinitions: readonly NodeDefinition[] = [
  manualTriggerDefinition,
  transformDefinition,
];
