import { z } from 'zod';
import type { NodeDefinition } from './definition';

const pointer = z.string().startsWith('/');

export const ConditionRule = z.discriminatedUnion('operator', [
  z
    .object({
      pointer,
      operator: z.enum(['equals', 'notEquals', 'greaterThan', 'lessThan', 'contains']),
      value: z.json(),
    })
    .strict(),
  z.object({ pointer, operator: z.enum(['exists', 'isEmpty']) }).strict(),
]);
export type ConditionRule = z.infer<typeof ConditionRule>;

export const ConditionParameters = z
  .object({
    combinator: z.enum(['all', 'any']),
    rules: z.array(ConditionRule).min(1),
  })
  .strict();
export type ConditionParameters = z.infer<typeof ConditionParameters>;

export const ConditionOutput = z.object({ result: z.boolean() }).strict();

export const conditionDefinition: NodeDefinition = {
  type: 'condition',
  version: 1,
  kind: 'action',
  displayName: 'Condition',
  incoming: 'one',
  outgoing: ['true', 'false'],
  parameters: ConditionParameters,
  output: ConditionOutput,
};
