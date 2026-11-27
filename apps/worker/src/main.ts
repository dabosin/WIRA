import { createDb } from '@wira/db';
import { loadWorkerConfig } from './config';
import { createHatchetClient } from './hatchet/client';
import { createWorkerTasks } from './hatchet/tasks';
import { workerNodeRegistry } from './nodes/registry';
import { createDbStepStore } from './steps/db-step-store';

const config = loadWorkerConfig();
const { db, close } = createDb(config.DATABASE_URL);
const hatchet = createHatchetClient({
  token: config.HATCHET_CLIENT_TOKEN,
  tlsStrategy: config.HATCHET_CLIENT_TLS_STRATEGY,
});
const tasks = createWorkerTasks(hatchet, {
  store: createDbStepStore(db),
  registry: workerNodeRegistry,
});

const worker = await hatchet.worker('wira', {
  workflows: [
    tasks.interpreter,
    tasks.startRun,
    tasks.runNode,
    tasks.startDelay,
    tasks.finishDelay,
    tasks.skipNode,
    tasks.finishRun,
  ],
  slots: 100,
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.info(`[worker] ${signal} received, shutting down`);
  await worker.stop();
  await close();
  process.exit(0);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

void worker.start();
await worker.waitUntilReady();
console.info(`[worker] ready; bucket ${config.S3_BUCKET}`);
