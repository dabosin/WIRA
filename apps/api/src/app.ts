import { serializerCompiler, validatorCompiler } from '@fastify/type-provider-zod';
import type { Principal } from '@wira/contracts';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerLocalAuth } from './auth/local-auth';
import { registerErrorHandler } from './errors';
import { healthRoutes } from './modules/health/routes';
import type { RunLauncher } from './hatchet/launcher';
import type { RunRepo } from './modules/runs/repo';
import { runRoutes } from './modules/runs/routes';
import { createRunService } from './modules/runs/service';
import type { WorkflowRepo } from './modules/workflows/repo';
import { workflowRoutes } from './modules/workflows/routes';
import { createWorkflowService } from './modules/workflows/service';
import type { WorkspaceRepo } from './modules/workspaces/repo';
import { workspaceRoutes } from './modules/workspaces/routes';
import { createWorkspaceService } from './modules/workspaces/service';

export interface AppDeps {
  principal: Principal;
  workspaceRepo: WorkspaceRepo;
  workflowRepo: WorkflowRepo;
  runRepo: RunRepo;
  runLauncher: RunLauncher;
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
  app.register(workflowRoutes(createWorkflowService(deps.workflowRepo)));
  app.register(runRoutes(createRunService(deps.runRepo, deps.runLauncher)));

  return app;
}
