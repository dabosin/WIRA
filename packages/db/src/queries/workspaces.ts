import { eq } from 'drizzle-orm';
import type { Database } from '../client';
import { workspaces, type WorkspaceRow } from '../schema/index';

export async function findWorkspaceById(
  db: Database,
  workspaceId: string,
): Promise<WorkspaceRow | undefined> {
  const rows = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  return rows[0];
}

export async function ensureWorkspace(
  db: Database,
  workspace: { id: string; name: string },
): Promise<void> {
  await db.insert(workspaces).values(workspace).onConflictDoNothing({ target: workspaces.id });
}
