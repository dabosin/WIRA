import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import type { Principal } from '@wira/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerLocalAuth } from './auth/local-auth';
import { registerErrorHandler } from './errors';
import { healthRoutes } from './modules/health/routes';
import type { WorkspaceRepo } from './modules/workspaces/repo';
import { workspaceRoutes } from './modules/workspaces/routes';
import { createWorkspaceService } from './modules/workspaces/service';

export interface AppDeps {
  principal: Principal;
  workspaceRepo: WorkspaceRepo;
  logger?: boolean;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerLocalAuth(app, deps.principal);
  registerErrorHandler(app);

  app.register(healthRoutes);
  app.register(workspaceRoutes(createWorkspaceService(deps.workspaceRepo)));

  return app;
}
