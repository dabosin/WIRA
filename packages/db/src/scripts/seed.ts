import { z } from 'zod';
import { createDb } from '../client';
import { ensureWorkspace } from '../queries/workspaces';
import { readEnv } from './env';

const env = readEnv(z.object({ DATABASE_URL: z.url(), LOCAL_WORKSPACE_ID: z.uuid() }));
const { db, close } = createDb(env.DATABASE_URL);

try {
  await ensureWorkspace(db, { id: env.LOCAL_WORKSPACE_ID, name: 'Local workspace' });
  console.info(`Local workspace ${env.LOCAL_WORKSPACE_ID} is seeded`);
} finally {
  await close();
}
