import { z } from 'zod';
import { JsonValue } from '../json';
import type { NodeDefinition } from './definition';
import { JsonPointer } from '../pointer';

const pointer = JsonPointer.meta({ title: 'Field' });

export const ConditionRule = z.discriminatedUnion('operator', [
  z
    .object({
      pointer,
      operator: z
        .enum(['equals', 'notEquals', 'greaterThan', 'lessThan', 'contains'])
        .meta({ title: 'Operator' }),
      value: JsonValue.meta({ title: 'Value', widget: 'json' }),
    })
    .strict(),
  z
    .object({ pointer, operator: z.enum(['exists', 'isEmpty']).meta({ title: 'Operator' }) })
    .strict(),
]);
export type ConditionRule = z.infer<typeof ConditionRule>;

export const ConditionParameters = z
  .object({
    combinator: z.enum(['all', 'any']).meta({
      title: 'Match',
      default: 'all',
      optionLabels: { all: 'All rules', any: 'Any rule' },
    }),
    rules: z.array(ConditionRule).min(1).meta({ title: 'Rules' }),
  })
  .strict();
export type ConditionParameters = z.infer<typeof ConditionParameters>;

export const ConditionOutput = z.object({ result: z.boolean() }).strict();

export const conditionDefinition: NodeDefinition = {
  type: 'condition',
  utility: true,
  version: 1,
  kind: 'action',
  displayName: 'Condition',
  description: 'Branch on a true or false check',
  incoming: 'one',
  outgoing: ['true', 'false'],
  parameters: ConditionParameters,
  output: ConditionOutput,
};
