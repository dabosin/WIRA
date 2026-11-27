import { type ChildProcess, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const base = 'http://127.0.0.1:3099';
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const children: ChildProcess[] = [];

const fanOutJoin = {
  formatVersion: 1,
  nodes: [
    {
      id: 'trigger',
      type: 'manual-trigger',
      typeVersion: 1,
      parameters: {},
    },
    {
      id: 'name',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/trigger/firstName', last: '/trigger/lastName' } },
    },
    {
      id: 'contact',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { email: '/trigger/email' } },
    },
    {
      id: 'merge',
      type: 'merge',
      typeVersion: 1,
      parameters: {},
    },
    {
      id: 'join',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/name/first', email: '/contact/email' } },
    },
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'name' },
    { id: 'e2', source: 'trigger', target: 'contact' },
    { id: 'e3', source: 'name', target: 'merge' },
    { id: 'e4', source: 'contact', target: 'merge' },
    { id: 'e5', source: 'merge', target: 'join' },
  ],
};

const failingBranch = {
  formatVersion: 1,
  nodes: [
    {
      id: 'trigger',
      type: 'manual-trigger',
      typeVersion: 1,
      parameters: {},
    },
    {
      id: 'name',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/trigger/firstName', last: '/trigger/lastName' } },
    },
    {
      id: 'contact',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { email: '/trigger/phone' } },
    },
    {
      id: 'merge',
      type: 'merge',
      typeVersion: 1,
      parameters: {},
    },
    {
      id: 'join',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/name/first', email: '/contact/email' } },
    },
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'name' },
    { id: 'e2', source: 'trigger', target: 'contact' },
    { id: 'e3', source: 'name', target: 'merge' },
    { id: 'e4', source: 'contact', target: 'merge' },
    { id: 'e5', source: 'merge', target: 'join' },
  ],
};

const fanOutJoinPayload = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
};

const branching = {
  formatVersion: 1,
  nodes: [
    { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
    {
      id: 'adult',
      type: 'condition',
      typeVersion: 1,
      parameters: {
        combinator: 'all',
        rules: [{ pointer: '/trigger/age', operator: 'greaterThan', value: 17 }],
      },
    },
    { id: 'wait', type: 'delay', typeVersion: 1, parameters: { amount: 2, unit: 'seconds' } },
    {
      id: 'contact',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { email: '/trigger/email' } },
    },
    { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} },
    {
      id: 'summary',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { email: '/trigger/email', adult: '/adult/result' } },
    },
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'adult' },
    { id: 'e2', source: 'adult', sourceHandle: 'true', target: 'wait' },
    { id: 'e3', source: 'adult', sourceHandle: 'false', target: 'contact' },
    { id: 'e4', source: 'wait', target: 'merge' },
    { id: 'e5', source: 'contact', target: 'merge' },
    { id: 'e6', source: 'merge', target: 'summary' },
  ],
};

interface StepView {
  nodeId: string;
  status: string;
  output: Record<string, unknown> | null;
  startedAt: string | null;
  finishedAt: string | null;
}

interface RunView {
  id: string;
  status: string;
  steps: StepView[];
}

interface RunEventView {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

function start(script: string, extra: Record<string, string> = {}): ChildProcess {
  const child = spawn('pnpm', ['exec', 'tsx', script], {
    cwd: repoRoot,
    env: { ...process.env, API_PORT: '3099', ...extra },
    stdio: 'inherit',
  });
  child.on('error', (error) => {
    console.error(error);
  });
  children.push(child);
  return child;
}

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${url} did not become ready`);
}

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function publishAndStart(
  name: string,
  graph: object,
  triggerPayload: Record<string, unknown> = fanOutJoinPayload,
): Promise<string> {
  const created = await post('/workflows', { name: `${name}-${Date.now()}`, graph });
  expect(created.status, await created.clone().text()).toBe(201);
  const workflow = (await created.json()) as { id: string };

  const published = await post(`/workflows/${workflow.id}/versions`);
  expect(published.status, await published.clone().text()).toBe(201);
  const version = (await published.json()) as { id: string };

  const started = await post(`/workflow-versions/${version.id}/runs`, {
    triggerPayload,
  });
  expect(started.status, await started.clone().text()).toBe(202);
  const run = (await started.json()) as { id: string };
  return run.id;
}

// Every node is a separate Hatchet task; a cold local Hatchet Lite can need 10-45s per hop.
const RUN_TIMEOUT_MS = 110_000;
const TEST_TIMEOUT_MS = 135_000;

async function waitForRun(id: string, timeoutMs = RUN_TIMEOUT_MS): Promise<RunView> {
  const deadline = Date.now() + timeoutMs;
  let last = 'missing';
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/runs/${id}`);
    if (response.ok) {
      const run = (await response.json()) as RunView;
      last = run.status;
      if (run.status === 'succeeded' || run.status === 'failed') return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`run ${id} stayed ${last}`);
}

function step(run: RunView, nodeId: string): StepView | undefined {
  return run.steps.find((item) => item.nodeId === nodeId);
}

beforeAll(async () => {
  start('apps/api/src/main.ts');
  start('apps/worker/src/main.ts');
  await waitFor(`${base}/health`);
});

afterAll(() => {
  for (const child of children) child.kill('SIGTERM');
});

describe('end-to-end runs', () => {
  it(
    'runs a published fan-out join to success',
    async () => {
      const runId = await publishAndStart('fan-out', fanOutJoin);
      const run = await waitForRun(runId);

      expect(run.status).toBe('succeeded');
      expect(run.steps).toHaveLength(5);
      expect(run.steps.every((step) => step.status === 'succeeded')).toBe(true);
      expect(run.steps.find((step) => step.nodeId === 'join')?.output).toEqual({
        first: 'Ada',
        email: 'ada@example.com',
      });

      const eventsResponse = await fetch(`${base}/runs/${runId}/events`);
      expect(eventsResponse.status).toBe(200);
      const events = (await eventsResponse.json()) as RunEventView[];
      expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
      expect(events[0]?.type).toBe('run.started');
      expect(events.at(-1)?.type).toBe('run.succeeded');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'fails the broken branch and blocks the join',
    async () => {
      const runId = await publishAndStart('failing-branch', failingBranch);
      const run = await waitForRun(runId);

      expect(run.status).toBe('failed');
      expect(run.steps.find((step) => step.nodeId === 'contact')?.status).toBe('failed');
      expect(run.steps.find((step) => step.nodeId === 'name')?.status).toBe('succeeded');
      expect(run.steps.find((step) => step.nodeId === 'join')).toBeUndefined();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'waits on the true branch and skips the false branch',
    async () => {
      const runId = await publishAndStart('branching-true', branching, {
        email: 'ada@example.com',
        age: 36,
      });
      const run = await waitForRun(runId);

      expect(run.status).toBe('succeeded');
      expect(step(run, 'adult')?.output).toEqual({ result: true });
      const wait = step(run, 'wait');
      expect(wait?.status).toBe('succeeded');
      expect(wait?.startedAt).not.toBeNull();
      expect(wait?.finishedAt).not.toBeNull();
      expect(Date.parse(wait!.finishedAt!) - Date.parse(wait!.startedAt!)).toBeGreaterThanOrEqual(
        2_000,
      );
      expect(step(run, 'contact')?.status).toBe('skipped');
      expect(step(run, 'merge')?.status).toBe('succeeded');
      expect(step(run, 'summary')?.output).toEqual({ email: 'ada@example.com', adult: true });

      const eventsResponse = await fetch(`${base}/runs/${runId}/events`);
      expect(eventsResponse.status).toBe(200);
      const events = (await eventsResponse.json()) as RunEventView[];
      const skipped = events.filter((event) => event.type === 'step.skipped');
      expect(skipped.map((event) => event.payload.nodeId)).toEqual(['contact']);
      expect(events.at(-1)?.type).toBe('run.succeeded');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'skips the delay on the false branch',
    async () => {
      const runId = await publishAndStart('branching-false', branching, {
        email: 'kid@example.com',
        age: 12,
      });
      const run = await waitForRun(runId);

      expect(run.status).toBe('succeeded');
      expect(step(run, 'wait')?.status).toBe('skipped');
      expect(step(run, 'contact')?.output).toEqual({ email: 'kid@example.com' });
      expect(step(run, 'summary')?.output).toEqual({ email: 'kid@example.com', adult: false });
    },
    TEST_TIMEOUT_MS,
  );
});
