import { z } from 'zod';
import type { NodeDefinition } from './definition';

export const DELAY_UNITS = { seconds: 1, minutes: 60, hours: 3_600, days: 86_400 } as const;
export type DelayUnit = keyof typeof DELAY_UNITS;
export const MAX_DELAY_SECONDS = 7 * DELAY_UNITS.days;

export function delaySeconds(parameters: { amount: number; unit: DelayUnit }): number {
  return parameters.amount * DELAY_UNITS[parameters.unit];
}

export const DelayParameters = z
  .object({
    amount: z.number().int().positive().meta({ title: 'Amount' }),
    unit: z
      .enum(Object.keys(DELAY_UNITS) as [DelayUnit, ...DelayUnit[]])
      .meta({ title: 'Unit', default: 'seconds' }),
  })
  .strict()
  .refine((parameters) => delaySeconds(parameters) <= MAX_DELAY_SECONDS, {
    message: 'A delay can be at most 7 days',
  });
export type DelayParameters = z.infer<typeof DelayParameters>;

export const DelayOutput = z.object({}).strict();

export const delayDefinition: NodeDefinition = {
  type: 'delay',
  utility: true,
  version: 1,
  kind: 'action',
  displayName: 'Delay',
  description: 'Pause before the next step',
  incoming: 'one',
  outgoing: [null],
  parameters: DelayParameters,
  output: DelayOutput,
};
