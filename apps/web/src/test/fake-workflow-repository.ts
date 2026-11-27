import {
  emptyGraph,
  emptyLayout,
  nodeDefinitions,
  type PublishedVersionDetail,
  type RunView,
  type WorkflowDetail,
  type WorkflowGraph,
  type WorkflowLayout,
  type WorkflowSummary,
} from '@wira/contracts';
import { validateGraph } from '@wira/core';
import { ApiError } from '../api';
import { newWorkflowDocument } from '../features/workflows/editor/model/new-workflow';
import {
  DraftConflictError,
  InvalidGraphApiError,
  type WorkflowRepository,
} from '../features/workflows/repository/workflow-repository';

export interface FakeWorkflowRepository extends WorkflowRepository {
  /** Replaces a draft as another tab would, bumping its revision. */
  saveFromElsewhere(id: string, graph: WorkflowGraph, layout?: WorkflowLayout): void;
}

interface Entry {
  detail: WorkflowDetail;
  publishedGraph: WorkflowGraph | null;
}

function toSummary(detail: WorkflowDetail): WorkflowSummary {
  return {
    id: detail.id,
    name: detail.name,
    latestVersion: detail.latestVersion,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

/**
 * TEST DOUBLE. Never import this from application code; it exists only so component and
 * saver tests can run without an API or a database.
 *
 * A stateful fake of the API behind `WorkflowRepository`: revisions and 409 conflicts, layout
 * merges that drop unknown node ids, graph validation on publish and test runs, and runs that
 * finish on the first `getRun`. It must be kept in step with the API's behaviour (see the
 * workflow and run routes in `apps/api`); the API's own tests are the source of truth.
 */
export function createFakeWorkflowRepository(
  now: () => Date = () => new Date(),
): FakeWorkflowRepository {
  const entries = new Map<string, Entry>();
  const runs = new Map<string, RunView>();
  const runWorkflows = new Map<string, string>();

  function entryFor(id: string): Entry {
    const entry = entries.get(id);
    if (!entry) throw new ApiError(404, { message: `Workflow ${id} not found` }, 'not found');
    return entry;
  }

  function current(entry: Entry): WorkflowDetail {
    const { draftGraph } = entry.detail;
    return structuredClone({
      ...entry.detail,
      hasUnpublishedChanges:
        entry.publishedGraph === null ||
        JSON.stringify(entry.publishedGraph) !== JSON.stringify(draftGraph),
    });
  }

  function assertValid(entry: Entry): void {
    const issues = validateGraph(entry.detail.draftGraph, nodeDefinitions);
    if (issues.length > 0) throw new InvalidGraphApiError(issues);
  }

  return {
    async list() {
      return [...entries.values()].map((entry) => toSummary(current(entry)));
    },

    async get(id) {
      const entry = entries.get(id);
      return entry ? current(entry) : null;
    },

    async create(input) {
      const timestamp = now().toISOString();
      const entry: Entry = {
        publishedGraph: null,
        detail: {
          id: crypto.randomUUID(),
          name: input.name,
          latestVersion: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
          draftGraph: structuredClone(input.graph ?? emptyGraph),
          draftLayout: structuredClone(input.layout ?? emptyLayout),
          draftRevision: 0,
          hasUnpublishedChanges: true,
        },
      };
      entries.set(entry.detail.id, entry);
      return current(entry);
    },

    async saveDraft(id, input) {
      const entry = entryFor(id);
      if (input.baseRevision !== entry.detail.draftRevision) throw new DraftConflictError();
      entry.detail = {
        ...entry.detail,
        draftGraph: structuredClone(input.graph),
        draftLayout: structuredClone(input.layout),
        draftRevision: entry.detail.draftRevision + 1,
        updatedAt: now().toISOString(),
      };
      return current(entry);
    },

    async patchLayout(id, input) {
      const entry = entryFor(id);
      const known = new Set(entry.detail.draftGraph.nodes.map((node) => node.id));
      const kept = Object.entries(input.positions).filter(([nodeId]) => known.has(nodeId));
      entry.detail = {
        ...entry.detail,
        draftLayout: {
          positions: { ...entry.detail.draftLayout.positions, ...Object.fromEntries(kept) },
        },
      };
    },

    async publish(id): Promise<PublishedVersionDetail> {
      const entry = entryFor(id);
      assertValid(entry);
      const timestamp = now().toISOString();
      const version = entry.detail.latestVersion + 1;
      entry.publishedGraph = structuredClone(entry.detail.draftGraph);
      entry.detail = { ...entry.detail, latestVersion: version, updatedAt: timestamp };
      return {
        kind: 'published',
        id: crypto.randomUUID(),
        workflowId: id,
        version,
        publishedAt: timestamp,
        createdAt: timestamp,
        graph: structuredClone(entry.detail.draftGraph),
        layout: structuredClone(entry.detail.draftLayout),
      };
    },

    async startTestRun(id, input) {
      assertValid(entryFor(id));
      const run: RunView = {
        id: crypto.randomUUID(),
        workflowVersionId: crypto.randomUUID(),
        status: 'queued',
        triggerPayload: structuredClone(input.triggerPayload),
        error: null,
        hatchetRunId: null,
        startedAt: null,
        finishedAt: null,
        createdAt: now().toISOString(),
        steps: [],
      };
      runs.set(run.id, run);
      runWorkflows.set(run.id, id);
      return structuredClone(run);
    },

    async getRun(id) {
      const run = runs.get(id);
      if (!run) throw new ApiError(404, { message: `Run ${id} not found` }, 'not found');
      const finished: RunView = {
        ...run,
        status: 'succeeded',
        startedAt: run.createdAt,
        finishedAt: now().toISOString(),
      };
      runs.set(id, finished);
      return structuredClone(finished);
    },

    async listRuns(workflowId, options) {
      entryFor(workflowId);
      const newestFirst = [...runs.values()]
        .filter((run) => runWorkflows.get(run.id) === workflowId)
        .reverse();
      const start = options?.before
        ? newestFirst.findIndex((run) => run.id === options.before) + 1
        : 0;
      const page = newestFirst.slice(start, start + 20);
      const last = page.at(-1);
      return structuredClone({
        items: page.map((run) => ({
          id: run.id,
          workflowVersionId: run.workflowVersionId,
          versionKind: 'test' as const,
          version: null,
          status: run.status,
          error: run.error,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          createdAt: run.createdAt,
        })),
        nextCursor: last && start + 20 < newestFirst.length ? last.id : null,
      });
    },

    saveFromElsewhere(id, graph, layout) {
      const entry = entryFor(id);
      entry.detail = {
        ...entry.detail,
        draftGraph: structuredClone(graph),
        draftLayout: structuredClone(layout ?? entry.detail.draftLayout),
        draftRevision: entry.detail.draftRevision + 1,
        updatedAt: now().toISOString(),
      };
    },
  };
}

export async function seedWorkflow(
  repository: WorkflowRepository,
  name: string,
): Promise<WorkflowDetail> {
  const document = newWorkflowDocument();
  return repository.create({
    name,
    graph: document.graph,
    layout: { positions: document.positions },
  });
}
