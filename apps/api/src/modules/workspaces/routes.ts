import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { ErrorResponse, Workspace } from '@wira/contracts';
import type { WorkspaceService } from './service';

export function workspaceRoutes(service: WorkspaceService): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      '/workspaces/current',
      { schema: { response: { 200: Workspace, 404: ErrorResponse } } },
      async (request) => service.getCurrent(request.principal),
    );
  };
}
