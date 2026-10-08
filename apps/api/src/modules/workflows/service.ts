import type {
  CreateWorkflowInput,
  Principal,
  SaveDraftInput,
  WorkflowDetail,
  WorkflowSummary,
  WorkflowVersionDetail,
  WorkflowVersionSummary,
} from '@wira/contracts';
import { emptyGraph, nodeDefinitions } from '@wira/contracts';
import { InvalidGraphError, NotFoundError, validateGraph } from '@wira/core';
import type { WorkflowRow, WorkflowVersionRow } from '@wira/db';
import type { WorkflowRepo } from './repo';

export interface WorkflowService {
  create(principal: Principal, input: CreateWorkflowInput): Promise<WorkflowDetail>;
  list(principal: Principal): Promise<WorkflowSummary[]>;
  get(principal: Principal, workflowId: string): Promise<WorkflowDetail>;
  saveDraft(
    principal: Principal,
    workflowId: string,
    input: SaveDraftInput,
  ): Promise<WorkflowDetail>;
  publish(principal: Principal, workflowId: string): Promise<WorkflowVersionDetail>;
  listVersions(principal: Principal, workflowId: string): Promise<WorkflowVersionSummary[]>;
  getVersion(principal: Principal, versionId: string): Promise<WorkflowVersionDetail>;
}

function toWorkflowDetail(row: WorkflowRow): WorkflowDetail {
  return {
    id: row.id,
    name: row.name,
    latestVersion: row.latestVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    draftGraph: row.draftGraph,
  };
}

function toVersionDetail(row: WorkflowVersionRow): WorkflowVersionDetail {
  return {
    id: row.id,
    workflowId: row.workflowId,
    version: row.version,
    publishedAt: row.publishedAt.toISOString(),
    graph: row.graph,
  };
}

function toVersionSummary(row: WorkflowVersionRow): WorkflowVersionSummary {
  return {
    id: row.id,
    workflowId: row.workflowId,
    version: row.version,
    publishedAt: row.publishedAt.toISOString(),
  };
}

export function createWorkflowService(repo: WorkflowRepo): WorkflowService {
  return {
    async create(principal, input) {
      const row = await repo.create(principal.workspaceId, {
        name: input.name,
        draftGraph: input.graph ?? emptyGraph,
      });
      return toWorkflowDetail(row);
    },

    async list(principal) {
      const rows = await repo.list(principal.workspaceId);
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        latestVersion: row.latestVersion,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }));
    },

    async get(principal, workflowId) {
      const row = await repo.find(principal.workspaceId, workflowId);
      if (!row) throw new NotFoundError('Workflow', workflowId);
      return toWorkflowDetail(row);
    },

    async saveDraft(principal, workflowId, input) {
      const row = await repo.saveDraft(principal.workspaceId, workflowId, input.graph);
      if (!row) throw new NotFoundError('Workflow', workflowId);
      return toWorkflowDetail(row);
    },

    async publish(principal, workflowId) {
      const workflow = await repo.find(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
      if (issues.length > 0) throw new InvalidGraphError(issues);
      const version = await repo.publish(principal.workspaceId, workflowId, workflow.draftGraph);
      if (!version) throw new NotFoundError('Workflow', workflowId);
      return toVersionDetail(version);
    },

    async listVersions(principal, workflowId) {
      const rows = await repo.listVersions(principal.workspaceId, workflowId);
      return rows.map(toVersionSummary);
    },

    async getVersion(principal, versionId) {
      const row = await repo.findVersion(principal.workspaceId, versionId);
      if (!row) throw new NotFoundError('WorkflowVersion', versionId);
      return toVersionDetail(row);
    },
  };
}
