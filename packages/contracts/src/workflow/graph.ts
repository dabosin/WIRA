import { z } from 'zod';
import { JsonObject } from '../json';

export const WorkflowNode = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  typeVersion: z.number().int().positive(),
  name: z.string().min(1).optional(),
  parameters: JsonObject,
});
export type WorkflowNode = z.infer<typeof WorkflowNode>;

export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().min(1).optional(),
  targetHandle: z.string().min(1).optional(),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdge>;

export const WorkflowGraph = z.object({
  formatVersion: z.literal(1),
  nodes: z.array(WorkflowNode),
  edges: z.array(WorkflowEdge),
});
export type WorkflowGraph = z.infer<typeof WorkflowGraph>;

export const GraphIssue = z.object({
  code: z.string(),
  message: z.string(),
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
  /** Location of a parameter problem inside `node.parameters`. */
  path: z.array(z.union([z.string(), z.number()])).optional(),
});
export type GraphIssue = z.infer<typeof GraphIssue>;

export const emptyGraph: WorkflowGraph = { formatVersion: 1, nodes: [], edges: [] };
