import { inArray } from 'drizzle-orm';
import type { Database } from './client';
import { runEvents, runs, steps, workflowVersions, workflows, workspaces } from './schema/index';

export async function deleteWorkspaces(db: Database, workspaceIds: string[]): Promise<void> {
  if (workspaceIds.length === 0) return;
  await db.delete(runEvents).where(inArray(runEvents.workspaceId, workspaceIds));
  await db.delete(steps).where(inArray(steps.workspaceId, workspaceIds));
  await db.delete(runs).where(inArray(runs.workspaceId, workspaceIds));
  await db.delete(workflowVersions).where(inArray(workflowVersions.workspaceId, workspaceIds));
  await db.delete(workflows).where(inArray(workflows.workspaceId, workspaceIds));
  await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
}
