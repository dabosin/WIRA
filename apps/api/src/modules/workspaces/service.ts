import type { Principal, Workspace } from '@wira/contracts';
import { NotFoundError } from '@wira/core';
import type { WorkspaceRepo } from './repo';

export interface WorkspaceService {
  getCurrent(principal: Principal): Promise<Workspace>;
}

export function createWorkspaceService(repo: WorkspaceRepo): WorkspaceService {
  return {
    async getCurrent(principal) {
      const row = await repo.findById(principal.workspaceId);
      if (!row) {
        throw new NotFoundError('Workspace', principal.workspaceId);
      }
      return {
        id: row.id,
        name: row.name,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    },
  };
}
