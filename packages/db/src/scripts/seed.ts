import { z } from 'zod';
import { createDb } from '../client';
import { readEnv } from './env';
import { seedLocalWorkspace } from './seed-local-workspace';

const env = readEnv(z.object({ DATABASE_URL: z.url(), LOCAL_WORKSPACE_ID: z.uuid() }));
const { db, close } = createDb(env.DATABASE_URL);

try {
  await seedLocalWorkspace(db, env.LOCAL_WORKSPACE_ID);
  console.info(`Local workspace ${env.LOCAL_WORKSPACE_ID} is seeded`);
} finally {
  await close();
}
