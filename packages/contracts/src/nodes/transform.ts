import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';
import { JsonPointer } from '../pointer';

export const TransformParameters = z
  .object({
    fields: z.record(z.string().min(1), JsonPointer).meta({
      title: 'Fields',
      description: 'Output key and the value it takes',
    }),
  })
  .strict();

export const transformDefinition: NodeDefinition = {
  type: 'transform',
  version: 1,
  kind: 'action',
  displayName: 'Transform',
  description: 'Pick values from earlier steps into new fields',
  incoming: 'one',
  outgoing: [null],
  parameters: TransformParameters,
  output: JsonObject,
};
