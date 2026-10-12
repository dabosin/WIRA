import type {
  CreateWorkflowInput,
  PatchLayoutInput,
  Principal,
  PublishedVersionDetail,
  PublishedVersionSummary,
  SaveDraftInput,
  WorkflowDetail,
  WorkflowSummary,
  WorkflowVersionDetail,
  WorkflowVersionSummary,
} from '@wira/contracts';
import { emptyGraph, emptyLayout, nodeDefinitions } from '@wira/contracts';
import {
  ConflictError,
  InvalidGraphError,
  NotFoundError,
  keepKnownPositions,
  validateGraph,
} from '@wira/core';
import type { WorkflowVersionRow, WorkflowWithState } from '@wira/db';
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
  patchLayout(principal: Principal, workflowId: string, input: PatchLayoutInput): Promise<void>;
  publish(principal: Principal, workflowId: string): Promise<PublishedVersionDetail>;
  listVersions(principal: Principal, workflowId: string): Promise<PublishedVersionSummary[]>;
  getVersion(principal: Principal, versionId: string): Promise<WorkflowVersionDetail>;
}

function toWorkflowSummary(row: WorkflowWithState): WorkflowSummary {
  return {
    id: row.id,
    name: row.name,
    latestVersion: row.latestVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toWorkflowDetail(row: WorkflowWithState): WorkflowDetail {
  return {
    ...toWorkflowSummary(row),
    draftGraph: row.draftGraph,
    draftLayout: row.draftLayout,
    draftRevision: row.draftRevision,
    hasUnpublishedChanges: row.hasUnpublishedChanges,
  };
}

function toPublishedSummary(row: WorkflowVersionRow): PublishedVersionSummary {
  if (row.kind !== 'published' || row.version === null || row.publishedAt === null) {
    throw new Error(`Version ${row.id} is not a published version`);
  }
  return {
    kind: 'published',
    id: row.id,
    workflowId: row.workflowId,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
    publishedAt: row.publishedAt.toISOString(),
  };
}

function toVersionSummary(row: WorkflowVersionRow): WorkflowVersionSummary {
  if (row.kind === 'test') {
    return {
      kind: 'test',
      id: row.id,
      workflowId: row.workflowId,
      createdAt: row.createdAt.toISOString(),
    };
  }
  return toPublishedSummary(row);
}

function toVersionDetail(row: WorkflowVersionRow): WorkflowVersionDetail {
  return { ...toVersionSummary(row), graph: row.graph, layout: row.layout };
}

export function createWorkflowService(repo: WorkflowRepo): WorkflowService {
  return {
    async create(principal, input) {
      const graph = input.graph ?? emptyGraph;
      const row = await repo.create(principal.workspaceId, {
        name: input.name,
        draftGraph: graph,
        draftLayout: keepKnownPositions(graph, input.layout ?? emptyLayout),
      });
      return toWorkflowDetail(row);
    },

    async list(principal) {
      const rows = await repo.list(principal.workspaceId);
      return rows.map(toWorkflowSummary);
    },

    async get(principal, workflowId) {
      const row = await repo.find(principal.workspaceId, workflowId);
      if (!row) throw new NotFoundError('Workflow', workflowId);
      return toWorkflowDetail(row);
    },

    async saveDraft(principal, workflowId, input) {
      const row = await repo.saveDraft(principal.workspaceId, workflowId, {
        graph: input.graph,
        layout: keepKnownPositions(input.graph, input.layout),
        baseRevision: input.baseRevision,
      });
      if (row) return toWorkflowDetail(row);
      const existing = await repo.find(principal.workspaceId, workflowId);
      if (!existing) throw new NotFoundError('Workflow', workflowId);
      throw new ConflictError(`Workflow ${workflowId} was changed by another save`);
    },

    async patchLayout(principal, workflowId, input) {
      const matched = await repo.patchLayout(principal.workspaceId, workflowId, input.positions);
      if (!matched) throw new NotFoundError('Workflow', workflowId);
    },

    async publish(principal, workflowId) {
      const workflow = await repo.find(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
      if (issues.length > 0) throw new InvalidGraphError(issues);
      const version = await repo.publish(principal.workspaceId, workflowId, {
        graph: workflow.draftGraph,
        layout: workflow.draftLayout,
      });
      if (!version) throw new NotFoundError('Workflow', workflowId);
      return { ...toPublishedSummary(version), graph: version.graph, layout: version.layout };
    },

    async listVersions(principal, workflowId) {
      const rows = await repo.listVersions(principal.workspaceId, workflowId);
      return rows.map(toPublishedSummary);
    },

    async getVersion(principal, versionId) {
      const row = await repo.findVersion(principal.workspaceId, versionId);
      if (!row) throw new NotFoundError('WorkflowVersion', versionId);
      return toVersionDetail(row);
    },
  };
}
