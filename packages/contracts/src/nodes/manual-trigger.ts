import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const ManualTriggerParameters = z.object({}).strict();

export const manualTriggerDefinition: NodeDefinition = {
  type: 'manual-trigger',
  version: 1,
  kind: 'trigger',
  displayName: 'Manual trigger',
  description: 'Start the workflow by hand',
  incoming: 'none',
  outgoing: [null],
  parameters: ManualTriggerParameters,
  output: JsonObject,
};
