import type { WorkflowGraph } from '@wira/contracts';
import {
  findVersion,
  findWorkflow,
  insertWorkflow,
  listVersions,
  listWorkflows,
  publishDraft,
  saveDraft,
  type Database,
  type WorkflowRow,
  type WorkflowVersionRow,
} from '@wira/db';

export interface WorkflowRepo {
  create(
    workspaceId: string,
    input: { name: string; draftGraph: WorkflowGraph },
  ): Promise<WorkflowRow>;
  list(workspaceId: string): Promise<WorkflowRow[]>;
  find(workspaceId: string, workflowId: string): Promise<WorkflowRow | undefined>;
  saveDraft(
    workspaceId: string,
    workflowId: string,
    graph: WorkflowGraph,
  ): Promise<WorkflowRow | undefined>;
  publish(
    workspaceId: string,
    workflowId: string,
    graph: WorkflowGraph,
  ): Promise<WorkflowVersionRow | undefined>;
  listVersions(workspaceId: string, workflowId: string): Promise<WorkflowVersionRow[]>;
  findVersion(workspaceId: string, versionId: string): Promise<WorkflowVersionRow | undefined>;
}

export function createWorkflowRepo(db: Database): WorkflowRepo {
  return {
    create: (workspaceId, input) => insertWorkflow(db, workspaceId, input),
    list: (workspaceId) => listWorkflows(db, workspaceId),
    find: (workspaceId, workflowId) => findWorkflow(db, workspaceId, workflowId),
    saveDraft: (workspaceId, workflowId, graph) => saveDraft(db, workspaceId, workflowId, graph),
    publish: (workspaceId, workflowId, graph) => publishDraft(db, workspaceId, workflowId, graph),
    listVersions: (workspaceId, workflowId) => listVersions(db, workspaceId, workflowId),
    findVersion: (workspaceId, versionId) => findVersion(db, workspaceId, versionId),
  };
}
