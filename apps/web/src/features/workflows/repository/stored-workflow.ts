import { WorkflowGraph } from '@wira/contracts';
import { z } from 'zod';

export const StoredWorkflow = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  graph: WorkflowGraph,
  positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StoredWorkflow = z.infer<typeof StoredWorkflow>;

export type WorkflowSaveInput = Pick<StoredWorkflow, 'id' | 'graph' | 'positions'>;

export interface WorkflowRepository {
  list(): Promise<StoredWorkflow[]>;
  get(id: string): Promise<StoredWorkflow | null>;
  create(name: string): Promise<StoredWorkflow>;
  save(input: WorkflowSaveInput): Promise<StoredWorkflow>;
}
