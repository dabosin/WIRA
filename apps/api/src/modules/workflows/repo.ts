import type { WorkflowGraph, WorkflowLayout, XYPosition } from '@wira/contracts';
import {
  findVersion,
  findWorkflow,
  insertWorkflow,
  listVersions,
  listWorkflows,
  patchDraftLayout,
  publishDraft,
  saveDraft,
  type Database,
  type WorkflowVersionRow,
  type WorkflowWithState,
} from '@wira/db';

export interface WorkflowRepo {
  create(
    workspaceId: string,
    input: { name: string; draftGraph: WorkflowGraph; draftLayout: WorkflowLayout },
  ): Promise<WorkflowWithState>;
  list(workspaceId: string): Promise<WorkflowWithState[]>;
  find(workspaceId: string, workflowId: string): Promise<WorkflowWithState | undefined>;
  saveDraft(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout; baseRevision: number },
  ): Promise<WorkflowWithState | undefined>;
  patchLayout(
    workspaceId: string,
    workflowId: string,
    positions: Record<string, XYPosition>,
  ): Promise<boolean>;
  publish(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout },
  ): Promise<WorkflowVersionRow | undefined>;
  listVersions(workspaceId: string, workflowId: string): Promise<WorkflowVersionRow[]>;
  findVersion(workspaceId: string, versionId: string): Promise<WorkflowVersionRow | undefined>;
}

export function createWorkflowRepo(db: Database): WorkflowRepo {
  return {
    create: (workspaceId, input) => insertWorkflow(db, workspaceId, input),
    list: (workspaceId) => listWorkflows(db, workspaceId),
    find: (workspaceId, workflowId) => findWorkflow(db, workspaceId, workflowId),
    saveDraft: (workspaceId, workflowId, input) => saveDraft(db, workspaceId, workflowId, input),
    patchLayout: (workspaceId, workflowId, positions) =>
      patchDraftLayout(db, workspaceId, workflowId, positions),
    publish: (workspaceId, workflowId, input) => publishDraft(db, workspaceId, workflowId, input),
    listVersions: (workspaceId, workflowId) => listVersions(db, workspaceId, workflowId),
    findVersion: (workspaceId, versionId) => findVersion(db, workspaceId, versionId),
  };
}
