# M1 Track A: Engine slice — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hand-written workflow is saved, published as an immutable version, run by a Hatchet interpreter, and read back through the API.

**Architecture:** `packages/contracts` holds the Zod schemas, `packages/core` holds graph validation and the deterministic scheduler, `packages/db` holds the tables and queries, `apps/api` publishes and launches runs, and `apps/worker` runs four Hatchet tasks. The interpreter is a durable task that does no I/O; every database write happens in a regular child task. An `e2e` package drives the API and worker as processes, because apps cannot import each other.

**Tech Stack:** TypeScript, Zod 4, Drizzle ORM 0.45, postgres.js, Fastify 5, Hatchet TypeScript SDK 1.36.0 against Hatchet Lite v0.110.7, Vitest 5.

**Spec:** `docs/specs/2026-10-08-m1-track-a-engine-slice-design.md`. Read it before starting. It was amended after the first review; this plan matches the amended spec. The amendments are: a failed node skips only its descendants, child tasks are spawned with `ctx.spawnChild(task, input, { key })`, trigger payloads and node data are `JsonObject`, and the end-to-end test lives in its own package.

## Global Constraints

- Hatchet SDK is pinned exactly at `1.36.0`. Hatchet Lite stays at `v0.110.7` (compose).
- New table ids are UUIDv7 from `newId()` in `packages/db`. `workspaces` keeps `defaultRandom()`. Migrations must not contain `uuidv7()` or `gen_random_uuid()` for the new tables.
- No query uses id order for correctness. Lists order by `created_at` then `id`. Events order by `seq`.
- `packages/core` imports `@wira/contracts` only. No `node:*`, no `uuid`, no I/O, no clock, no randomness.
- `packages/db` does not import `@wira/core`. Queries return `undefined` when a row is missing; services throw `NotFoundError`.
- `packages/contracts` depends only on Zod.
- Apps never import each other. The end-to-end test spawns both as processes.
- Every query takes `workspaceId`. Routes read it from `request.principal`, never from the body.
- Request and response schemas come from `@wira/contracts`. No inline Zod in a route.
- Only `apps/worker/src/hatchet/` imports `@hatchet-dev/typescript-sdk`. Node implementations do not.
- The interpreter and `executeGraph` are deterministic: no `Date.now()`, no `Math.random()`, no I/O, no iteration whose order can change between calls.
- Trigger payload cap is the raw request body, 256 KB (`256 * 1024` bytes).
- `HATCHET_CLIENT_TLS_STRATEGY=none` for Hatchet Lite. Pass the token and the TLS strategy to `HatchetClient.init`; do not rely on the SDK reading the environment itself.
- Track A maps every node error to Hatchet's `NonRetryableError`. Retries, timeouts-as-a-feature, claim-check and server-sent events are out of scope.
- Do not edit `apps/web`.

## File structure

Created:

- `packages/contracts/src/json.ts` — `JsonObject`
- `packages/contracts/src/workflow/graph.ts` — graph, node, edge, `GraphIssue`
- `packages/contracts/src/nodes/definition.ts` — `NodeDefinition`
- `packages/contracts/src/nodes/manual-trigger.ts`, `nodes/transform.ts`, `nodes/registry.ts`
- `packages/contracts/src/runs/status.ts`, `runs/events.ts`, `runs/tasks.ts`
- `packages/contracts/src/api/workflows.ts`, `api/runs.ts`
- `packages/core/src/engine/pointer.ts`, `engine/validate.ts`, `engine/execute.ts`, `engine/fixtures.ts`
- `packages/db/src/schema/id.ts` and one schema file per new table
- `packages/db/src/queries/workflows.ts`, `queries/runs.ts`
- `apps/api/src/hatchet/client.ts`, `hatchet/launcher.ts`
- `apps/api/src/modules/workflows/*`, `modules/runs/*`
- `apps/worker/src/hatchet/client.ts`, `tasks.ts`, `replay.int.test.ts`
- `apps/worker/src/nodes/*`, `apps/worker/src/steps/*`
- `packages/e2e/src/run.int.test.ts`
- tests beside each of the above

Modified:

- `packages/contracts/src/index.ts`, `packages/core/src/index.ts`, `packages/core/src/errors.ts`
- `packages/db/src/schema/index.ts`, `packages/db/src/index.ts`, `packages/db/package.json`
- `apps/api/src/app.ts`, `main.ts`, `config.ts`, `errors.ts` and their tests
- `apps/worker/src/config.ts`, `main.ts`, `package.json` and the config test
- `apps/api/package.json`, `packages/e2e/package.json`, `packages/e2e/tsconfig.json`
- `eslint.boundaries.mjs`, `.env.example`, `.cursor/rules/db-migrations.mdc`
- `apps/api/AGENTS.md`, `apps/worker/AGENTS.md`, `packages/db/AGENTS.md`

---

### Task 1: Replay spike

**Files:**

- Modify: `apps/worker/package.json`
- Create: `apps/worker/src/hatchet/replay.int.test.ts`
- Modify (only if the spike fails): `docs/specs/2026-10-08-m1-track-a-engine-slice-design.md`, plus a new ADR

**Interfaces:**

- Consumes: Hatchet Lite on `127.0.0.1:7077` (`docker compose up -d`) and `HATCHET_CLIENT_TOKEN` from `.env.local`.
- Produces: a passing integration test. Later tasks use `@hatchet-dev/typescript-sdk` at exactly `1.36.0` and spawn children with `ctx.spawnChild(task, input, { key })`.

This task is a gate. If it fails, stop. Do not start Task 2. Write the failure into the spec's section 6 and add an ADR for the fallback (per-node scheduling with spawns serialized in a fixed node-id order).

- [ ] **Step 1: Add the SDK, pinned**

Run: `pnpm --filter @wira/worker add @hatchet-dev/typescript-sdk@1.36.0`

Then open `apps/worker/package.json` and make the version exact:

```json
"@hatchet-dev/typescript-sdk": "1.36.0"
```

Run `pnpm install` so the lockfile matches.

- [ ] **Step 2: Write the spike**

`apps/worker/src/hatchet/replay.int.test.ts`:

```typescript
import { HatchetClient, type JsonObject } from '@hatchet-dev/typescript-sdk/v1';
import { afterAll, describe, expect, it } from 'vitest';

const token = process.env.HATCHET_CLIENT_TOKEN;
if (!token) {
  throw new Error('HATCHET_CLIENT_TOKEN is required; create one in the Hatchet dashboard at http://127.0.0.1:8888');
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
```

`parentEntries >= 2` is the proof that Hatchet evicted the parent and replayed it. A parent that simply waits would enter once, and the test would pass without ever replaying. `JsonObject` is imported from the SDK here only; the project's own `JsonObject` arrives in Task 2. If the SDK does not export that name, use `Record<string, never>` for the empty parent input instead.

- [ ] **Step 3: Run it**

Run: `pnpm exec vitest run --project integration apps/worker/src/hatchet/replay.int.test.ts`

Expected: PASS within 60 seconds. `fast` finishes before `slow`, then the parent is evicted while it waits for `join`.

If the client cannot connect, the token is missing the gRPC address. Add `host_port: 'localhost:7077'` to the `HatchetClient.init` config and run again. Record whichever form works; Task 10 and Task 12 use it.

- [ ] **Step 4: Commit**

```bash
git add apps/worker/package.json apps/worker/src/hatchet/replay.int.test.ts pnpm-lock.yaml
git commit -m "test: prove Hatchet replays a durable task without re-running children"
```

---

### Task 2: Workflow and node contracts

**Files:**

- Create: `packages/contracts/src/json.ts`
- Create: `packages/contracts/src/workflow/graph.ts`
- Create: `packages/contracts/src/workflow/graph.test.ts`
- Create: `packages/contracts/src/nodes/definition.ts`
- Create: `packages/contracts/src/nodes/manual-trigger.ts`
- Create: `packages/contracts/src/nodes/transform.ts`
- Create: `packages/contracts/src/nodes/registry.ts`
- Modify: `packages/contracts/src/index.ts`

**Interfaces:**

- Consumes: nothing
- Produces: `JsonObject`, `WorkflowGraph`, `WorkflowNode`, `GraphIssue`, `NodeDefinition`, `manualTriggerDefinition`, `transformDefinition`, `nodeDefinitions`

- [ ] **Step 1: Write the failing test**

`packages/contracts/src/workflow/graph.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { toJSONSchema } from 'zod';
import { manualTriggerDefinition } from '../nodes/manual-trigger';
import { transformDefinition } from '../nodes/transform';
import { WorkflowGraph } from './graph';

const graph = {
  formatVersion: 1,
  nodes: [
    { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
    {
      id: 'name',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/trigger/firstName' } },
    },
  ],
  edges: [{ id: 'e1', source: 'trigger', target: 'name' }],
};

describe('WorkflowGraph', () => {
  it('parses a graph and derives JSON Schema from the same object', () => {
    expect(WorkflowGraph.parse(graph)).toEqual(graph);
    expect(toJSONSchema(WorkflowGraph)).toMatchObject({ type: 'object' });
  });

  it('rejects a graph without formatVersion 1', () => {
    expect(WorkflowGraph.safeParse({ ...graph, formatVersion: 2 }).success).toBe(false);
  });

  it('rejects a transform with an empty pointer', () => {
    const fields = { first: '' };
    const parameters = transformDefinition.parameters.safeParse({ fields });
    expect(parameters.success).toBe(false);
  });

  it('rejects manual-trigger parameters', () => {
    expect(manualTriggerDefinition.parameters.safeParse({ extra: true }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit packages/contracts/src/workflow/graph.test.ts`

Expected: FAIL, cannot resolve `./graph`.

- [ ] **Step 3: Implement**

`packages/contracts/src/json.ts`:

```typescript
import { z } from 'zod';

export const JsonObject = z.record(z.string(), z.json());
export type JsonObject = z.infer<typeof JsonObject>;
```

`packages/contracts/src/workflow/graph.ts`:

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';

export const WorkflowNode = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  typeVersion: z.number().int().positive(),
  name: z.string().min(1).optional(),
  parameters: JsonObject,
});
export type WorkflowNode = z.infer<typeof WorkflowNode>;

export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdge>;

export const WorkflowGraph = z.object({
  formatVersion: z.literal(1),
  nodes: z.array(WorkflowNode),
  edges: z.array(WorkflowEdge),
});
export type WorkflowGraph = z.infer<typeof WorkflowGraph>;

export const GraphIssue = z.object({
  code: z.string(),
  message: z.string(),
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
});
export type GraphIssue = z.infer<typeof GraphIssue>;

export const emptyGraph: WorkflowGraph = { formatVersion: 1, nodes: [], edges: [] };
```

`packages/contracts/src/nodes/definition.ts`:

```typescript
import type { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}
```

`packages/contracts/src/nodes/manual-trigger.ts`:

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const ManualTriggerParameters = z.object({}).strict();

export const manualTriggerDefinition: NodeDefinition = {
  type: 'manual-trigger',
  version: 1,
  kind: 'trigger',
  displayName: 'Manual trigger',
  parameters: ManualTriggerParameters,
  output: JsonObject,
};
```

`packages/contracts/src/nodes/transform.ts`:

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const TransformParameters = z
  .object({
    fields: z.record(z.string().min(1), z.string().min(1)),
  })
  .strict();

export const transformDefinition: NodeDefinition = {
  type: 'transform',
  version: 1,
  kind: 'action',
  displayName: 'Transform',
  parameters: TransformParameters,
  output: JsonObject,
};
```

`packages/contracts/src/nodes/registry.ts`:

```typescript
import { manualTriggerDefinition } from './manual-trigger';
import { transformDefinition } from './transform';
import type { NodeDefinition } from './definition';

export const nodeDefinitions: readonly NodeDefinition[] = [
  manualTriggerDefinition,
  transformDefinition,
];
```

Add the exports to `packages/contracts/src/index.ts`:

```typescript
export * from './json';
export * from './workflow/graph';
export * from './nodes/definition';
export * from './nodes/manual-trigger';
export * from './nodes/transform';
export * from './nodes/registry';
```

- [ ] **Step 4: Run the test**

Run: `pnpm exec vitest run --project unit packages/contracts/src/workflow/graph.test.ts`

Expected: PASS. If `toJSONSchema` is not exported from `zod` at this version, import it from `zod/json-schema` or use `z.toJSONSchema`. Check with Context7 (`/colinhacks/zod`) before guessing, and use the same call wherever JSON Schema is derived later.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts
git commit -m "feat: add workflow graph and node definition contracts"
```

---

### Task 3: Run, event and API contracts

**Files:**

- Create: `packages/contracts/src/runs/status.ts`
- Create: `packages/contracts/src/runs/events.ts`
- Create: `packages/contracts/src/runs/tasks.ts`
- Create: `packages/contracts/src/runs/tasks.test.ts`
- Create: `packages/contracts/src/api/workflows.ts`
- Create: `packages/contracts/src/api/runs.ts`
- Modify: `packages/contracts/src/index.ts`

**Interfaces:**

- Consumes: `JsonObject`, `WorkflowGraph`, `WorkflowNode`, `GraphIssue`
- Produces: `RunStatus`, `StepStatus`, `RunEvent`, `INTERPRETER_TASK`, `START_RUN_TASK`, `RUN_NODE_TASK`, `FINISH_RUN_TASK`, `InterpreterInput`, `RunNodeInput`, `StartRunTaskInput`, `FinishRunTaskInput`, `CreateWorkflowInput`, `WorkflowDetail`, `WorkflowList`, `WorkflowVersionDetail`, `WorkflowVersionList`, `StartRunRequest`, `RunView`, `RunEventView`, `RunEventList`, `InvalidGraphResponse`, `MAX_TRIGGER_PAYLOAD_BYTES`

- [ ] **Step 1: Write the failing test**

`packages/contracts/src/runs/tasks.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { emptyGraph } from '../workflow/graph';
import { FinishRunTaskInput, InterpreterInput, RunNodeInput, START_RUN_TASK } from './tasks';

const ids = {
  workspaceId: '00000000-0000-4000-8000-000000000002',
  runId: '00000000-0000-4000-8000-000000000010',
};

describe('task contracts', () => {
  it('parses an interpreter input', () => {
    const input = { ...ids, graph: emptyGraph, triggerPayload: { email: 'ada@example.com' } };
    expect(InterpreterInput.parse(input)).toEqual(input);
  });

  it('rejects a run-node input whose payload is not an object', () => {
    const input = {
      ...ids,
      node: { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
      inputs: {},
      triggerPayload: 'ada',
    };
    expect(RunNodeInput.safeParse(input).success).toBe(false);
  });

  it('parses a failed finish with the failed node ids', () => {
    const input = {
      ...ids,
      outcome: 'failed',
      error: { message: 'nodes failed: contact', failedNodes: ['contact'] },
    };
    expect(FinishRunTaskInput.parse(input)).toEqual(input);
  });

  it('names the start-run task', () => {
    expect(START_RUN_TASK).toBe('wira-start-run');
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit packages/contracts/src/runs/tasks.test.ts`

Expected: FAIL, cannot resolve `./tasks`.

- [ ] **Step 3: Implement the run contracts**

`packages/contracts/src/runs/status.ts`:

```typescript
import { z } from 'zod';

export const RunStatus = z.enum(['queued', 'running', 'succeeded', 'failed']);
export type RunStatus = z.infer<typeof RunStatus>;

export const StepStatus = RunStatus;
export type StepStatus = RunStatus;
```

`packages/contracts/src/runs/events.ts`:

```typescript
import { z } from 'zod';

const base = { runId: z.uuid(), seq: z.number().int().positive(), occurredAt: z.iso.datetime() };
const step = { stepId: z.uuid(), nodeId: z.string().min(1) };

export const RunEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('run.started'), ...base }),
  z.object({ type: z.literal('run.succeeded'), ...base }),
  z.object({ type: z.literal('run.failed'), ...base, message: z.string() }),
  z.object({ type: z.literal('step.started'), ...base, ...step }),
  z.object({ type: z.literal('step.succeeded'), ...base, ...step }),
  z.object({ type: z.literal('step.failed'), ...base, ...step, message: z.string() }),
]);
export type RunEvent = z.infer<typeof RunEvent>;
```

`packages/contracts/src/runs/tasks.ts`:

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';
import { WorkflowGraph, WorkflowNode } from '../workflow/graph';

export const INTERPRETER_TASK = 'wira-interpreter';
export const START_RUN_TASK = 'wira-start-run';
export const RUN_NODE_TASK = 'wira-run-node';
export const FINISH_RUN_TASK = 'wira-finish-run';

const scope = { workspaceId: z.uuid(), runId: z.uuid() };

export const InterpreterInput = z.object({
  ...scope,
  graph: WorkflowGraph,
  triggerPayload: JsonObject,
});
export type InterpreterInput = z.infer<typeof InterpreterInput>;

export const StartRunTaskInput = z.object(scope);
export type StartRunTaskInput = z.infer<typeof StartRunTaskInput>;

export const RunNodeInput = z.object({
  ...scope,
  node: WorkflowNode,
  inputs: JsonObject,
  triggerPayload: JsonObject,
});
export type RunNodeInput = z.infer<typeof RunNodeInput>;

export const RunError = z.object({
  message: z.string(),
  failedNodes: z.array(z.string()),
});
export type RunError = z.infer<typeof RunError>;

export const FinishRunTaskInput = z.object({
  ...scope,
  outcome: z.enum(['succeeded', 'failed']),
  error: RunError.nullable(),
});
export type FinishRunTaskInput = z.infer<typeof FinishRunTaskInput>;
```

- [ ] **Step 4: Implement the API contracts**

`packages/contracts/src/api/workflows.ts`:

```typescript
import { z } from 'zod';
import { ErrorResponse } from './error';
import { GraphIssue, WorkflowGraph } from '../workflow/graph';

const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const CreateWorkflowInput = z.object({
  name: z.string().min(1),
  graph: WorkflowGraph.optional(),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInput>;

export const WorkflowSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  latestVersion: z.number().int().nonnegative(),
  ...timestamps,
});
export type WorkflowSummary = z.infer<typeof WorkflowSummary>;

export const WorkflowDetail = WorkflowSummary.extend({ draftGraph: WorkflowGraph });
export type WorkflowDetail = z.infer<typeof WorkflowDetail>;

export const SaveDraftInput = z.object({ graph: WorkflowGraph });
export type SaveDraftInput = z.infer<typeof SaveDraftInput>;

export const WorkflowVersionSummary = z.object({
  id: z.uuid(),
  workflowId: z.uuid(),
  version: z.number().int().positive(),
  publishedAt: z.iso.datetime(),
});
export type WorkflowVersionSummary = z.infer<typeof WorkflowVersionSummary>;

export const WorkflowVersionDetail = WorkflowVersionSummary.extend({ graph: WorkflowGraph });
export type WorkflowVersionDetail = z.infer<typeof WorkflowVersionDetail>;

export const InvalidGraphResponse = ErrorResponse.extend({ issues: z.array(GraphIssue) });
export type InvalidGraphResponse = z.infer<typeof InvalidGraphResponse>;

export const WorkflowList = z.array(WorkflowSummary);
export const WorkflowVersionList = z.array(WorkflowVersionSummary);
```

`packages/contracts/src/api/runs.ts`:

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';
import { RunStatus, StepStatus } from '../runs/status';

export const MAX_TRIGGER_PAYLOAD_BYTES = 256 * 1024;

export const StartRunRequest = z.object({ triggerPayload: JsonObject });
export type StartRunRequest = z.infer<typeof StartRunRequest>;

export const StepView = z.object({
  id: z.uuid(),
  nodeId: z.string(),
  nodeType: z.string(),
  nodeTypeVersion: z.number().int().positive(),
  status: StepStatus,
  attempt: z.number().int().positive(),
  input: JsonObject.nullable(),
  output: JsonObject.nullable(),
  error: z.object({ message: z.string() }).nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type StepView = z.infer<typeof StepView>;

export const RunView = z.object({
  id: z.uuid(),
  workflowVersionId: z.uuid(),
  status: RunStatus,
  triggerPayload: JsonObject,
  error: z.object({ message: z.string() }).nullable(),
  hatchetRunId: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  steps: z.array(StepView),
});
export type RunView = z.infer<typeof RunView>;

export const RunEventsQuery = z.object({
  after: z.coerce.number().int().nonnegative().optional(),
});
export type RunEventsQuery = z.infer<typeof RunEventsQuery>;

export const RunEventView = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  stepId: z.uuid().nullable(),
  seq: z.number().int().positive(),
  type: z.string(),
  payload: JsonObject,
  createdAt: z.iso.datetime(),
});
export type RunEventView = z.infer<typeof RunEventView>;

export const RunEventList = z.array(RunEventView);

export const IdParams = z.object({ id: z.uuid() });
```

Export the new modules from `packages/contracts/src/index.ts`:

```typescript
export * from './runs/status';
export * from './runs/events';
export * from './runs/tasks';
export * from './api/workflows';
export * from './api/runs';
```

- [ ] **Step 5: Run the tests**

Run: `pnpm exec vitest run --project unit packages/contracts && pnpm --filter @wira/contracts typecheck`

Expected: PASS and a clean typecheck.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts
git commit -m "feat: add run, event and API contracts"
```

---

### Task 4: Engine errors and JSON Pointer

**Files:**

- Modify: `packages/core/src/errors.ts`
- Modify: `packages/core/src/errors.test.ts`
- Create: `packages/core/src/engine/pointer.ts`
- Create: `packages/core/src/engine/pointer.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**

- Consumes: `GraphIssue` from `@wira/contracts`
- Produces: `InvalidGraphError`, `PermanentNodeError`, `RetryableNodeError`, `LaunchError`, `readJsonPointer(document, pointer) => unknown`

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/src/errors.test.ts`:

```typescript
import { InvalidGraphError, LaunchError, PermanentNodeError, RetryableNodeError } from './errors';

describe('engine errors', () => {
  it('carries graph issues', () => {
    const issues = [{ code: 'cycle', message: 'cycle' }];
    const error = new InvalidGraphError(issues);
    expect(error.code).toBe('invalid_graph');
    expect(error.issues).toEqual(issues);
  });

  it('distinguishes permanent and retryable node failures', () => {
    expect(new PermanentNodeError('bad pointer').code).toBe('permanent_node_error');
    expect(new RetryableNodeError('rate limit').code).toBe('retryable_node_error');
    expect(new LaunchError().code).toBe('launch_failed');
  });
});
```

`packages/core/src/engine/pointer.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { readJsonPointer } from './pointer';

const document = { trigger: { firstName: 'Ada', tags: ['a', 'b'] }, 'a/b': { '~': 1 } };

describe('readJsonPointer', () => {
  it('reads a nested value', () => {
    expect(readJsonPointer(document, '/trigger/firstName')).toBe('Ada');
  });

  it('reads an array index', () => {
    expect(readJsonPointer(document, '/trigger/tags/1')).toBe('b');
  });

  it('unescapes ~0 and ~1', () => {
    expect(readJsonPointer({ 'a/b': { '~': 1 } }, '/a~1b/~0')).toBe(1);
  });

  it('returns undefined when a token is missing', () => {
    expect(readJsonPointer(document, '/trigger/phone')).toBeUndefined();
  });

  it('returns undefined for a pointer that does not start with /', () => {
    expect(readJsonPointer(document, 'trigger')).toBeUndefined();
  });

  it('returns the whole document for an empty pointer', () => {
    expect(readJsonPointer(document, '')).toBe(document);
  });
});
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `pnpm exec vitest run --project unit packages/core/src/errors.test.ts packages/core/src/engine/pointer.test.ts`

Expected: FAIL to compile.

- [ ] **Step 3: Implement**

Add to `packages/core/src/errors.ts`:

```typescript
import type { GraphIssue } from '@wira/contracts';

export class InvalidGraphError extends DomainError {
  override readonly code = 'invalid_graph';

  constructor(readonly issues: GraphIssue[]) {
    super('Workflow graph is invalid');
    this.name = 'InvalidGraphError';
  }
}

export class PermanentNodeError extends DomainError {
  override readonly code = 'permanent_node_error';

  constructor(message: string) {
    super(message);
    this.name = 'PermanentNodeError';
  }
}

export class RetryableNodeError extends DomainError {
  override readonly code = 'retryable_node_error';

  constructor(message: string) {
    super(message);
    this.name = 'RetryableNodeError';
  }
}

export class LaunchError extends DomainError {
  override readonly code = 'launch_failed';

  constructor() {
    super('Failed to launch the run');
    this.name = 'LaunchError';
  }
}
```

`packages/core/src/engine/pointer.ts`:

```typescript
export function readJsonPointer(document: unknown, pointer: string): unknown {
  if (pointer === '') return document;
  if (!pointer.startsWith('/')) return undefined;

  const tokens = pointer
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));

  let current: unknown = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const index = Number(token);
      if (!Number.isInteger(index) || token !== String(index)) return undefined;
      current = current[index];
    } else if (current !== null && typeof current === 'object') {
      current = (current as Record<string, unknown>)[token];
    } else {
      return undefined;
    }
    if (current === undefined) return undefined;
  }
  return current;
}
```

The `~1` replacement must run before `~0`, which is what RFC 6901 specifies. The array check rejects `01` and `-1` because the token must equal its canonical index.

Export the new names from `packages/core/src/index.ts`:

```typescript
export * from './engine/pointer';
```

The error classes are already exported by `export * from './errors'`.

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --project unit packages/core`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat: add engine errors and JSON Pointer reading"
```

---

### Task 5: Graph validation

**Files:**

- Create: `packages/core/src/engine/validate.ts`
- Create: `packages/core/src/engine/validate.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**

- Consumes: `WorkflowGraph`, `NodeDefinition`, `nodeDefinitions`, `GraphIssue`
- Produces: `validateGraph(graph: WorkflowGraph, definitions: readonly NodeDefinition[]): GraphIssue[]`

- [ ] **Step 1: Write the failing test**

`packages/core/src/engine/validate.test.ts`:

```typescript
import { nodeDefinitions, type WorkflowGraph } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { validateGraph } from './validate';

const trigger = { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} };
const name = {
  id: 'name',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/trigger/firstName' } },
};

function graph(over: Partial<WorkflowGraph> = {}): WorkflowGraph {
  return {
    formatVersion: 1,
    nodes: [trigger, name],
    edges: [{ id: 'e1', source: 'trigger', target: 'name' }],
    ...over,
  };
}

function codes(over: Partial<WorkflowGraph>): string[] {
  return validateGraph(graph(over), nodeDefinitions).map((issue) => issue.code);
}

describe('validateGraph', () => {
  it('accepts a trigger connected to a transform', () => {
    expect(validateGraph(graph(), nodeDefinitions)).toEqual([]);
  });

  it('rejects an empty graph', () => {
    expect(codes({ nodes: [], edges: [] })).toContain('trigger_count');
  });

  it('rejects two triggers', () => {
    expect(codes({ nodes: [trigger, { ...trigger, id: 'other' }] })).toContain('trigger_count');
  });

  it('rejects a cycle', () => {
    const loop = { id: 'loop', type: 'transform', typeVersion: 1, parameters: { fields: {} } };
    expect(
      codes({
        nodes: [trigger, loop],
        edges: [
          { id: 'e1', source: 'trigger', target: 'loop' },
          { id: 'e2', source: 'loop', target: 'loop' },
        ],
      }),
    ).toContain('cycle');
  });

  it('rejects a dangling edge', () => {
    expect(codes({ edges: [{ id: 'e1', source: 'trigger', target: 'missing' }] })).toContain(
      'dangling_edge',
    );
  });

  it('rejects an unknown node type', () => {
    expect(codes({ nodes: [{ ...trigger, type: 'nope' }] })).toContain('unknown_node');
  });

  it('rejects parameters that miss the schema', () => {
    expect(
      codes({
        nodes: [trigger, { ...name, parameters: { fields: { first: '' } } }],
      }),
    ).toContain('invalid_parameters');
  });

  it('rejects a node the trigger cannot reach', () => {
    const orphan = { ...name, id: 'orphan' };
    expect(codes({ nodes: [trigger, name, orphan] })).toContain('unreachable');
  });

  it('rejects a duplicate node id', () => {
    expect(codes({ nodes: [trigger, trigger] })).toContain('duplicate_id');
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit packages/core/src/engine/validate.test.ts`

Expected: FAIL, `validateGraph` is not defined.

- [ ] **Step 3: Implement**

`packages/core/src/engine/validate.ts`:

```typescript
import type { GraphIssue, NodeDefinition, WorkflowGraph } from '@wira/contracts';

export function validateGraph(
  graph: WorkflowGraph,
  definitions: readonly NodeDefinition[],
): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const nodes = new Map<string, WorkflowGraph['nodes'][number]>();

  for (const node of graph.nodes) {
    if (nodes.has(node.id)) {
      issues.push({ code: 'duplicate_id', message: `duplicate node id ${node.id}`, nodeId: node.id });
    }
    nodes.set(node.id, node);
  }

  const edgeKey = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.source === edge.target) {
      issues.push({ code: 'cycle', message: `self-loop ${edge.id}`, edgeId: edge.id });
    }
    const key = `${edge.source}->${edge.target}`;
    if (edgeKey.has(key)) {
      issues.push({ code: 'duplicate_edge', message: `duplicate edge ${key}`, edgeId: edge.id });
    }
    edgeKey.add(key);
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) {
      issues.push({
        code: 'dangling_edge',
        message: `edge ${edge.id} references a missing node`,
        edgeId: edge.id,
      });
    }
  }

  const triggers = graph.nodes.filter((node) => {
    const definition = definitions.find(
      (item) => item.type === node.type && item.version === node.typeVersion,
    );
    return definition?.kind === 'trigger';
  });
  if (triggers.length !== 1) {
    issues.push({
      code: 'trigger_count',
      message: `expected exactly one trigger, found ${triggers.length}`,
    });
  }

  for (const node of graph.nodes) {
    const definition = definitions.find(
      (item) => item.type === node.type && item.version === node.typeVersion,
    );
    if (!definition) {
      issues.push({
        code: 'unknown_node',
        message: `unknown node ${node.type}@${node.typeVersion}`,
        nodeId: node.id,
      });
      continue;
    }
    if (!definition.parameters.safeParse(node.parameters).success) {
      issues.push({
        code: 'invalid_parameters',
        message: `invalid parameters for ${node.id}`,
        nodeId: node.id,
      });
    }
  }

  const incoming = new Map<string, string[]>();
  for (const node of graph.nodes) incoming.set(node.id, []);
  for (const edge of graph.edges) incoming.get(edge.target)?.push(edge.source);

  const trigger = triggers[0];
  if (trigger && incoming.get(trigger.id)?.length) {
    issues.push({
      code: 'trigger_incoming',
      message: 'the trigger has an incoming edge',
      nodeId: trigger.id,
    });
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const reachable = new Set<string>();

  function walk(id: string): void {
    if (visiting.has(id)) {
      issues.push({ code: 'cycle', message: `cycle at ${id}`, nodeId: id });
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const edge of graph.edges) {
      if (edge.source === id) walk(edge.target);
    }
    visiting.delete(id);
    visited.add(id);
    reachable.add(id);
  }

  if (trigger) walk(trigger.id);
  for (const node of graph.nodes) {
    if (trigger && !reachable.has(node.id)) {
      issues.push({ code: 'unreachable', message: `${node.id} is not reachable`, nodeId: node.id });
    }
  }

  return issues;
}
```

Export it from `packages/core/src/index.ts`:

```typescript
export * from './engine/validate';
```

- [ ] **Step 4: Run the test**

Run: `pnpm exec vitest run --project unit packages/core/src/engine/validate.test.ts`

Expected: PASS. The self-loop case reports `cycle` from both the edge check and the walk; `toContain` allows that.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat: validate workflow graphs"
```

---

### Task 6: Scheduler and fixtures

**Files:**

- Create: `packages/core/src/engine/execute.ts`
- Create: `packages/core/src/engine/execute.test.ts`
- Create: `packages/core/src/engine/fixtures.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**

- Consumes: `WorkflowGraph`, `WorkflowNode`, `JsonObject`
- Produces:

```typescript
export interface NodeSpawn {
  (node: WorkflowNode, inputs: JsonObject): Promise<JsonObject>;
}
export interface GraphRunSuccess {
  status: 'succeeded';
  outputs: Record<string, JsonObject>;
}
export interface GraphRunFailure {
  status: 'failed';
  outputs: Record<string, JsonObject>;
  failedNodes: string[];
}
export function executeGraph(
  graph: WorkflowGraph,
  spawn: NodeSpawn,
): Promise<GraphRunSuccess | GraphRunFailure>;
export const fanOutJoin: WorkflowGraph;
export const failingBranch: WorkflowGraph;
export const fanOutJoinPayload: JsonObject;
```

`outputs` key order follows completion order, so it must never be serialized into a Hatchet child input. `failedNodes` is sorted.

- [ ] **Step 1: Write the failing test**

`packages/core/src/engine/execute.test.ts`:

```typescript
import type { JsonObject, WorkflowNode } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { executeGraph } from './execute';
import { failingBranch, fanOutJoin, fanOutJoinPayload } from './fixtures';

function hold() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

describe('executeGraph', () => {
  it('starts both branches before either finishes and joins their outputs', async () => {
    const name = hold();
    const contact = hold();
    const seen: Record<string, JsonObject> = {};
    const started: string[] = [];

    const spawn = (node: WorkflowNode, inputs: JsonObject) => {
      started.push(node.id);
      seen[node.id] = inputs;
      const gate = node.id === 'name' ? name.gate : node.id === 'contact' ? contact.gate : undefined;
      return Promise.resolve(gate).then(() => ({ from: node.id }));
    };

    const pending = executeGraph(fanOutJoin, spawn);
    await vi.waitFor(() => {
      expect(started).toContain('name');
      expect(started).toContain('contact');
    });
    expect(started).not.toContain('join');

    name.release();
    contact.release();
    const result = await pending;

    expect(result.status).toBe('succeeded');
    expect(seen.trigger).toEqual({});
    expect(seen.name).toEqual({ trigger: { from: 'trigger' } });
    expect(seen.join).toEqual({ name: { from: 'name' }, contact: { from: 'contact' } });
  });

  it('skips the descendants of a failed node and still runs the other branch', async () => {
    const started: string[] = [];
    const result = await executeGraph(failingBranch, async (node) => {
      started.push(node.id);
      if (node.id === 'contact') throw new Error('missing pointer');
      return { from: node.id };
    });

    expect(result.status).toBe('failed');
    if (result.status === 'failed') expect(result.failedNodes).toEqual(['contact']);
    expect(started).toContain('name');
    expect(started).not.toContain('join');
  });

  it('builds the fan-out fixture around the sample payload', () => {
    expect(fanOutJoinPayload).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
    });
    expect(fanOutJoin.nodes.map((node) => node.id)).toEqual(['trigger', 'name', 'contact', 'join']);
    expect(failingBranch.nodes.find((node) => node.id === 'contact')?.parameters).toEqual({
      fields: { email: '/trigger/phone' },
    });
  });
});
```

Add `import { vi } from 'vitest';`.

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit packages/core/src/engine/execute.test.ts`

Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the fixtures**

`packages/core/src/engine/fixtures.ts`:

```typescript
import type { JsonObject, WorkflowGraph, WorkflowNode } from '@wira/contracts';

const trigger: WorkflowNode = {
  id: 'trigger',
  type: 'manual-trigger',
  typeVersion: 1,
  parameters: {},
};

const name: WorkflowNode = {
  id: 'name',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/trigger/firstName', last: '/trigger/lastName' } },
};

const contact: WorkflowNode = {
  id: 'contact',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { email: '/trigger/email' } },
};

const join: WorkflowNode = {
  id: 'join',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/name/first', email: '/contact/email' } },
};

const edges = [
  { id: 'e1', source: 'trigger', target: 'name' },
  { id: 'e2', source: 'trigger', target: 'contact' },
  { id: 'e3', source: 'name', target: 'join' },
  { id: 'e4', source: 'contact', target: 'join' },
];

export const fanOutJoin: WorkflowGraph = {
  formatVersion: 1,
  nodes: [trigger, name, contact, join],
  edges,
};

export const failingBranch: WorkflowGraph = {
  formatVersion: 1,
  nodes: [trigger, name, { ...contact, parameters: { fields: { email: '/trigger/phone' } } }, join],
  edges,
};

export const fanOutJoinPayload: JsonObject = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
};
```

- [ ] **Step 4: Implement the scheduler**

`packages/core/src/engine/execute.ts`:

```typescript
import type { JsonObject, WorkflowGraph, WorkflowNode } from '@wira/contracts';

export interface NodeSpawn {
  (node: WorkflowNode, inputs: JsonObject): Promise<JsonObject>;
}

export interface GraphRunSuccess {
  status: 'succeeded';
  outputs: Record<string, JsonObject>;
}

export interface GraphRunFailure {
  status: 'failed';
  outputs: Record<string, JsonObject>;
  failedNodes: string[];
}

export async function executeGraph(
  graph: WorkflowGraph,
  spawn: NodeSpawn,
): Promise<GraphRunSuccess | GraphRunFailure> {
  const upstream = new Map<string, string[]>();
  for (const node of graph.nodes) upstream.set(node.id, []);
  for (const edge of graph.edges) upstream.get(edge.target)?.push(edge.source);

  const outputs = new Map<string, JsonObject>();
  const failed = new Set<string>();
  const pending = new Map<string, Promise<void>>();

  function run(nodeId: string): Promise<void> {
    const existing = pending.get(nodeId);
    if (existing) return existing;

    const promise = (async () => {
      const parents = upstream.get(nodeId) ?? [];
      await Promise.all(parents.map(run));
      if (parents.some((id) => failed.has(id) || !outputs.has(id))) return;

      const node = graph.nodes.find((item) => item.id === nodeId);
      if (!node) return;
      const inputs: JsonObject = {};
      for (const id of parents) {
        const output = outputs.get(id);
        if (output) inputs[id] = output;
      }
      try {
        outputs.set(nodeId, await spawn(node, inputs));
      } catch {
        failed.add(nodeId);
      }
    })();

    pending.set(nodeId, promise);
    return promise;
  }

  await Promise.all(graph.nodes.map((node) => run(node.id)));

  const collected: Record<string, JsonObject> = {};
  for (const node of graph.nodes) {
    const output = outputs.get(node.id);
    if (output) collected[node.id] = output;
  }

  if (failed.size > 0) {
    return { status: 'failed', outputs: collected, failedNodes: [...failed].sort() };
  }
  return { status: 'succeeded', outputs: collected };
}
```

Iterating `graph.nodes` rather than the map keeps the result's key order stable. A node runs only when every parent has an output, so a skipped or failed parent skips its descendants and nothing else.

Export both modules from `packages/core/src/index.ts`.

- [ ] **Step 5: Run the test**

Run: `pnpm exec vitest run --project unit packages/core/src/engine/execute.test.ts`

Expected: PASS. `name` and `contact` are both in `started` while both gates are still closed.

- [ ] **Step 6: Commit**

```bash
git add packages/core
git commit -m "feat: schedule a workflow graph by node"
```

---

### Task 7: Tables and the UUIDv7 helper

**Files:**

- Create: `packages/db/src/schema/id.ts`
- Create: `packages/db/src/schema/workflows.ts`
- Create: `packages/db/src/schema/workflow-versions.ts`
- Create: `packages/db/src/schema/runs.ts`
- Create: `packages/db/src/schema/steps.ts`
- Create: `packages/db/src/schema/run-events.ts`
- Modify: `packages/db/src/schema/index.ts`
- Modify: `packages/db/package.json`
- Create: the generated migration under `packages/db/drizzle/`

**Interfaces:**

- Consumes: `WorkflowGraph`, `JsonObject`, `RunEvent`, `RunError` from `@wira/contracts`
- Produces: `newId()`, `workflows`, `workflowVersions`, `runs`, `steps`, `runEvents` and their row types

- [ ] **Step 1: Add uuid**

Run: `pnpm --filter @wira/db add uuid@14`

`packages/db/src/schema/id.ts`:

```typescript
import { v7 as uuidv7 } from 'uuid';
import { uuid } from 'drizzle-orm/pg-core';

export function newId(): string {
  return uuidv7();
}

export function idColumn() {
  return uuid('id').primaryKey().$defaultFn(newId);
}
```

- [ ] **Step 2: Write the schema**

Follow `.cursor/rules/db-migrations.mdc`. Every table has `workspace_id` referencing `workspaces.id`, an index on it, `created_at` and `updated_at`. JSONB columns use `$type<>()`.

`packages/db/src/schema/workflows.ts`:

```typescript
import type { WorkflowGraph } from '@wira/contracts';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';

export const workflows = pgTable(
  'workflows',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    name: text('name').notNull(),
    draftGraph: jsonb('draft_graph').$type<WorkflowGraph>().notNull(),
    latestVersion: integer('latest_version').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('workflows_workspace_id_idx').on(table.workspaceId)],
);

export type WorkflowRow = typeof workflows.$inferSelect;
```

`workflow-versions.ts` adds `workflowId` referencing `workflows.id`, `version` integer not null, `graph` jsonb `$type<WorkflowGraph>()`, `publishedAt` timestamp not null, and `uniqueIndex('workflow_versions_workflow_id_version_idx').on(table.workflowId, table.version)`.

`runs.ts` adds `workflowVersionId` referencing `workflowVersions.id`, `status` text not null default `'queued'`, `triggerPayload` jsonb `$type<JsonObject>()`, `hatchetRunId` text, `error` jsonb `$type<RunError | null>()`, `lastEventSeq` integer not null default 0, `startedAt` and `finishedAt` nullable timestamps.

`steps.ts` adds `runId` referencing `runs.id`, `nodeId` text, `nodeType` text, `nodeTypeVersion` integer, `status` text, `attempt` integer, nullable jsonb `input`, `output` and `error` (`{ message: string }`), nullable `startedAt` and `finishedAt`, and `uniqueIndex('steps_run_id_node_id_idx').on(table.runId, table.nodeId)`.

`run-events.ts` adds `runId` referencing `runs.id`, nullable `stepId` referencing `steps.id`, `seq` integer, `type` text, `payload` jsonb `$type<RunEvent>()`, and `uniqueIndex('run_events_run_id_seq_idx').on(table.runId, table.seq)`.

Re-export all five from `packages/db/src/schema/index.ts` and from `packages/db/src/index.ts`.

- [ ] **Step 3: Generate and read the migration**

Run: `pnpm db:generate`

Read the new SQL file. Confirm it creates the five tables, the three unique indexes and the `workspace_id` indexes, and that none of the new `id` columns has a database default (`$defaultFn` must not appear in SQL). `workspaces` is untouched. The migration adds columns and indexes only; it locks nothing that already holds data and it cannot lose data.

- [ ] **Step 4: Apply it**

Run: `pnpm db:migrate`

Expected: the migration applies to the local database.

- [ ] **Step 5: Commit**

```bash
git add packages/db pnpm-lock.yaml
git commit -m "feat: add workflow, run, step and event tables"
```

---

### Task 8: Queries

**Files:**

- Create: `packages/db/src/queries/workflows.ts`
- Create: `packages/db/src/queries/runs.ts`
- Create: `packages/db/src/queries/engine.int.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**

- Consumes: the tables from Task 7, `Database`
- Produces these functions, each taking `db` then `workspaceId`:

```typescript
insertWorkflow(db, workspaceId, input: { name: string; draftGraph: WorkflowGraph }): Promise<WorkflowRow>
listWorkflows(db, workspaceId): Promise<WorkflowRow[]>
findWorkflow(db, workspaceId, workflowId): Promise<WorkflowRow | undefined>
saveDraft(db, workspaceId, workflowId, graph: WorkflowGraph): Promise<WorkflowRow | undefined>
publishDraft(db, workspaceId, workflowId): Promise<WorkflowVersionRow | undefined>
listVersions(db, workspaceId, workflowId): Promise<WorkflowVersionRow[]>
findVersion(db, workspaceId, versionId): Promise<WorkflowVersionRow | undefined>

insertRun(db, workspaceId, input: { workflowVersionId: string; triggerPayload: JsonObject }): Promise<RunRow>
setRunHatchetId(db, workspaceId, runId, hatchetRunId): Promise<RunRow | undefined>
markRunRunning(db, workspaceId, runId): Promise<void>
markRunFinished(db, workspaceId, runId, outcome: 'succeeded' | 'failed', error: RunError | null): Promise<void>
findRun(db, workspaceId, runId): Promise<RunRow | undefined>
listSteps(db, workspaceId, runId): Promise<StepRow[]>
upsertRunningStep(db, workspaceId, input: { runId: string; nodeId: string; nodeType: string; nodeTypeVersion: number; input: JsonObject }): Promise<StepRow>
finishStep(db, workspaceId, stepId, result: { status: 'succeeded'; output: JsonObject } | { status: 'failed'; error: { message: string } }): Promise<void>
appendRunEvent(db, workspaceId, input: { runId: string; stepId: string | null; payload: Omit<RunEvent, 'seq'> }): Promise<RunEventRow | undefined>
listRunEvents(db, workspaceId, runId, afterSeq: number): Promise<RunEventRow[]>
```

`publishDraft` and `appendRunEvent` run in a transaction. Lists use `orderBy(createdAt, id)` except events, which use `orderBy(seq)`.

- [ ] **Step 1: Write the failing integration test**

`packages/db/src/queries/engine.int.test.ts`. Follow `workspaces.int.test.ts`: read `DATABASE_URL`, `createDb`, `runMigrations` in `beforeAll`, track created workspace ids, delete them in `afterAll`. Deleting a workspace will fail while child rows exist, so delete `runEvents`, `steps`, `runs`, `workflowVersions`, `workflows`, then `workspaces`, in that order.

```typescript
it('gives concurrent publishes two version numbers', async () => {
  const workspaceId = await workspace();
  const workflow = await insertWorkflow(db, workspaceId, {
    name: 'Concurrent',
    draftGraph: fanOutJoin,
  });

  const published = await Promise.all([
    publishDraft(db, workspaceId, workflow.id),
    publishDraft(db, workspaceId, workflow.id),
  ]);

  expect(published.map((row) => row?.version).sort()).toEqual([1, 2]);
});

it('numbers concurrent events without gaps', async () => {
  const workspaceId = await workspace();
  const workflow = await insertWorkflow(db, workspaceId, { name: 'Events', draftGraph: fanOutJoin });
  const version = await publishDraft(db, workspaceId, workflow.id);
  const run = await insertRun(db, workspaceId, {
    workflowVersionId: version!.id,
    triggerPayload: fanOutJoinPayload,
  });

  await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      appendRunEvent(db, workspaceId, {
        runId: run.id,
        stepId: null,
        payload: {
          type: 'run.started',
          runId: run.id,
          occurredAt: '2026-10-08T00:00:00.000Z',
        },
      }),
    ),
  );

  const events = await listRunEvents(db, workspaceId, run.id, 0);
  expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
```

`appendRunEvent` assigns `seq` itself; the `seq` inside the payload is not the source of the column. The test payload uses a placeholder `seq` only to satisfy `RunEvent`. Add a third test: `findWorkflow` for another workspace's id returns `undefined`, and `saveDraft` replaces the draft.

Import `fanOutJoin` and `fanOutJoinPayload` from `@wira/core`. `packages/db` may not import `@wira/core` (boundary rule). Define the fixture inline in the test file instead, copied as a constant. Tests are allowed to import `@wira/core` only if the boundary config allows test files to. It does not add that allowance. Keep the fixture local to the test.

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project integration packages/db/src/queries/engine.int.test.ts`

Expected: FAIL, functions not found.

- [ ] **Step 3: Implement the queries**

`publishDraft`:

```typescript
import { and, asc, eq, gt, sql } from 'drizzle-orm';

export async function publishDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowVersionRow | undefined> {
  return db.transaction(async (tx) => {
    const [workflow] = await tx
      .update(workflows)
      .set({
        latestVersion: sql`${workflows.latestVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
      .returning();
    if (!workflow) return undefined;

    const [version] = await tx
      .insert(workflowVersions)
      .values({
        workspaceId,
        workflowId,
        version: workflow.latestVersion,
        graph: workflow.draftGraph,
        publishedAt: new Date(),
      })
      .returning();
    return version;
  });
}
```

The `UPDATE ... RETURNING` locks the workflow row, so two concurrent publishes of the same workflow serialize. The unique `(workflow_id, version)` index is the backstop.

`appendRunEvent` does the same with `lastEventSeq`:

```typescript
const [run] = await tx
  .update(runs)
  .set({ lastEventSeq: sql`${runs.lastEventSeq} + 1`, updatedAt: new Date() })
  .where(and(eq(runs.id, input.runId), eq(runs.workspaceId, workspaceId)))
  .returning({ seq: runs.lastEventSeq });
if (!run) return undefined;
```

Then insert the event with `seq: run.seq` and `payload: RunEvent.parse({ ...input.payload, seq: run.seq })`. The caller passes the event without a `seq`, because only the query knows which number it was given. `type` is `payload.type`.

`upsertRunningStep` inserts the step with `status: 'running'`, `attempt: 1`, `startedAt: new Date()`. On conflict on `(runId, nodeId)`, increment `attempt` and reset `status`, `startedAt`, `error` and `output`. That conflict path is what a later retry uses; Track A hits it only if a task is redelivered.

`listRunEvents` filters `gt(runEvents.seq, afterSeq)` and `eq(runEvents.workspaceId, workspaceId)`.

`markRunRunning` sets `status: 'running'` and `startedAt`. `markRunFinished` sets the outcome, `finishedAt` and `error`.

Export every function from `packages/db/src/index.ts`.

- [ ] **Step 4: Run the integration test**

Run: `pnpm exec vitest run --project integration packages/db/src/queries/engine.int.test.ts`

Expected: PASS. Needs `docker compose up -d`.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat: add workflow and run queries"
```

---

### Task 9: Workflow API

**Files:**

- Create: `apps/api/src/modules/workflows/repo.ts`
- Create: `apps/api/src/modules/workflows/service.ts`
- Create: `apps/api/src/modules/workflows/routes.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/errors.ts`
- Modify: `apps/api/src/app.test.ts`

**Interfaces:**

- Consumes: `validateGraph`, `nodeDefinitions`, `InvalidGraphError`, `NotFoundError`, `emptyGraph`, the workflow queries
- Produces: `WorkflowRepo`, `WorkflowService`, `workflowRoutes`, and `buildApp` gains `workflowRepo`

- [ ] **Step 1: Write the failing route tests**

Add to `apps/api/src/app.test.ts` a `fakeWorkflowRepo` holding an array of workflows and versions. `buildApp` must accept `workflowRepo`. Cover:

- `POST /workflows` with `{ name: 'Leads' }` returns 201 and a draft with `nodes: []`.
- `PUT /workflows/:id/draft` then `GET /workflows/:id` returns the saved graph.
- `POST /workflows/:id/versions` on `fanOutJoin` returns 201 with `version: 1`.
- The same call on an empty draft returns 422 with `issues` containing `trigger_count`.
- `GET /workflows/:id` for an id the repo does not have returns 404.
- A second `POST /workflows/:id/versions` returns `version: 2`.

Build the graph fixture inline. The test file may import `@wira/core` and `@wira/contracts`; `apps/api` is allowed both.

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit apps/api/src/app.test.ts`

Expected: FAIL, `buildApp` does not accept `workflowRepo`.

- [ ] **Step 3: Implement the module**

`repo.ts` delegates to the Task 8 queries and takes a `Database` in `createWorkflowRepo(db)`.

`service.ts`:

```typescript
async function publish(principal: Principal, workflowId: string): Promise<WorkflowVersionDetail> {
  const workflow = await repo.find(principal.workspaceId, workflowId);
  if (!workflow) throw new NotFoundError('Workflow', workflowId);
  const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
  if (issues.length > 0) throw new InvalidGraphError(issues);
  const version = await repo.publish(principal.workspaceId, workflowId);
  if (!version) throw new NotFoundError('Workflow', workflowId);
  return toVersionDetail(version);
}
```

`create` uses `input.graph ?? emptyGraph`. `saveDraft` throws `NotFoundError` when the repo returns `undefined`. Map dates with `.toISOString()`.

`routes.ts` registers, with schemas from contracts:

| Route | Success | Errors |
| --- | --- | --- |
| `POST /workflows` | 201 `WorkflowDetail` | 400 `ErrorResponse` |
| `GET /workflows` | 200 `WorkflowList` | |
| `GET /workflows/:id` | 200 `WorkflowDetail` | 404 |
| `PUT /workflows/:id/draft` | 200 `WorkflowDetail` | 400, 404 |
| `POST /workflows/:id/versions` | 201 `WorkflowVersionDetail` | 404, 422 `InvalidGraphResponse` |
| `GET /workflows/:id/versions` | 200 `WorkflowVersionList` | |
| `GET /workflow-versions/:id` | 200 `WorkflowVersionDetail` | 404 |

Params schema is `IdParams`.

In `errors.ts`, before the 500 fallback:

```typescript
if (error instanceof InvalidGraphError) {
  const body: InvalidGraphResponse = {
    statusCode: 422,
    error: 'Unprocessable Entity',
    message: error.message,
    issues: error.issues,
  };
  return reply.code(422).send(body);
}
```

Register the module in `buildApp`. Existing tests construct `buildApp` with a workspace repo only, so give `workflowRepo` a default empty fake inside `buildApp` when it is omitted, or update the existing helper. Updating the helper is the smaller change: add `workflowRepo: emptyWorkflowRepo()` to `appWith`.

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --project unit apps/api && pnpm --filter @wira/api typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api packages/contracts
git commit -m "feat: publish workflow drafts through the API"
```

---

### Task 10: Run API and Hatchet launcher

**Files:**

- Modify: `apps/api/package.json`
- Create: `apps/api/src/hatchet/client.ts`
- Create: `apps/api/src/hatchet/launcher.ts`
- Create: `apps/api/src/modules/runs/repo.ts`
- Create: `apps/api/src/modules/runs/service.ts`
- Create: `apps/api/src/modules/runs/routes.ts`
- Modify: `apps/api/src/config.ts`, `config.test.ts`, `app.ts`, `main.ts`, `errors.ts`, `app.test.ts`
- Modify: `.env.example`

**Interfaces:**

- Consumes: `InterpreterInput`, `INTERPRETER_TASK`, `LaunchError`, `findVersion`, `insertRun`, `setRunHatchetId`, `findRun`, `listSteps`, `listRunEvents`
- Produces:

```typescript
export interface RunLauncher {
  launch(input: InterpreterInput): Promise<{ hatchetRunId: string }>;
}
export function createHatchetClient(config: { token: string; tlsStrategy: 'tls' | 'mtls' | 'none' }): HatchetClient
export function createHatchetRunLauncher(hatchet: HatchetClient): RunLauncher
```

`buildApp` gains `runRepo` and `runLauncher`.

- [ ] **Step 1: Add the SDK and the config**

Run: `pnpm --filter @wira/api add @hatchet-dev/typescript-sdk@1.36.0` and pin it to exactly `1.36.0`.

Add to the API config schema:

```typescript
HATCHET_CLIENT_TOKEN: z.string().min(1),
HATCHET_CLIENT_TLS_STRATEGY: z.enum(['tls', 'mtls', 'none']).default('tls'),
```

Extend `config.test.ts`: a missing token fails naming `HATCHET_CLIENT_TOKEN`, and the strategy defaults to `tls`. Add the token to the `env` fixture.

`.env.example`: replace the Hatchet comment and empty value with a required token, and add `HATCHET_CLIENT_TLS_STRATEGY=none`.

- [ ] **Step 2: Write the failing route tests**

In `app.test.ts`, with a fake version repo and a fake launcher:

- `POST /workflow-versions/:id/runs` with `{ triggerPayload: { email: 'ada@example.com' } }` returns 202 and a `queued` run, and the launcher received the version's graph.
- An unknown version id returns 404.
- A launcher that throws returns 503 `{ error: 'Service Unavailable' }`, and a following `GET /runs/:id` shows `failed`.
- A body of `{ triggerPayload: { blob: 'x'.repeat(300_000) } }` returns 413.
- `GET /runs/:id/events?after=1` returns only events whose `seq` is greater than 1, in order.

- [ ] **Step 3: Run them and confirm they fail**

Run: `pnpm exec vitest run --project unit apps/api/src/app.test.ts`

Expected: FAIL, routes not registered.

- [ ] **Step 4: Implement**

`apps/api/src/hatchet/client.ts`:

```typescript
import { HatchetClient } from '@hatchet-dev/typescript-sdk/v1';

export function createHatchetClient(config: {
  token: string;
  tlsStrategy: 'tls' | 'mtls' | 'none';
}): HatchetClient {
  return HatchetClient.init({
    token: config.token,
    tls_config: { tls_strategy: config.tlsStrategy },
  });
}
```

Use the `host_port` form here only if Task 1 needed it.

`launcher.ts`:

```typescript
import { INTERPRETER_TASK, type InterpreterInput } from '@wira/contracts';
import type { HatchetClient } from '@hatchet-dev/typescript-sdk/v1';

export interface RunLauncher {
  launch(input: InterpreterInput): Promise<{ hatchetRunId: string }>;
}

export function createHatchetRunLauncher(hatchet: HatchetClient): RunLauncher {
  return {
    async launch(input) {
      const ref = await hatchet.runNoWait(INTERPRETER_TASK, input);
      return { hatchetRunId: await ref.runId };
    },
  };
}
```

`service.ts` `start`:

```typescript
const version = await repo.findVersion(principal.workspaceId, versionId);
if (!version) throw new NotFoundError('WorkflowVersion', versionId);
const run = await repo.insertQueued(principal.workspaceId, {
  workflowVersionId: version.id,
  triggerPayload: input.triggerPayload,
});
try {
  const launched = await launcher.launch({
    workspaceId: principal.workspaceId,
    runId: run.id,
    graph: version.graph,
    triggerPayload: input.triggerPayload,
  });
  return toRunView(await repo.setHatchetRunId(principal.workspaceId, run.id, launched.hatchetRunId), []);
} catch {
  await repo.markLaunchFailed(principal.workspaceId, run.id);
  throw new LaunchError();
}
```

`routes.ts`: `POST /workflow-versions/:id/runs` with `bodyLimit: MAX_TRIGGER_PAYLOAD_BYTES`, body `StartRunRequest`, response `{ 202: RunView, 404: ErrorResponse, 413: ErrorResponse, 503: ErrorResponse }`. `GET /runs/:id` returns `RunView`. `GET /runs/:id/events` takes `RunEventsQuery` and returns `RunEventList`, treating a missing `after` as 0.

In `errors.ts`:

```typescript
if (error.statusCode === 413) {
  return reply.code(413).send({
    statusCode: 413,
    error: 'Payload Too Large',
    message: 'Trigger payload exceeds 256 KB',
  });
}

if (error instanceof LaunchError) {
  return reply.code(503).send({
    statusCode: 503,
    error: 'Service Unavailable',
    message: error.message,
  });
}
```

`error` is `unknown` in the handler signature Fastify gives you; narrow with `'statusCode' in error` before reading it.

`main.ts` builds the client from config, the launcher from the client, and the repo from `db`, and passes them to `buildApp`.

- [ ] **Step 5: Run the tests**

Run: `pnpm exec vitest run --project unit apps/api && pnpm --filter @wira/api typecheck && pnpm exec eslint apps/api`

Expected: PASS. The boundary rule allows `apps/api` to import `@hatchet-dev/typescript-sdk` and forbids it everywhere else except the worker.

- [ ] **Step 6: Commit**

```bash
git add apps/api .env.example pnpm-lock.yaml
git commit -m "feat: start a run and read it back"
```

---

### Task 11: Worker nodes

**Files:**

- Modify: `apps/worker/package.json`, `src/config.ts`, `src/config.test.ts`
- Create: `apps/worker/src/nodes/registry.ts`
- Create: `apps/worker/src/nodes/manual-trigger.ts`
- Create: `apps/worker/src/nodes/manual-trigger.test.ts`
- Create: `apps/worker/src/nodes/transform.ts`
- Create: `apps/worker/src/nodes/transform.test.ts`

**Interfaces:**

- Consumes: `NodeDefinition`, `JsonObject`, `readJsonPointer`, `PermanentNodeError`, `manualTriggerDefinition`, `transformDefinition`
- Produces:

```typescript
export interface NodeContext {
  workspaceId: string;
  runId: string;
  stepId: string;
  triggerPayload: JsonObject;
}
export type NodeImplementation = (
  parameters: JsonObject,
  inputs: JsonObject,
  ctx: NodeContext,
) => Promise<JsonObject>;
export interface NodeRegistry {
  get(type: string, version: number): { definition: NodeDefinition; implementation: NodeImplementation } | undefined;
}
export const workerNodeRegistry: NodeRegistry;
```

- [ ] **Step 1: Make the Hatchet token required**

Worker config gains `DATABASE_URL: z.url()`, `HATCHET_CLIENT_TOKEN: z.string().min(1)` (remove the empty-as-undefined preprocess) and `HATCHET_CLIENT_TLS_STRATEGY` with the same enum and default as the API. Update `config.test.ts`: the token is required, an empty token fails, the strategy defaults to `tls`. Add `DATABASE_URL` and `HATCHET_CLIENT_TOKEN` to the fixture.

Run: `pnpm --filter @wira/worker add @wira/contracts@workspace:* @wira/core@workspace:* @wira/db@workspace:*`

- [ ] **Step 2: Write the failing node tests**

`manual-trigger.test.ts`:

```typescript
it('returns the trigger payload', async () => {
  const output = await manualTrigger({}, {}, context({ email: 'ada@example.com' }));
  expect(output).toEqual({ email: 'ada@example.com' });
});
```

`transform.test.ts`:

```typescript
it('maps pointers into the inputs', async () => {
  const output = await transform(
    { fields: { email: '/trigger/email', first: '/name/first' } },
    { trigger: { email: 'ada@example.com' }, name: { first: 'Ada' } },
    context({}),
  );
  expect(output).toEqual({ email: 'ada@example.com', first: 'Ada' });
});

it('fails permanently when a pointer resolves to nothing', async () => {
  await expect(transform({ fields: { email: '/trigger/phone' } }, { trigger: {} }, context({}))).rejects.toBeInstanceOf(
    PermanentNodeError,
  );
});

it('rejects parameters without fields', () => {
  expect(transformDefinition.parameters.safeParse({}).success).toBe(false);
});
```

- [ ] **Step 3: Run them and confirm they fail**

Run: `pnpm exec vitest run --project unit apps/worker/src/nodes`

Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

`registry.ts` holds an array and looks up `type` plus `version`. `workerNodeRegistry` registers both nodes.

`manual-trigger.ts`:

```typescript
export const manualTrigger: NodeImplementation = async (_parameters, _inputs, ctx) => ctx.triggerPayload;
```

`transform.ts` parses `TransformParameters`, reads each pointer with `readJsonPointer`, and throws `new PermanentNodeError(`pointer ${pointer} resolved to nothing`)` when the result is `undefined`. A value that is not valid JSON (for example `undefined` inside an object) cannot occur because `readJsonPointer` only returns values already in the document. Assign the result into the output object.

Neither file imports Hatchet.

- [ ] **Step 5: Run the tests**

Run: `pnpm exec vitest run --project unit apps/worker && pnpm --filter @wira/worker typecheck`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/worker pnpm-lock.yaml
git commit -m "feat: add the manual trigger and transform nodes"
```

---

### Task 12: Step execution and Hatchet tasks

**Files:**

- Create: `apps/worker/src/steps/execute-step.ts`
- Create: `apps/worker/src/steps/execute-step.test.ts`
- Create: `apps/worker/src/steps/db-step-store.ts`
- Create: `apps/worker/src/hatchet/tasks.ts`
- Create: `apps/worker/src/hatchet/client.ts`

**Interfaces:**

- Consumes: `workerNodeRegistry`, the run queries, `executeGraph`, the task contracts
- Produces:

```typescript
export interface StepStore {
  startRun(input: StartRunTaskInput): Promise<void>;
  startStep(input: RunNodeInput): Promise<{ stepId: string }>;
  succeedStep(workspaceId: string, stepId: string, output: JsonObject): Promise<void>;
  failStep(workspaceId: string, stepId: string, message: string): Promise<void>;
  finishRun(input: FinishRunTaskInput): Promise<void>;
}
export function executeStep(store: StepStore, registry: NodeRegistry, input: RunNodeInput): Promise<JsonObject>
export function createWorkerTasks(hatchet: HatchetClient, deps: { store: StepStore; registry: NodeRegistry }): WorkerTasks
```

`WorkerTasks` is `{ interpreter, startRun, runNode, finishRun }`, each a Hatchet task declaration.

- [ ] **Step 1: Write the failing step test**

`execute-step.test.ts` uses a fake `StepStore` that records calls and a registry containing the real transform. Assert:

- success writes `startStep`, then `succeedStep` with `{ email: 'ada@example.com' }`, and returns that output
- a missing pointer writes `failStep` with a message mentioning `/trigger/phone` and rejects with `PermanentNodeError`
- an unknown `type` writes `failStep` and rejects
- the `stepId` passed to the implementation is the one `startStep` returned

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm exec vitest run --project unit apps/worker/src/steps/execute-step.test.ts`

Expected: FAIL, module not found.

- [ ] **Step 3: Implement step execution**

`execute-step.ts`:

```typescript
export async function executeStep(
  store: StepStore,
  registry: NodeRegistry,
  input: RunNodeInput,
): Promise<JsonObject> {
  const { stepId } = await store.startStep(input);
  try {
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (!registered) {
      throw new PermanentNodeError(`unknown node ${input.node.type}@${input.node.typeVersion}`);
    }
    const parameters = registered.definition.parameters.parse(input.node.parameters);
    const output = await registered.implementation(parameters, input.inputs, {
      workspaceId: input.workspaceId,
      runId: input.runId,
      stepId,
      triggerPayload: input.triggerPayload,
    });
    const parsed = registered.definition.output.parse(output);
    await store.succeedStep(input.workspaceId, stepId, parsed);
    return parsed;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'node failed';
    await store.failStep(input.workspaceId, stepId, message);
    if (error instanceof PermanentNodeError || error instanceof RetryableNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}
```

`db-step-store.ts` calls the Task 8 queries. `startRun` calls `markRunRunning` and `appendRunEvent` with a `run.started` payload. `startStep` calls `upsertRunningStep` and appends `step.started`. `succeedStep` and `failStep` call `finishStep` and append the matching event. `finishRun` calls `markRunFinished` and appends `run.succeeded` or `run.failed`.

Each event payload must satisfy `RunEvent`. Build it with the `seq` returned by `appendRunEvent` is impossible if the payload is an argument. So `appendRunEvent` (Task 8) overwrites `payload.seq` with the assigned seq. Pass `seq: 0` in the object you hand it; the query replaces it. Parse the stored payload with `RunEvent.parse` inside the query before inserting, after the overwrite, so a bad payload fails in the worker rather than reaching the API.

`occurredAt` is `new Date().toISOString()`, and it is written inside the child task, which is allowed to read the clock. The interpreter never does. Pass the event payload to `appendRunEvent` without a `seq`; the query adds the one it assigned.

- [ ] **Step 4: Implement the tasks**

`hatchet/client.ts` exports `createHatchetClient` with the same body as the API one. Duplicating the ten-line function keeps the two apps from sharing an import.

`hatchet/tasks.ts`:

```typescript
import { NonRetryableError } from '@hatchet-dev/typescript-sdk/v1';

export function createWorkerTasks(hatchet: HatchetClient, deps: { store: StepStore; registry: NodeRegistry }) {
  const startRun = hatchet.task({
    name: START_RUN_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await deps.store.startRun(StartRunTaskInput.parse(raw));
      return { ok: true };
    },
  });

  const runNode = hatchet.task({
    name: RUN_NODE_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      try {
        return await executeStep(deps.store, deps.registry, RunNodeInput.parse(raw));
      } catch (error) {
        throw new NonRetryableError(error instanceof Error ? error.message : 'node failed');
      }
    },
  });

  const finishRun = hatchet.task({
    name: FINISH_RUN_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await deps.store.finishRun(FinishRunTaskInput.parse(raw));
      return { ok: true };
    },
  });

  const interpreter = hatchet.durableTask({
    name: INTERPRETER_TASK,
    executionTimeout: '1h',
    fn: async (raw, ctx) => {
      const input = InterpreterInput.parse(raw);
      await ctx.spawnChild(
        startRun,
        { workspaceId: input.workspaceId, runId: input.runId },
        { key: 'start-run' },
      );
      const result = await executeGraph(input.graph, (node, inputs) =>
        ctx.spawnChild(
          runNode,
          {
            workspaceId: input.workspaceId,
            runId: input.runId,
            node,
            inputs,
            triggerPayload: input.triggerPayload,
          },
          { key: `node:${node.id}` },
        ),
      );
      await ctx.spawnChild(
        finishRun,
        {
          workspaceId: input.workspaceId,
          runId: input.runId,
          outcome: result.status,
          error:
            result.status === 'failed'
              ? { message: `nodes failed: ${result.failedNodes.join(', ')}`, failedNodes: result.failedNodes }
              : null,
        },
        { key: 'finish-run' },
      );
      return { status: result.status };
    },
  });

  return { interpreter, startRun, runNode, finishRun };
}
```

The `5m` ceilings are the engine's own safety limit, not the per-node timeout feature (that is Track B). `executeGraph`'s `outputs` are not passed to `finishRun`.

- [ ] **Step 5: Run the tests**

Run: `pnpm exec vitest run --project unit apps/worker && pnpm --filter @wira/worker typecheck && pnpm exec eslint apps/worker packages/core packages/db`

Expected: PASS. `executeGraph` is imported from `@wira/core`, not reimplemented.

- [ ] **Step 6: Commit**

```bash
git add apps/worker
git commit -m "feat: run a published graph with a durable interpreter"
```

---

### Task 13: Worker startup

**Files:**

- Modify: `apps/worker/src/main.ts`
- Modify: `apps/worker/AGENTS.md`

**Interfaces:**

- Consumes: `createWorkerTasks`, `createDbStepStore`, `workerNodeRegistry`, `createHatchetClient`, `loadWorkerConfig`, `createDb`
- Produces: a process that logs `[worker] ready` and stops the Hatchet worker on `SIGINT` and `SIGTERM`

- [ ] **Step 1: Replace `main.ts`**

```typescript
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
  workflows: [tasks.interpreter, tasks.startRun, tasks.runNode, tasks.finishRun],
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
```

`waitUntilReady` resolves once, so the process then stays alive because the worker holds its gRPC connection. There is no `setInterval` anymore.

- [ ] **Step 2: Check it by hand**

Run: `pnpm --filter @wira/worker dev`

Expected: `[worker] ready; bucket wira`. Ctrl-C prints the shutdown line and the process exits. A missing `HATCHET_CLIENT_TOKEN` fails at startup naming that variable.

- [ ] **Step 3: Update the worker AGENTS.md**

Replace the line that says `HATCHET_CLIENT_TOKEN` is optional until M1. State that the token and `DATABASE_URL` are required, that `src/hatchet/` is the only place that imports the Hatchet SDK, and that node implementations live in `src/nodes/` with the rules in `.cursor/rules/worker-nodes.mdc`.

- [ ] **Step 4: Commit**

```bash
git add apps/worker
git commit -m "feat: start the worker against Hatchet"
```

---

### Task 14: End-to-end run

**Files:**

- Create: `packages/e2e/package.json`
- Create: `packages/e2e/tsconfig.json`
- Create: `packages/e2e/src/run.int.test.ts`
- Modify: `eslint.boundaries.mjs`

**Interfaces:**

- Consumes: the running API and worker, spawned from this test. No imports from `@wira/*` or from either app.
- Produces: `pnpm test:integration` covers a real run of both fixtures.

- [ ] **Step 1: Allow the package through the boundary rules**

`packages/e2e` is a new element. In `eslint.boundaries.mjs`, add `'e2e'` to the `elements` array and `e2e: []` to `localDependencies`. Add its folder to the `boundaries/elements` patterns next to the other packages. It can import Node built-ins and nothing from `@wira/*`, which the existing policies already enforce once it is an element.

`packages/e2e/package.json`:

```json
{
  "name": "@wira/e2e",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": { "typecheck": "tsc -p tsconfig.json" }
}
```

`packages/e2e/tsconfig.json` extends `../../tsconfig.base.json`, includes `src`, and sets `"types": ["node"]`.

Run `pnpm install` so the workspace picks the package up.

- [ ] **Step 2: Write the test**

`packages/e2e/src/run.int.test.ts`:

```typescript
import { type ChildProcess, spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const base = 'http://127.0.0.1:3099';
const children: ChildProcess[] = [];

function start(script: string, extra: Record<string, string> = {}): ChildProcess {
  const child = spawn('pnpm', ['exec', 'tsx', script], {
    env: { ...process.env, API_PORT: '3099', ...extra },
    stdio: 'inherit',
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

beforeAll(async () => {
  start('apps/api/src/main.ts');
  start('apps/worker/src/main.ts');
  await waitFor(`${base}/health`);
});

afterAll(() => {
  for (const child of children) child.kill('SIGTERM');
});
```

Copy `fanOutJoin`, `failingBranch` and `fanOutJoinPayload` into the file as constants. The package must not import them from `@wira/core`.

The test:

1. `POST /workflows` with the fixture graph and a name including `Date.now()`.
2. `POST /workflows/:id/versions`.
3. `POST /workflow-versions/:id/runs` with `fanOutJoinPayload`. Expect 202.
4. Poll `GET /runs/:id` until `status` is `succeeded` or `failed`.
5. Expect `succeeded`, four steps all `succeeded`, and the `join` step's output `{ first: 'Ada', email: 'ada@example.com' }`.
6. `GET /runs/:id/events` returns `seq` 1..n with no gaps, starting with `run.started` and ending with `run.succeeded`.
7. Repeat with `failingBranch`: status `failed`, a `contact` step with status `failed`, a `name` step with status `succeeded`, and no `join` step.

Give each `it` a timeout of 60_000. The integration project sets 30_000, which is tight once two processes and Hatchet are involved.

- [ ] **Step 3: Run it**

The database must be migrated and seeded first: `pnpm db:migrate && pnpm db:seed`.

Run: `pnpm exec vitest run --project integration packages/e2e/src/run.int.test.ts`

Expected: both tests PASS. A run that stays `queued` means the worker did not register; its logs are on the test's stderr because `stdio` is `inherit`.

- [ ] **Step 4: Run the whole suite**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration`

Expected: all four pass.

- [ ] **Step 5: Commit**

```bash
git add packages/e2e eslint.boundaries.mjs pnpm-lock.yaml
git commit -m "test: run a published workflow end to end"
```

---

### Task 15: Docs and the id rule

**Files:**

- Modify: `.cursor/rules/db-migrations.mdc`
- Modify: `packages/db/AGENTS.md`
- Modify: `apps/api/AGENTS.md`
- Modify: `apps/worker/AGENTS.md` (if Task 13 left anything stale)
- Modify: `README.md` only where it still says the Hatchet token is optional

**Interfaces:**

- Consumes: the behaviour shipped above
- Produces: docs that match the code

- [ ] **Step 1: Update the migration rule**

In `.cursor/rules/db-migrations.mdc`, change the example table so its id is `idColumn()` from `./id`, and add one sentence: new tables take ids from `newId()` (UUIDv7, generated in Node); `workspaces` keeps its v4 default; queries order by `created_at` or `seq`, never by id alone.

- [ ] **Step 2: Update the AGENTS.md files**

`packages/db/AGENTS.md`: mention `newId()` and that `publishDraft` and `appendRunEvent` are the only queries that write those counters.

`apps/api/AGENTS.md`: name the `workflows` and `runs` modules, state that launching goes through `RunLauncher`, and that the API never reads run state from Hatchet.

`apps/worker/AGENTS.md`: confirm Task 13's edit is still accurate.

- [ ] **Step 3: Search for the stale sentence**

Run: `rg "optional until M1" -g '!docs/specs/**'`

Expected: no matches outside the historical specs. Update any that remain.

- [ ] **Step 4: Commit**

```bash
git add .cursor/rules/db-migrations.mdc packages/db/AGENTS.md apps/api/AGENTS.md apps/worker/AGENTS.md README.md
git commit -m "docs: describe the engine slice"
```

---

## Self-review notes

Spec coverage: contracts (Tasks 2-3), tables and UUIDv7 (Task 7), queries and the two concurrency guarantees (Task 8), workflow API and 422 (Task 9), run API, 413, 503 and the launcher (Task 10), validation (Task 5), scheduler and fixtures (Task 6), nodes (Task 11), interpreter and child tasks (Task 12), worker startup (Task 13), replay (Task 1), end to end (Task 14).

The replay spike is Task 1, before any of the engine is built on Hatchet. Task 12 reuses the spawn form the spike proved.

`appendRunEvent` takes an event without a `seq` and stores `{ ...payload, seq }` after the counter update. The spec requires the event to carry `seq`; this is how a concurrent insert learns the number it was given.
