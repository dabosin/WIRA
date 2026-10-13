import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const TransformParameters = z
  .object({
    fields: z.record(z.string().min(1), z.string().min(1)),
  })
  .strict();

export const transformDefinition: NodeDefinition = {
  type: 'transform',
  version: 1,
  kind: 'action',
  displayName: 'Transform',
  incoming: 'one',
  outgoing: [null],
  parameters: TransformParameters,
  output: JsonObject,
};
