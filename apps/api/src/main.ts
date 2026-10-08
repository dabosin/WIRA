import { createLocalPrincipal } from '@wira/core';
import { createDb } from '@wira/db';
import { buildApp } from './app';
import { loadApiConfig } from './config';
import { createHatchetClient } from './hatchet/client';
import { createHatchetRunLauncher } from './hatchet/launcher';
import { createRunRepo } from './modules/runs/repo';
import { createWorkflowRepo } from './modules/workflows/repo';
import { createWorkspaceRepo } from './modules/workspaces/repo';

const config = loadApiConfig();
const { db, close } = createDb(config.DATABASE_URL);

const hatchet = createHatchetClient({
  token: config.HATCHET_CLIENT_TOKEN,
  tlsStrategy: config.HATCHET_CLIENT_TLS_STRATEGY,
});

const app = buildApp({
  principal: createLocalPrincipal({
    userId: config.LOCAL_USER_ID,
    workspaceId: config.LOCAL_WORKSPACE_ID,
  }),
  workspaceRepo: createWorkspaceRepo(db),
  workflowRepo: createWorkflowRepo(db),
  runRepo: createRunRepo(db),
  runLauncher: createHatchetRunLauncher(hatchet),
  logger: true,
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  await close();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

await app.listen({ host: config.API_HOST, port: config.API_PORT });
