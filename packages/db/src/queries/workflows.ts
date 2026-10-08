import type { WorkflowGraph } from '@wira/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  workflowVersions,
  workflows,
  type WorkflowRow,
  type WorkflowVersionRow,
} from '../schema/index';

export async function insertWorkflow(
  db: Database,
  workspaceId: string,
  input: { name: string; draftGraph: WorkflowGraph },
): Promise<WorkflowRow> {
  const [row] = await db
    .insert(workflows)
    .values({
      workspaceId,
      name: input.name,
      draftGraph: input.draftGraph,
    })
    .returning();
  return row!;
}

export async function listWorkflows(db: Database, workspaceId: string): Promise<WorkflowRow[]> {
  return db
    .select()
    .from(workflows)
    .where(eq(workflows.workspaceId, workspaceId))
    .orderBy(asc(workflows.createdAt), asc(workflows.id));
}

export async function findWorkflow(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowRow | undefined> {
  const rows = await db
    .select()
    .from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}

export async function saveDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  graph: WorkflowGraph,
): Promise<WorkflowRow | undefined> {
  const [row] = await db
    .update(workflows)
    .set({ draftGraph: graph, updatedAt: new Date() })
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .returning();
  return row;
}

export async function publishDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  graph: WorkflowGraph,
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
        version: workflow.latestVersion,
        graph,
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
      ),
    )
    .orderBy(asc(workflowVersions.createdAt), asc(workflowVersions.id));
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
