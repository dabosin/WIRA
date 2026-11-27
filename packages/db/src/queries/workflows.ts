import type { WorkflowGraph, WorkflowLayout, XYPosition } from '@wira/contracts';
import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  workflowVersions,
  workflows,
  type WorkflowRow,
  type WorkflowVersionRow,
} from '../schema/index';

export type WorkflowWithState = WorkflowRow & {
  hasUnpublishedChanges: boolean;
};

const latestPublishedGraph = sql`(
  select ${workflowVersions.graph} from ${workflowVersions}
  where ${workflowVersions.workflowId} = ${workflows.id}
    and ${workflowVersions.kind} = 'published'
  order by ${workflowVersions.version} desc
  limit 1
)`;

// jsonb equality ignores key order; layout is deliberately not compared.
const withState = {
  ...getTableColumns(workflows),
  hasUnpublishedChanges: sql<boolean>`${workflows.draftGraph} is distinct from ${latestPublishedGraph}`,
};

export async function insertWorkflow(
  db: Database,
  workspaceId: string,
  input: { name: string; draftGraph: WorkflowGraph; draftLayout: WorkflowLayout },
): Promise<WorkflowWithState> {
  const [row] = await db
    .insert(workflows)
    .values({
      workspaceId,
      name: input.name,
      draftGraph: input.draftGraph,
      draftLayout: input.draftLayout,
    })
    .returning(withState);
  return row!;
}

export async function listWorkflows(
  db: Database,
  workspaceId: string,
): Promise<WorkflowWithState[]> {
  return db
    .select(withState)
    .from(workflows)
    .where(eq(workflows.workspaceId, workspaceId))
    .orderBy(asc(workflows.createdAt), asc(workflows.id));
}

export async function findWorkflow(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowWithState | undefined> {
  const rows = await db
    .select(withState)
    .from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}

/** Returns undefined when the workflow is missing or `baseRevision` is stale. */
export async function saveDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout; baseRevision: number },
): Promise<WorkflowWithState | undefined> {
  const [row] = await db
    .update(workflows)
    .set({
      draftGraph: input.graph,
      draftLayout: input.layout,
      draftRevision: sql`${workflows.draftRevision} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(workflows.id, workflowId),
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.draftRevision, input.baseRevision),
      ),
    )
    .returning(withState);
  return row;
}

/** Merges positions of nodes that exist in the draft graph. Does not touch the revision. */
export async function patchDraftLayout(
  db: Database,
  workspaceId: string,
  workflowId: string,
  positions: Record<string, XYPosition>,
): Promise<boolean> {
  const rows = await db
    .update(workflows)
    .set({
      draftLayout: sql`jsonb_set(
        ${workflows.draftLayout},
        '{positions}',
        coalesce(${workflows.draftLayout} -> 'positions', '{}'::jsonb) || coalesce((
          select jsonb_object_agg(patch.key, patch.value)
          from jsonb_each(${JSON.stringify(positions)}::jsonb) as patch
          where exists (
            select 1 from jsonb_array_elements(${workflows.draftGraph} -> 'nodes') as node
            where node ->> 'id' = patch.key
          )
        ), '{}'::jsonb)
      )`,
    })
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .returning({ id: workflows.id });
  return rows.length > 0;
}

export async function publishDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout },
): Promise<WorkflowVersionRow | undefined> {
  return db.transaction(async (tx) => {
    const [workflow] = await tx
      .update(workflows)
      .set({
        latestVersion: sql`${workflows.latestVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
      .returning();
    if (!workflow) return undefined;

    const [version] = await tx
      .insert(workflowVersions)
      .values({
        workspaceId,
        workflowId,
        kind: 'published',
        version: workflow.latestVersion,
        graph: input.graph,
        layout: input.layout,
        publishedAt: new Date(),
      })
      .returning();
    return version;
  });
}

export async function listVersions(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowVersionRow[]> {
  return db
    .select()
    .from(workflowVersions)
    .where(
      and(
        eq(workflowVersions.workflowId, workflowId),
        eq(workflowVersions.workspaceId, workspaceId),
        eq(workflowVersions.kind, 'published'),
      ),
    )
    .orderBy(asc(workflowVersions.version));
}

export async function findVersion(
  db: Database,
  workspaceId: string,
  versionId: string,
): Promise<WorkflowVersionRow | undefined> {
  const rows = await db
    .select()
    .from(workflowVersions)
    .where(and(eq(workflowVersions.id, versionId), eq(workflowVersions.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}

/**
 * Freezes the given (already validated) graph as a test snapshot, or returns the newest
 * test snapshot when its graph is equal. Layout is not compared.
 */
export async function freezeTestSnapshot(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout },
): Promise<WorkflowVersionRow | undefined> {
  return db.transaction(async (tx) => {
    const [workflow] = await tx
      .select({ id: workflows.id })
      .from(workflows)
      .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
      .for('update');
    if (!workflow) return undefined;

    const [newest] = await tx
      .select({
        ...getTableColumns(workflowVersions),
        sameGraph: sql<boolean>`${workflowVersions.graph} = ${JSON.stringify(input.graph)}::jsonb`,
      })
      .from(workflowVersions)
      .where(
        and(
          eq(workflowVersions.workflowId, workflowId),
          eq(workflowVersions.workspaceId, workspaceId),
          eq(workflowVersions.kind, 'test'),
        ),
      )
      .orderBy(desc(workflowVersions.createdAt), desc(workflowVersions.id))
      .limit(1);
    if (newest?.sameGraph) {
      const { sameGraph: _sameGraph, ...version } = newest;
      return version;
    }

    const [version] = await tx
      .insert(workflowVersions)
      .values({ workspaceId, workflowId, kind: 'test', graph: input.graph, layout: input.layout })
      .returning();
    return version;
  });
}
