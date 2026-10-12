import { z } from 'zod';
import { ErrorResponse } from './error';
import { GraphIssue, WorkflowGraph } from '../workflow/graph';
import { WorkflowLayout } from '../workflow/layout';

const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const CreateWorkflowInput = z.object({
  name: z.string().min(1),
  graph: WorkflowGraph.optional(),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInput>;

export const WorkflowSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  latestVersion: z.number().int().nonnegative(),
  ...timestamps,
});
export type WorkflowSummary = z.infer<typeof WorkflowSummary>;

export const WorkflowDetail = WorkflowSummary.extend({ draftGraph: WorkflowGraph });
export type WorkflowDetail = z.infer<typeof WorkflowDetail>;

export const SaveDraftInput = z.object({ graph: WorkflowGraph });
export type SaveDraftInput = z.infer<typeof SaveDraftInput>;

export const WorkflowVersionSummary = z.object({
  id: z.uuid(),
  workflowId: z.uuid(),
  version: z.number().int().positive(),
  publishedAt: z.iso.datetime(),
});
export type WorkflowVersionSummary = z.infer<typeof WorkflowVersionSummary>;

export const WorkflowVersionDetail = WorkflowVersionSummary.extend({ graph: WorkflowGraph });
export type WorkflowVersionDetail = z.infer<typeof WorkflowVersionDetail>;

export const InvalidGraphResponse = ErrorResponse.extend({ issues: z.array(GraphIssue) });
export type InvalidGraphResponse = z.infer<typeof InvalidGraphResponse>;

export const WorkflowList = z.array(WorkflowSummary);
export const WorkflowVersionList = z.array(WorkflowVersionSummary);

export const PatchLayoutInput = z.object({ positions: WorkflowLayout.shape.positions });
export type PatchLayoutInput = z.infer<typeof PatchLayoutInput>;
