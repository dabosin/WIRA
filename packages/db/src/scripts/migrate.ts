import { z } from 'zod';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { readEnv } from './env';

const env = readEnv(z.object({ DATABASE_URL: z.url() }));
const { db, close } = createDb(env.DATABASE_URL);

try {
  await runMigrations(db);
  console.info('Migrations applied');
} finally {
  await close();
}
