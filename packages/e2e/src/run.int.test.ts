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

interface StepView {
  nodeId: string;
  status: string;
  output: Record<string, unknown> | null;
}

interface RunView {
  id: string;
  status: string;
  steps: StepView[];
}

interface RunEventView {
  seq: number;
  type: string;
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
  graph: typeof fanOutJoin | typeof failingBranch,
): Promise<string> {
  const created = await post('/workflows', { name: `${name}-${Date.now()}`, graph });
  expect(created.status, await created.clone().text()).toBe(201);
  const workflow = (await created.json()) as { id: string };

  const published = await post(`/workflows/${workflow.id}/versions`);
  expect(published.status, await published.clone().text()).toBe(201);
  const version = (await published.json()) as { id: string };

  const started = await post(`/workflow-versions/${version.id}/runs`, {
    triggerPayload: fanOutJoinPayload,
  });
  expect(started.status, await started.clone().text()).toBe(202);
  const run = (await started.json()) as { id: string };
  return run.id;
}

async function waitForRun(id: string): Promise<RunView> {
  const deadline = Date.now() + 55_000;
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

beforeAll(async () => {
  start('apps/api/src/main.ts');
  start('apps/worker/src/main.ts');
  await waitFor(`${base}/health`);
});

afterAll(() => {
  for (const child of children) child.kill('SIGTERM');
});

describe('end-to-end runs', () => {
  it('runs a published fan-out join to success', async () => {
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
  }, 60_000);

  it('fails the broken branch and skips the join', async () => {
    const runId = await publishAndStart('failing-branch', failingBranch);
    const run = await waitForRun(runId);

    expect(run.status).toBe('failed');
    expect(run.steps.find((step) => step.nodeId === 'contact')?.status).toBe('failed');
    expect(run.steps.find((step) => step.nodeId === 'name')?.status).toBe('succeeded');
    expect(run.steps.find((step) => step.nodeId === 'join')).toBeUndefined();
  }, 60_000);
});
