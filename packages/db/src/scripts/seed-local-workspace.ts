import type { Database } from '../client';
import { ensureWorkspace } from '../queries/workspaces';

export async function seedLocalWorkspace(db: Database, workspaceId: string): Promise<void> {
  await ensureWorkspace(db, { id: workspaceId, name: 'Local workspace' });
}
