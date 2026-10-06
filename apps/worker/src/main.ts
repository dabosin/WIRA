import { loadWorkerConfig } from './config';

const config = loadWorkerConfig();
const hatchet = config.HATCHET_CLIENT_TOKEN ? 'token set' : 'not configured (needed from M1)';
console.info(`[worker] ready; bucket ${config.S3_BUCKET}; Hatchet ${hatchet}`);

const keepAlive = setInterval(() => {}, 60_000);

function shutdown(signal: NodeJS.Signals): void {
  console.info(`[worker] ${signal} received, shutting down`);
  clearInterval(keepAlive);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
