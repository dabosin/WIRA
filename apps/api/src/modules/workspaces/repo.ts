import { findWorkspaceById, type Database, type WorkspaceRow } from '@wira/db';

export interface WorkspaceRepo {
  findById(workspaceId: string): Promise<WorkspaceRow | undefined>;
}

export function createWorkspaceRepo(db: Database): WorkspaceRepo {
  return {
    findById: (workspaceId) => findWorkspaceById(db, workspaceId),
  };
}
