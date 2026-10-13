import { z } from 'zod';

const base = { runId: z.uuid(), seq: z.number().int().positive(), occurredAt: z.iso.datetime() };
const step = { stepId: z.uuid(), nodeId: z.string().min(1) };

export const RunEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('run.started'), ...base }),
  z.object({ type: z.literal('run.succeeded'), ...base }),
  z.object({ type: z.literal('run.failed'), ...base, message: z.string() }),
  z.object({ type: z.literal('step.started'), ...base, ...step }),
  z.object({ type: z.literal('step.succeeded'), ...base, ...step }),
  z.object({ type: z.literal('step.failed'), ...base, ...step, message: z.string() }),
  z.object({ type: z.literal('step.skipped'), ...base, ...step }),
]);
export type RunEvent = z.infer<typeof RunEvent>;
