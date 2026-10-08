import { HatchetClient, type JsonObject } from '@hatchet-dev/typescript-sdk/v1';
import { afterAll, describe, expect, it } from 'vitest';

const token = process.env.HATCHET_CLIENT_TOKEN;
if (!token) {
  throw new Error(
    'HATCHET_CLIENT_TOKEN is required; create one in the Hatchet dashboard at http://127.0.0.1:8888',
  );
}

const hatchet = HatchetClient.init({
  token,
  tls_config: { tls_strategy: 'none' },
  log_level: 'INFO',
});

const runs = new Map<string, number>();
let parentEntries = 0;

const child = hatchet.task<{ name: string; ms: number }, { name: string }>({
  name: 'wira-replay-spike-child',
  fn: async (input) => {
    runs.set(input.name, (runs.get(input.name) ?? 0) + 1);
    await new Promise((resolve) => setTimeout(resolve, input.ms));
    return { name: input.name };
  },
});

const parent = hatchet.durableTask<JsonObject, { slow: string; fast: string; join: string }>({
  name: 'wira-replay-spike-parent',
  executionTimeout: '2m',
  evictionPolicy: { ttl: '2s', allowCapacityEviction: true, priority: 0 },
  fn: async (_input, ctx) => {
    parentEntries += 1;
    const slow = ctx.spawnChild(child, { name: 'slow', ms: 4000 }, { key: 'slow' });
    const fast = ctx.spawnChild(child, { name: 'fast', ms: 500 }, { key: 'fast' });
    const [slowOut, fastOut] = await Promise.all([slow, fast]);
    const join = await ctx.spawnChild(
      child,
      { name: `${slowOut.name}+${fastOut.name}`, ms: 6000 },
      { key: 'join' },
    );
    return { slow: slowOut.name, fast: fastOut.name, join: join.name };
  },
});

const worker = await hatchet.worker('wira-replay-spike', {
  workflows: [parent, child],
  slots: 10,
  durableSlots: 10,
});

describe('durable replay', () => {
  afterAll(async () => {
    await worker.stop();
  });

  it('resumes after eviction without re-running children', async () => {
    void worker.start();
    await worker.waitUntilReady();

    const result = await parent.run({});

    expect(result).toEqual({ slow: 'slow', fast: 'fast', join: 'slow+fast' });
    expect(runs.get('slow')).toBe(1);
    expect(runs.get('fast')).toBe(1);
    expect(runs.get('slow+fast')).toBe(1);
    expect(parentEntries).toBeGreaterThanOrEqual(2);
  }, 60_000);
});
