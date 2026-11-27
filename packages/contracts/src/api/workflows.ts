import { z } from 'zod';
import { ErrorResponse } from './error';
import { GraphIssue, WorkflowGraph } from '../workflow/graph';
import { WorkflowLayout } from '../workflow/layout';

const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const CreateWorkflowInput = z.object({
  name: z.string().min(1),
  graph: WorkflowGraph.optional(),
  layout: WorkflowLayout.optional(),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInput>;

export const WorkflowSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  latestVersion: z.number().int().nonnegative(),
  ...timestamps,
});
export type WorkflowSummary = z.infer<typeof WorkflowSummary>;

export const WorkflowDetail = WorkflowSummary.extend({
  draftGraph: WorkflowGraph,
  draftLayout: WorkflowLayout,
  draftRevision: z.number().int().nonnegative(),
  hasUnpublishedChanges: z.boolean(),
});
export type WorkflowDetail = z.infer<typeof WorkflowDetail>;

export const SaveDraftInput = z.object({
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  baseRevision: z.number().int().nonnegative(),
});
export type SaveDraftInput = z.infer<typeof SaveDraftInput>;

export const PatchLayoutInput = z.object({ positions: WorkflowLayout.shape.positions });
export type PatchLayoutInput = z.infer<typeof PatchLayoutInput>;

const versionBase = { id: z.uuid(), workflowId: z.uuid(), createdAt: z.iso.datetime() };

export const PublishedVersionSummary = z.object({
  kind: z.literal('published'),
  ...versionBase,
  version: z.number().int().positive(),
  publishedAt: z.iso.datetime(),
});
export type PublishedVersionSummary = z.infer<typeof PublishedVersionSummary>;

export const TestSnapshotSummary = z.object({ kind: z.literal('test'), ...versionBase });
export type TestSnapshotSummary = z.infer<typeof TestSnapshotSummary>;

export const WorkflowVersionSummary = z.discriminatedUnion('kind', [
  PublishedVersionSummary,
  TestSnapshotSummary,
]);
export type WorkflowVersionSummary = z.infer<typeof WorkflowVersionSummary>;

const versionContent = { graph: WorkflowGraph, layout: WorkflowLayout };

export const PublishedVersionDetail = PublishedVersionSummary.extend(versionContent);
export type PublishedVersionDetail = z.infer<typeof PublishedVersionDetail>;

export const TestSnapshotDetail = TestSnapshotSummary.extend(versionContent);
export type TestSnapshotDetail = z.infer<typeof TestSnapshotDetail>;

export const WorkflowVersionDetail = z.discriminatedUnion('kind', [
  PublishedVersionDetail,
  TestSnapshotDetail,
]);
export type WorkflowVersionDetail = z.infer<typeof WorkflowVersionDetail>;

export const InvalidGraphResponse = ErrorResponse.extend({ issues: z.array(GraphIssue) });
export type InvalidGraphResponse = z.infer<typeof InvalidGraphResponse>;

export const WorkflowList = z.array(WorkflowSummary);
export const WorkflowVersionList = z.array(PublishedVersionSummary);
