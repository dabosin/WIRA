import type { WorkflowNode } from '@wira/contracts';
import type { z } from 'zod';

/**
 * Child task results cross a process boundary, so check their shape. A throw here makes the
 * graph executor mark the node failed, which fails the run (it never counts as a skip).
 */
export function parseChild<T extends z.ZodType>(
  schema: T,
  result: unknown,
  node: Pick<WorkflowNode, 'id'>,
): z.infer<T> {
  const parsed = schema.safeParse(result);
  if (!parsed.success) throw new Error(`node ${node.id} returned an invalid result`);
  return parsed.data;
}
