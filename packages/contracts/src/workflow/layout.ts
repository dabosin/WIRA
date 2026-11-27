import { z } from 'zod';

export const XYPosition = z.object({ x: z.number(), y: z.number() });
export type XYPosition = z.infer<typeof XYPosition>;

export const WorkflowLayout = z.object({
  positions: z.record(z.string().min(1), XYPosition),
});
export type WorkflowLayout = z.infer<typeof WorkflowLayout>;

export const emptyLayout: WorkflowLayout = { positions: {} };
