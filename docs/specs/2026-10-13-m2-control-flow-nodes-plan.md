# M2: Control-flow nodes — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Condition, Merge and Delay run end to end: definitions declare their connections, the engine follows only the branch a Condition takes, skipped nodes are recorded, and Delay sleeps durably for up to 7 days.

**Architecture:** `packages/contracts` adds `incoming`/`outgoing` to node definitions, the three new definitions, a `NodeResult { output, handle }` and a `skipped` step status. `packages/core`'s `executeGraph` routes by the handle each node returns and reports skipped nodes through a `skip` callback; `validateGraph` checks handles and input counts. The worker's interpreter spawns a keyed child per node, a keyed `wira-skip-node` child per skipped node, and for a Delay spawns `wira-start-delay`, calls `ctx.sleepFor`, then spawns `wira-finish-delay`.

**Tech Stack:** Zod 4, Hatchet TypeScript SDK 1.36.0 (durable tasks), Drizzle ORM 0.45 on Postgres, Vitest 5.

**Spec:** `docs/specs/2026-10-13-m2-control-flow-nodes-design.md`. Read it before starting.

## Global Constraints

- **Before every commit, stop and ask the user to review the changes.** Commit only after they approve.
- The shared fan-out fixture joins its two branches through a Merge node (Task 3), because Transform accepts one input. The join Transform reads `/name/...` and `/contact/...` through ancestor inputs, so end-to-end runs of it only work once Tasks 4 and 5 land; the e2e file is expected to fail between Task 3 and Task 8's run.
- **Task 1 is a gate.** If the replay spike fails, stop and report to the user; do not start Task 2.
- Schemas come from `packages/contracts`; contracts depend only on Zod.
- `packages/core` imports no framework code and no `node:*`.
- Only `apps/worker/src/hatchet/` imports the Hatchet SDK. Node files in `apps/worker/src/nodes/` never import Hatchet.
- Every query takes `db` and `workspaceId` first.
- No database migration: `steps.status` is `text`.
- Code comments only state constraints the code cannot show.
- Run one unit test file with `pnpm test <path>`; one integration file with `pnpm test:integration <path>` (needs `docker compose up -d`, `pnpm db:migrate`, and `HATCHET_CLIENT_TOKEN` in `.env.local`).
- Task names, exactly: `wira-start-delay`, `wira-finish-delay`, `wira-skip-node`. Child keys, exactly: `node:<id>` (run-node and start-delay), `delay-finish:<id>`, `skip:<id>`.
- Condition handles, exactly: `'true'`, `'false'`. Single unnamed output: `null`.

## File structure

Created:

- `packages/contracts/src/nodes/condition.ts`, `merge.ts`, `delay.ts`, plus `condition.test.ts`, `delay.test.ts`, `registry.test.ts`
- `packages/contracts/src/runs/events.test.ts`
- `packages/core/src/engine/condition.ts` (+ test)
- `apps/worker/src/nodes/condition.ts`, `merge.ts`, `delay.ts` (+ tests), `registry.test.ts`
- `apps/worker/src/steps/delay-step.ts` (+ test)
- `apps/worker/src/steps/db-step-store.int.test.ts`

Modified:

- `packages/contracts/src/nodes/definition.ts`, `manual-trigger.ts`, `transform.ts`, `registry.ts`, `src/index.ts`, `runs/tasks.ts` (+ test), `runs/status.ts`, `runs/events.ts`
- `packages/core/src/engine/execute.ts` (+ test), `validate.ts` (+ test), `src/index.ts`
- `packages/db/src/queries/runs.ts`, `engine.int.test.ts`, `packages/db/AGENTS.md`
- `apps/worker/src/nodes/types.ts`, `registry.ts`, `manual-trigger.ts` (+ test), `transform.ts` (+ test)
- `apps/worker/src/steps/execute-step.ts` (+ test), `db-step-store.ts`
- `apps/worker/src/hatchet/tasks.ts`, `replay.int.test.ts`, `apps/worker/src/main.ts`, `apps/worker/AGENTS.md`
- `.cursor/rules/worker-nodes.mdc`
- `packages/e2e/src/run.int.test.ts`

---

### Task 1: Replay spike — concurrent durable sleeps under eviction

Proves that two branches sleeping at the same time inside one durable task, mixed with keyed child spawns, survive eviction and replay without re-running children. Everything after this task assumes it passes.

**Files:**
- Modify: `apps/worker/src/hatchet/replay.int.test.ts`

**Interfaces:**
- Consumes: the existing `child` task, `runs` map and `worker` in that file.
- Produces: nothing used by later tasks.

- [ ] **Step 1: Add the sleeping parent task**

In `apps/worker/src/hatchet/replay.int.test.ts`, below the `parent` declaration, add:

```typescript
let sleeperEntries = 0;

const sleeper = hatchet.durableTask<JsonObject, { branches: string[] }>({
  name: 'wira-replay-spike-sleeper',
  executionTimeout: '2m',
  evictionPolicy: { ttl: '1s', allowCapacityEviction: true, priority: 0 },
  fn: async (_input, ctx) => {
    sleeperEntries += 1;
    const branch = async (name: string, seconds: number) => {
      const before = await ctx.spawnChild(
        child,
        { name: `${name}-before`, ms: 100 },
        { key: `${name}-before` },
      );
      await ctx.sleepFor(`${seconds}s`);
      const after = await ctx.spawnChild(
        child,
        { name: `${name}-after`, ms: 100 },
        { key: `${name}-after` },
      );
      return `${before.name}>${after.name}`;
    };
    const branches = await Promise.all([branch('a', 2), branch('b', 3)]);
    const join = await ctx.spawnChild(child, { name: 'sleep-join', ms: 100 }, { key: 'sleep-join' });
    return { branches: [...branches, join.name] };
  },
});
```

Register it on the worker: change `workflows: [parent, child]` to `workflows: [parent, sleeper, child]`.

- [ ] **Step 2: Start the worker once and add the test**

Both tests need the worker, so start it once. Add `beforeAll` to the `vitest` import, and add at the top of `describe('durable replay', ...)`:

```typescript
  beforeAll(async () => {
    void worker.start();
    await worker.waitUntilReady();
  });
```

Remove the `void worker.start();` and `await worker.waitUntilReady();` lines from the existing test.

Inside `describe('durable replay', ...)`, after the existing test, add:

```typescript
  it('resumes concurrent sleeps after eviction without re-running children', async () => {
    const result = await sleeper.run({});

    expect(result).toEqual({ branches: ['a-before>a-after', 'b-before>b-after', 'sleep-join'] });
    for (const name of ['a-before', 'a-after', 'b-before', 'b-after', 'sleep-join']) {
      expect(runs.get(name), name).toBe(1);
    }
    expect(sleeperEntries).toBeGreaterThanOrEqual(2);
  }, 60_000);
```

- [ ] **Step 3: Run it**

Run: `pnpm test:integration apps/worker/src/hatchet/replay.int.test.ts`
Expected: both tests PASS.

**If the new test fails** (timeout, a child count of 2, a `NonDeterminismError`, or `sleeperEntries` of 1): stop. Report the failure and its output to the user. The spec's fallback (a separate `wira-run-delay` durable task per Delay) needs their decision before any further task.

If `sleeperEntries` is 1 but the result is correct, the task was not evicted. Raise the sleeps to 4s and 5s and run again before concluding anything.

- [ ] **Step 4: Ask the user to review, then commit**

Include the plan and spec edits made while writing this plan.

```bash
git add apps/worker/src/hatchet/replay.int.test.ts docs/specs/2026-10-13-m2-control-flow-nodes-design.md docs/specs/2026-10-13-m2-control-flow-nodes-plan.md
git commit -m "test(worker): prove concurrent durable sleeps survive eviction"
```

---

### Task 2: Contracts — connections, control-flow definitions, node results, skipped steps

**Files:**
- Modify: `packages/contracts/src/nodes/definition.ts`, `manual-trigger.ts`, `transform.ts`, `registry.ts`, `packages/contracts/src/index.ts`
- Create: `packages/contracts/src/nodes/condition.ts`, `merge.ts`, `delay.ts`
- Modify: `packages/contracts/src/runs/tasks.ts`, `status.ts`, `events.ts`
- Test: `packages/contracts/src/nodes/condition.test.ts`, `delay.test.ts`, `registry.test.ts`, `packages/contracts/src/runs/tasks.test.ts`, `packages/contracts/src/runs/events.test.ts`

**Interfaces:**
- Produces:
  - `type Incoming = 'none' | 'one' | 'many'`, `type OutputHandle = string | null`; `NodeDefinition.incoming: Incoming`, `NodeDefinition.outgoing: readonly OutputHandle[]`
  - `ConditionRule`, `ConditionParameters` (schemas and types), `ConditionOutput`, `conditionDefinition`
  - `MergeParameters`, `MergeOutput`, `mergeDefinition`
  - `DELAY_UNITS`, `MAX_DELAY_SECONDS`, `delaySeconds(parameters: { amount: number; unit: DelayUnit }): number`, `DelayParameters`, `DelayOutput`, `delayDefinition`
  - `NodeResult` schema and type `{ output: JsonObject; handle: string | null }`
  - `START_DELAY_TASK = 'wira-start-delay'`, `FINISH_DELAY_TASK = 'wira-finish-delay'`, `SKIP_NODE_TASK = 'wira-skip-node'`
  - `StartDelayResult` `{ stepId: string; seconds: number }`, `FinishDelayTaskInput` `{ workspaceId, runId, nodeId, stepId }`, `SkipNodeTaskInput` `{ workspaceId, runId, node: WorkflowNode }`
  - `StepStatus` includes `'skipped'`; `RunEvent` includes `step.skipped`

- [ ] **Step 1: Write the failing tests**

`packages/contracts/src/nodes/condition.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { ConditionOutput, ConditionParameters } from './condition';

describe('ConditionParameters', () => {
  it('accepts value rules and presence rules', () => {
    const parameters = {
      combinator: 'any',
      rules: [
        { pointer: '/trigger/age', operator: 'greaterThan', value: 17 },
        { pointer: '/trigger/email', operator: 'exists' },
      ],
    };
    expect(ConditionParameters.parse(parameters)).toEqual(parameters);
  });

  it('requires a value for value operators', () => {
    const rule = { pointer: '/trigger/age', operator: 'equals' };
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(false);
  });

  it('rejects a value on exists and isEmpty', () => {
    for (const operator of ['exists', 'isEmpty']) {
      const rule = { pointer: '/trigger/age', operator, value: 1 };
      expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(
        false,
      );
    }
  });

  it('requires at least one rule', () => {
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [] }).success).toBe(false);
  });

  it('rejects a pointer that does not start with a slash', () => {
    const rule = { pointer: 'trigger/age', operator: 'exists' };
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(false);
  });

  it('rejects unknown keys', () => {
    const rule = { pointer: '/a', operator: 'exists' };
    expect(
      ConditionParameters.safeParse({ combinator: 'all', rules: [rule], extra: true }).success,
    ).toBe(false);
  });

  it('outputs only the result', () => {
    expect(ConditionOutput.parse({ result: true })).toEqual({ result: true });
    expect(ConditionOutput.safeParse({ result: true, extra: 1 }).success).toBe(false);
  });
});
```

`packages/contracts/src/nodes/delay.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { DelayOutput, DelayParameters, MAX_DELAY_SECONDS, delaySeconds } from './delay';

describe('Delay', () => {
  it('converts each unit to seconds', () => {
    expect(delaySeconds({ amount: 5, unit: 'seconds' })).toBe(5);
    expect(delaySeconds({ amount: 2, unit: 'minutes' })).toBe(120);
    expect(delaySeconds({ amount: 3, unit: 'hours' })).toBe(10_800);
    expect(delaySeconds({ amount: 1, unit: 'days' })).toBe(86_400);
  });

  it('accepts exactly 7 days', () => {
    expect(DelayParameters.safeParse({ amount: 7, unit: 'days' }).success).toBe(true);
    expect(MAX_DELAY_SECONDS).toBe(604_800);
  });

  it('rejects more than 7 days', () => {
    expect(DelayParameters.safeParse({ amount: 604_801, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 8, unit: 'days' }).success).toBe(false);
  });

  it('rejects zero, fractions, unknown units and extra keys', () => {
    expect(DelayParameters.safeParse({ amount: 0, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1.5, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1, unit: 'weeks' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1, unit: 'seconds', x: 1 }).success).toBe(false);
  });

  it('outputs an empty object', () => {
    expect(DelayOutput.parse({})).toEqual({});
    expect(DelayOutput.safeParse({ extra: 1 }).success).toBe(false);
  });
});
```

`packages/contracts/src/nodes/registry.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { MergeOutput, MergeParameters } from './merge';
import { nodeDefinitions } from './registry';

describe('nodeDefinitions', () => {
  it('lists every node type once', () => {
    expect(nodeDefinitions.map((definition) => definition.type)).toEqual([
      'manual-trigger',
      'transform',
      'condition',
      'merge',
      'delay',
    ]);
  });

  it('declares the connections of every node', () => {
    const connections = Object.fromEntries(
      nodeDefinitions.map((definition) => [
        definition.type,
        { incoming: definition.incoming, outgoing: definition.outgoing },
      ]),
    );
    expect(connections).toEqual({
      'manual-trigger': { incoming: 'none', outgoing: [null] },
      transform: { incoming: 'one', outgoing: [null] },
      condition: { incoming: 'one', outgoing: ['true', 'false'] },
      merge: { incoming: 'many', outgoing: [null] },
      delay: { incoming: 'one', outgoing: [null] },
    });
  });

  it('gives Merge empty strict parameters and output', () => {
    expect(MergeParameters.safeParse({}).success).toBe(true);
    expect(MergeParameters.safeParse({ x: 1 }).success).toBe(false);
    expect(MergeOutput.safeParse({ x: 1 }).success).toBe(false);
  });
});
```

`packages/contracts/src/runs/events.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { RunEvent } from './events';
import { RunStatus, StepStatus } from './status';

describe('run event contracts', () => {
  it('parses a step.skipped event', () => {
    const event = {
      type: 'step.skipped',
      runId: '00000000-0000-4000-8000-000000000010',
      seq: 3,
      occurredAt: '2026-10-13T00:00:00.000Z',
      stepId: '00000000-0000-4000-8000-000000000020',
      nodeId: 'contact',
    };
    expect(RunEvent.parse(event)).toEqual(event);
  });

  it('allows skipped for steps but not for runs', () => {
    expect(StepStatus.safeParse('skipped').success).toBe(true);
    expect(RunStatus.safeParse('skipped').success).toBe(false);
  });
});
```

Append to `packages/contracts/src/runs/tasks.test.ts` (extend the import from `./tasks` with `FINISH_DELAY_TASK`, `NodeResult`, `SKIP_NODE_TASK`, `START_DELAY_TASK`, `SkipNodeTaskInput`, `StartDelayResult`):

```typescript
describe('control-flow task contracts', () => {
  it('names the delay and skip tasks', () => {
    expect(START_DELAY_TASK).toBe('wira-start-delay');
    expect(FINISH_DELAY_TASK).toBe('wira-finish-delay');
    expect(SKIP_NODE_TASK).toBe('wira-skip-node');
  });

  it('parses node results with a named or unnamed handle', () => {
    expect(NodeResult.parse({ output: { result: true }, handle: 'true' })).toEqual({
      output: { result: true },
      handle: 'true',
    });
    expect(NodeResult.parse({ output: {}, handle: null })).toEqual({ output: {}, handle: null });
    expect(NodeResult.safeParse({ output: {} }).success).toBe(false);
  });

  it('parses a skip input and a delay start result', () => {
    const node = { id: 'contact', type: 'transform', typeVersion: 1, parameters: {} };
    expect(SkipNodeTaskInput.parse({ ...ids, node })).toEqual({ ...ids, node });
    const started = { stepId: '00000000-0000-4000-8000-000000000020', seconds: 2 };
    expect(StartDelayResult.parse(started)).toEqual(started);
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `pnpm test packages/contracts`
Expected: FAIL — `./condition`, `./delay`, `./merge` not found; missing exports from `./tasks`; `step.skipped` rejected.

- [ ] **Step 3: Add connections to the definition type**

Replace `packages/contracts/src/nodes/definition.ts` with:

```typescript
import type { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';
export type Incoming = 'none' | 'one' | 'many';
/** `null` is a node's single unnamed output; strings are named outputs such as `'true'`. */
export type OutputHandle = string | null;

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  incoming: Incoming;
  outgoing: readonly OutputHandle[];
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}
```

In `manual-trigger.ts`, add to `manualTriggerDefinition` after `displayName`:

```typescript
  incoming: 'none',
  outgoing: [null],
```

In `transform.ts`, add to `transformDefinition` after `displayName`:

```typescript
  incoming: 'one',
  outgoing: [null],
```

- [ ] **Step 4: Add the three definitions**

`packages/contracts/src/nodes/condition.ts`:

```typescript
import { z } from 'zod';
import type { NodeDefinition } from './definition';

const pointer = z.string().startsWith('/');

export const ConditionRule = z.discriminatedUnion('operator', [
  z
    .object({
      pointer,
      operator: z.enum(['equals', 'notEquals', 'greaterThan', 'lessThan', 'contains']),
      value: z.json(),
    })
    .strict(),
  z.object({ pointer, operator: z.enum(['exists', 'isEmpty']) }).strict(),
]);
export type ConditionRule = z.infer<typeof ConditionRule>;

export const ConditionParameters = z
  .object({
    combinator: z.enum(['all', 'any']),
    rules: z.array(ConditionRule).min(1),
  })
  .strict();
export type ConditionParameters = z.infer<typeof ConditionParameters>;

export const ConditionOutput = z.object({ result: z.boolean() }).strict();

export const conditionDefinition: NodeDefinition = {
  type: 'condition',
  version: 1,
  kind: 'action',
  displayName: 'Condition',
  incoming: 'one',
  outgoing: ['true', 'false'],
  parameters: ConditionParameters,
  output: ConditionOutput,
};
```

`packages/contracts/src/nodes/merge.ts`:

```typescript
import { z } from 'zod';
import type { NodeDefinition } from './definition';

export const MergeParameters = z.object({}).strict();
export const MergeOutput = z.object({}).strict();

export const mergeDefinition: NodeDefinition = {
  type: 'merge',
  version: 1,
  kind: 'action',
  displayName: 'Merge',
  incoming: 'many',
  outgoing: [null],
  parameters: MergeParameters,
  output: MergeOutput,
};
```

`packages/contracts/src/nodes/delay.ts`:

```typescript
import { z } from 'zod';
import type { NodeDefinition } from './definition';

export const DELAY_UNITS = { seconds: 1, minutes: 60, hours: 3_600, days: 86_400 } as const;
export type DelayUnit = keyof typeof DELAY_UNITS;
export const MAX_DELAY_SECONDS = 7 * DELAY_UNITS.days;

export function delaySeconds(parameters: { amount: number; unit: DelayUnit }): number {
  return parameters.amount * DELAY_UNITS[parameters.unit];
}

export const DelayParameters = z
  .object({
    amount: z.number().int().positive(),
    unit: z.enum(['seconds', 'minutes', 'hours', 'days']),
  })
  .strict()
  .refine((parameters) => delaySeconds(parameters) <= MAX_DELAY_SECONDS, {
    message: 'A delay can be at most 7 days',
  });
export type DelayParameters = z.infer<typeof DelayParameters>;

export const DelayOutput = z.object({}).strict();

export const delayDefinition: NodeDefinition = {
  type: 'delay',
  version: 1,
  kind: 'action',
  displayName: 'Delay',
  incoming: 'one',
  outgoing: [null],
  parameters: DelayParameters,
  output: DelayOutput,
};
```

Replace `packages/contracts/src/nodes/registry.ts` with:

```typescript
import { conditionDefinition } from './condition';
import { delayDefinition } from './delay';
import { manualTriggerDefinition } from './manual-trigger';
import { mergeDefinition } from './merge';
import { transformDefinition } from './transform';
import type { NodeDefinition } from './definition';

export const nodeDefinitions: readonly NodeDefinition[] = [
  manualTriggerDefinition,
  transformDefinition,
  conditionDefinition,
  mergeDefinition,
  delayDefinition,
];
```

In `packages/contracts/src/index.ts`, after `export * from './nodes/transform';` add:

```typescript
export * from './nodes/condition';
export * from './nodes/merge';
export * from './nodes/delay';
```

- [ ] **Step 5: Add node results, task contracts and the skipped status**

In `packages/contracts/src/runs/tasks.ts`, after `export const FINISH_RUN_TASK = 'wira-finish-run';` add:

```typescript
export const START_DELAY_TASK = 'wira-start-delay';
export const FINISH_DELAY_TASK = 'wira-finish-delay';
export const SKIP_NODE_TASK = 'wira-skip-node';
```

At the end of the file add:

```typescript
export const NodeResult = z.object({
  output: JsonObject,
  handle: z.string().min(1).nullable(),
});
export type NodeResult = z.infer<typeof NodeResult>;

export const StartDelayResult = z.object({
  stepId: z.uuid(),
  seconds: z.number().int().positive(),
});
export type StartDelayResult = z.infer<typeof StartDelayResult>;

export const FinishDelayTaskInput = z.object({
  ...scope,
  nodeId: z.string().min(1),
  stepId: z.uuid(),
});
export type FinishDelayTaskInput = z.infer<typeof FinishDelayTaskInput>;

export const SkipNodeTaskInput = z.object({ ...scope, node: WorkflowNode });
export type SkipNodeTaskInput = z.infer<typeof SkipNodeTaskInput>;
```

Replace `packages/contracts/src/runs/status.ts` with:

```typescript
import { z } from 'zod';

export const RunStatus = z.enum(['queued', 'running', 'succeeded', 'failed']);
export type RunStatus = z.infer<typeof RunStatus>;

export const StepStatus = z.enum(['queued', 'running', 'succeeded', 'failed', 'skipped']);
export type StepStatus = z.infer<typeof StepStatus>;
```

In `packages/contracts/src/runs/events.ts`, add after the `step.failed` member:

```typescript
  z.object({ type: z.literal('step.skipped'), ...base, ...step }),
```

- [ ] **Step 6: Run the tests and the typecheck**

Run: `pnpm test packages/contracts && pnpm typecheck`
Expected: tests PASS; typecheck PASS in every package. If `parameters: ConditionParameters` fails to assign to `z.ZodType<JsonObject>`, report the exact compiler error rather than casting.

- [ ] **Step 7: Run the whole unit suite**

Run: `pnpm test`
Expected: PASS. Palette-added Condition, Merge and Delay nodes now fail publishing with `invalid_parameters` instead of `unknown_node`; web tests only check call order, so none should change. If one fails, report it.

- [ ] **Step 8: Ask the user to review, then commit**

```bash
git add packages/contracts
git commit -m "feat(contracts): define Condition, Merge and Delay with connections"
```

---

### Task 3: Core — evaluate conditions, validate connections

**Files:**
- Create: `packages/core/src/engine/condition.ts`
- Modify: `packages/core/src/engine/validate.ts`, `packages/core/src/index.ts`
- Test: `packages/core/src/engine/condition.test.ts`, `packages/core/src/engine/validate.test.ts`

**Interfaces:**
- Consumes: `ConditionParameters`, `ConditionRule`, `NodeDefinition.incoming/outgoing`, `nodeDefinitions` (Task 2).
- Produces: `evaluateCondition(parameters: ConditionParameters, inputs: unknown): boolean`; issue codes `invalid_handle`, `too_many_inputs`; `trigger_incoming` for any `incoming: 'none'` node.

- [ ] **Step 1: Write the failing condition tests**

`packages/core/src/engine/condition.test.ts`:

```typescript
import type { ConditionParameters, ConditionRule } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { evaluateCondition } from './condition';

const inputs = {
  trigger: {
    age: 36,
    name: 'Ada',
    email: null,
    tags: ['vip', { id: 1, kind: 'x' }],
    address: { city: 'London', zip: 'N1' },
    blank: '',
    none: [],
    nothing: {},
  },
};

function check(rule: ConditionRule): boolean {
  return evaluateCondition({ combinator: 'all', rules: [rule] }, inputs);
}

describe('evaluateCondition', () => {
  it.each<[ConditionRule, boolean]>([
    [{ pointer: '/trigger/age', operator: 'equals', value: 36 }, true],
    [{ pointer: '/trigger/age', operator: 'equals', value: '36' }, false],
    [{ pointer: '/trigger/address', operator: 'equals', value: { zip: 'N1', city: 'London' } }, true],
    [{ pointer: '/trigger/missing', operator: 'equals', value: null }, false],
    [{ pointer: '/trigger/age', operator: 'notEquals', value: 35 }, true],
    [{ pointer: '/trigger/age', operator: 'notEquals', value: 36 }, false],
    [{ pointer: '/trigger/missing', operator: 'notEquals', value: 5 }, true],
    [{ pointer: '/trigger/age', operator: 'greaterThan', value: 17 }, true],
    [{ pointer: '/trigger/age', operator: 'greaterThan', value: 36 }, false],
    [{ pointer: '/trigger/name', operator: 'greaterThan', value: 1 }, false],
    [{ pointer: '/trigger/missing', operator: 'greaterThan', value: 1 }, false],
    [{ pointer: '/trigger/age', operator: 'lessThan', value: 40 }, true],
    [{ pointer: '/trigger/age', operator: 'lessThan', value: 36 }, false],
    [{ pointer: '/trigger/missing', operator: 'lessThan', value: 1 }, false],
    [{ pointer: '/trigger/name', operator: 'contains', value: 'd' }, true],
    [{ pointer: '/trigger/name', operator: 'contains', value: 'z' }, false],
    [{ pointer: '/trigger/tags', operator: 'contains', value: 'vip' }, true],
    [{ pointer: '/trigger/tags', operator: 'contains', value: { kind: 'x', id: 1 } }, true],
    [{ pointer: '/trigger/tags', operator: 'contains', value: 'new' }, false],
    [{ pointer: '/trigger/age', operator: 'contains', value: 3 }, false],
    [{ pointer: '/trigger/missing', operator: 'contains', value: 'a' }, false],
    [{ pointer: '/trigger/email', operator: 'exists' }, true],
    [{ pointer: '/trigger/missing', operator: 'exists' }, false],
    [{ pointer: '/trigger/missing', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/email', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/blank', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/none', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/nothing', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/name', operator: 'isEmpty' }, false],
    [{ pointer: '/trigger/age', operator: 'isEmpty' }, false],
  ])('%j is %s', (rule, expected) => {
    expect(check(rule)).toBe(expected);
  });

  const yes: ConditionRule = { pointer: '/trigger/age', operator: 'exists' };
  const no: ConditionRule = { pointer: '/trigger/missing', operator: 'exists' };

  it('requires every rule for all', () => {
    const all = (rules: ConditionRule[]): ConditionParameters => ({ combinator: 'all', rules });
    expect(evaluateCondition(all([yes, yes]), inputs)).toBe(true);
    expect(evaluateCondition(all([yes, no]), inputs)).toBe(false);
  });

  it('requires one rule for any', () => {
    const any = (rules: ConditionRule[]): ConditionParameters => ({ combinator: 'any', rules });
    expect(evaluateCondition(any([no, yes]), inputs)).toBe(true);
    expect(evaluateCondition(any([no, no]), inputs)).toBe(false);
  });
});
```

- [ ] **Step 2: Write the failing validation tests**

In `packages/core/src/engine/validate.test.ts`, add these fixtures below `name`:

```typescript
const condition = {
  id: 'check',
  type: 'condition',
  typeVersion: 1,
  parameters: { combinator: 'all', rules: [{ pointer: '/trigger/age', operator: 'exists' }] },
};
const merge = { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} };
const delay = {
  id: 'wait',
  type: 'delay',
  typeVersion: 1,
  parameters: { amount: 1, unit: 'seconds' },
};
```

Change the existing test `'accepts edges from two handles of one node to the same target'` to use the condition, so it no longer relies on handles the trigger does not have:

```typescript
  it('accepts edges from two handles of one node to the same target', () => {
    expect(
      codes({
        nodes: [trigger, condition, name],
        edges: [
          { id: 'e0', source: 'trigger', target: 'check' },
          { id: 'e1', source: 'check', sourceHandle: 'true', target: 'name' },
          { id: 'e2', source: 'check', sourceHandle: 'false', target: 'name' },
        ],
      }),
    ).not.toContain('duplicate_edge');
  });
```

Add at the end of the `describe`:

```typescript
  it('accepts a branching graph with a merge and a delay', () => {
    const issues = validateGraph(
      graph({
        nodes: [trigger, condition, delay, name, merge],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'wait' },
          { id: 'e3', source: 'check', sourceHandle: 'false', target: 'name' },
          { id: 'e4', source: 'wait', target: 'merge' },
          { id: 'e5', source: 'name', target: 'merge' },
        ],
      }),
      nodeDefinitions,
    );
    expect(issues).toEqual([]);
  });

  it('rejects a named handle on a node with one unnamed output', () => {
    expect(
      codes({ edges: [{ id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' }] }),
    ).toContain('invalid_handle');
  });

  it('rejects an edge without a handle from a condition', () => {
    expect(
      codes({
        nodes: [trigger, condition, name],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', target: 'name' },
        ],
      }),
    ).toContain('invalid_handle');
  });

  it('rejects a second input on a node that accepts one', () => {
    expect(
      codes({
        nodes: [trigger, condition, name],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'name' },
          { id: 'e3', source: 'trigger', target: 'name' },
        ],
      }),
    ).toContain('too_many_inputs');
  });

  it('accepts several inputs on a merge', () => {
    expect(
      codes({
        nodes: [trigger, condition, merge],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'merge' },
          { id: 'e3', source: 'check', sourceHandle: 'false', target: 'merge' },
        ],
      }),
    ).not.toContain('too_many_inputs');
  });

  it('rejects an incoming edge on the trigger', () => {
    expect(
      codes({
        edges: [
          { id: 'e1', source: 'trigger', target: 'name' },
          { id: 'e2', source: 'name', target: 'trigger' },
        ],
      }),
    ).toContain('trigger_incoming');
  });
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `pnpm test packages/core/src/engine/condition.test.ts packages/core/src/engine/validate.test.ts`
Expected: FAIL — `./condition` not found; `invalid_handle` and `too_many_inputs` missing.

- [ ] **Step 4: Implement `evaluateCondition`**

`packages/core/src/engine/condition.ts`:

```typescript
import type { ConditionParameters, ConditionRule } from '@wira/contracts';
import { readJsonPointer } from './pointer';

export function evaluateCondition(parameters: ConditionParameters, inputs: unknown): boolean {
  const results = parameters.rules.map((rule) =>
    evaluateRule(rule, readJsonPointer(inputs, rule.pointer)),
  );
  return parameters.combinator === 'all' ? results.every(Boolean) : results.some(Boolean);
}

function evaluateRule(rule: ConditionRule, actual: unknown): boolean {
  switch (rule.operator) {
    case 'equals':
      return actual !== undefined && jsonEqual(actual, rule.value);
    case 'notEquals':
      return !(actual !== undefined && jsonEqual(actual, rule.value));
    case 'greaterThan':
      return typeof actual === 'number' && typeof rule.value === 'number' && actual > rule.value;
    case 'lessThan':
      return typeof actual === 'number' && typeof rule.value === 'number' && actual < rule.value;
    case 'contains':
      if (typeof actual === 'string') {
        return typeof rule.value === 'string' && actual.includes(rule.value);
      }
      if (Array.isArray(actual)) return actual.some((item) => jsonEqual(item, rule.value));
      return false;
    case 'exists':
      return actual !== undefined;
    case 'isEmpty':
      return isEmpty(actual);
  }
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => jsonEqual(item, b[index]))
    );
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]))
  );
}
```

In `packages/core/src/index.ts`, after `export * from './auth/local-principal';` add:

```typescript
export * from './engine/condition';
```

- [ ] **Step 5: Implement the validation checks**

In `packages/core/src/engine/validate.ts`:

Add at the bottom of the file:

```typescript
function findDefinition(
  definitions: readonly NodeDefinition[],
  node: WorkflowGraph['nodes'][number],
): NodeDefinition | undefined {
  return definitions.find((item) => item.type === node.type && item.version === node.typeVersion);
}
```

Replace both inline `definitions.find((item) => item.type === node.type && item.version === node.typeVersion)` calls (in the `triggers` filter and in the parameters loop) with `findDefinition(definitions, node)`.

Replace this block:

```typescript
  const trigger = triggers[0];
  if (trigger && incoming.get(trigger.id)?.length) {
    issues.push({
      code: 'trigger_incoming',
      message: 'the trigger has an incoming edge',
      nodeId: trigger.id,
    });
  }
```

with:

```typescript
  for (const edge of graph.edges) {
    const source = nodes.get(edge.source);
    const definition = source && findDefinition(definitions, source);
    const handle = edge.sourceHandle ?? null;
    if (definition && !definition.outgoing.includes(handle)) {
      issues.push({
        code: 'invalid_handle',
        message: `${edge.source} has no output ${handle ?? '(default)'}`,
        edgeId: edge.id,
      });
    }
  }

  for (const node of graph.nodes) {
    const definition = findDefinition(definitions, node);
    const count = incoming.get(node.id)?.length ?? 0;
    if (definition?.incoming === 'none' && count > 0) {
      issues.push({
        code: 'trigger_incoming',
        message: `${node.id} takes no input but has an incoming edge`,
        nodeId: node.id,
      });
    }
    if (definition?.incoming === 'one' && count > 1) {
      issues.push({
        code: 'too_many_inputs',
        message: `${node.id} accepts one input but has ${count}`,
        nodeId: node.id,
      });
    }
  }

  const trigger = triggers[0];
```

Keep the existing `const incoming = ...` lines above this block; the new loops use them.

- [ ] **Step 6: Run the tests**

Run: `pnpm test packages/core && pnpm typecheck`
Expected: PASS.

- [ ] **Step 7: Ask the user to review, then commit**

```bash
git add packages/core
git commit -m "feat(core): evaluate conditions and validate node connections"
```

---

### Task 4: Core — route `executeGraph` by handle and report skipped nodes

**Files:**
- Modify: `packages/core/src/engine/execute.ts`, `apps/worker/src/hatchet/tasks.ts`
- Test: `packages/core/src/engine/execute.test.ts`

**Interfaces:**
- Consumes: `NodeResult` (Task 2).
- Produces:
  - `interface GraphCallbacks { run(node: WorkflowNode, inputs: JsonObject): Promise<NodeResult>; skip(node: WorkflowNode): Promise<void> }`
  - `executeGraph(graph: WorkflowGraph, callbacks: GraphCallbacks): Promise<GraphRunSuccess | GraphRunFailure>`
  - `GraphRunSuccess { status: 'succeeded'; outputs: Record<string, JsonObject>; skippedNodes: string[] }`
  - `GraphRunFailure { status: 'failed'; outputs: Record<string, JsonObject>; skippedNodes: string[]; failedNodes: string[] }`
  - `NodeSpawn` is removed.

- [ ] **Step 1: Rewrite the engine tests**

Replace `packages/core/src/engine/execute.test.ts` with:

```typescript
import type { JsonObject, NodeResult, WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { describe, expect, it, vi } from 'vitest';
import { executeGraph, type GraphCallbacks } from './execute';
import { failingBranch, fanOutJoin, fanOutJoinPayload } from './fixtures';

function hold() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

function node(id: string, type = 'transform'): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

/** trigger → check → (true: yes → after) / (false: no) ; yes and no → merge */
const branching: WorkflowGraph = {
  formatVersion: 1,
  nodes: [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('yes'),
    node('after'),
    node('no'),
    node('merge', 'merge'),
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'check' },
    { id: 'e2', source: 'check', sourceHandle: 'true', target: 'yes' },
    { id: 'e3', source: 'yes', target: 'after' },
    { id: 'e4', source: 'check', sourceHandle: 'false', target: 'no' },
    { id: 'e5', source: 'yes', target: 'merge' },
    { id: 'e6', source: 'no', target: 'merge' },
  ],
};

function recorder(handles: Record<string, string> = {}, fail: string[] = []) {
  const ran: string[] = [];
  const skipped: string[] = [];
  const inputs: Record<string, JsonObject> = {};
  const callbacks: GraphCallbacks = {
    async run(item, received): Promise<NodeResult> {
      ran.push(item.id);
      inputs[item.id] = received;
      if (fail.includes(item.id)) throw new Error(`${item.id} failed`);
      return { output: { from: item.id }, handle: handles[item.id] ?? null };
    },
    async skip(item) {
      skipped.push(item.id);
    },
  };
  return { callbacks, ran, skipped, inputs };
}

describe('executeGraph', () => {
  it('starts both branches before either finishes and gives the join every ancestor', async () => {
    const name = hold();
    const contact = hold();
    const seen: Record<string, JsonObject> = {};
    const started: string[] = [];

    const pending = executeGraph(fanOutJoin, {
      run(item, inputs) {
        started.push(item.id);
        seen[item.id] = inputs;
        const gate =
          item.id === 'name' ? name.gate : item.id === 'contact' ? contact.gate : undefined;
        return Promise.resolve(gate).then(() => ({ output: { from: item.id }, handle: null }));
      },
      skip: async () => {},
    });
    await vi.waitFor(() => {
      expect(started).toContain('name');
      expect(started).toContain('contact');
    });
    expect(started).not.toContain('join');

    name.release();
    contact.release();
    const result = await pending;

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: [] });
    expect(seen.trigger).toEqual({});
    expect(seen.name).toEqual({ trigger: { from: 'trigger' } });
    expect(seen.merge).toEqual({
      trigger: { from: 'trigger' },
      name: { from: 'name' },
      contact: { from: 'contact' },
    });
    expect(seen.join).toEqual({ ...seen.merge, merge: { from: 'merge' } });
  });

  it('blocks the descendants of a failed node and still runs the other branch', async () => {
    const { callbacks, ran, skipped } = recorder({}, ['contact']);
    const result = await executeGraph(failingBranch, callbacks);

    expect(result.status).toBe('failed');
    if (result.status === 'failed') expect(result.failedNodes).toEqual(['contact']);
    expect(ran).toContain('name');
    expect(ran).not.toContain('join');
    expect(skipped).toEqual([]);
  });

  it('runs the taken branch, skips the other, and merges after one finished branch', async () => {
    const { callbacks, ran, skipped, inputs } = recorder({ check: 'true' });
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: ['no'] });
    expect(ran).toEqual(expect.arrayContaining(['trigger', 'check', 'yes', 'after', 'merge']));
    expect(ran).not.toContain('no');
    expect(skipped).toEqual(['no']);
    expect(inputs.merge).toEqual({
      trigger: { from: 'trigger' },
      check: { from: 'check' },
      yes: { from: 'yes' },
    });
  });

  it('skips everything reachable only through the branch not taken', async () => {
    const { callbacks, ran, skipped } = recorder({ check: 'false' });
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: ['after', 'yes'] });
    expect(skipped.sort()).toEqual(['after', 'yes']);
    expect(ran).toContain('no');
    expect(ran).toContain('merge');
  });

  it('skips a merge when all of its branches were skipped', async () => {
    const graph: WorkflowGraph = {
      ...branching,
      nodes: [...branching.nodes, node('outer', 'condition')],
      edges: [
        { id: 'e0', source: 'trigger', target: 'outer' },
        { id: 'e1', source: 'outer', sourceHandle: 'true', target: 'check' },
        ...branching.edges.slice(1),
      ],
    };
    const { callbacks, skipped } = recorder({ outer: 'false', check: 'true' });
    const result = await executeGraph(graph, callbacks);

    expect(result.status).toBe('succeeded');
    expect(skipped.sort()).toEqual(['after', 'check', 'merge', 'no', 'yes']);
  });

  it('blocks a merge when one of its branches failed', async () => {
    const { callbacks, ran } = recorder({ check: 'true' }, ['yes']);
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'failed', failedNodes: ['yes'], skippedNodes: ['no'] });
    expect(ran).not.toContain('merge');
    expect(ran).not.toContain('after');
  });

  it('counts a node whose skip could not be recorded as failed', async () => {
    const { callbacks } = recorder({ check: 'true' });
    const result = await executeGraph(branching, {
      ...callbacks,
      skip: async () => {
        throw new Error('database down');
      },
    });

    expect(result).toMatchObject({ status: 'failed', failedNodes: ['no'], skippedNodes: [] });
  });

  it('builds the fan-out fixture around the sample payload', () => {
    expect(fanOutJoinPayload).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
    });
    expect(fanOutJoin.nodes.map((item) => item.id)).toEqual([
      'trigger',
      'name',
      'contact',
      'merge',
      'join',
    ]);
    expect(failingBranch.nodes.find((item) => item.id === 'contact')?.parameters).toEqual({
      fields: { email: '/trigger/phone' },
    });
  });
});
```

In "blocks a merge when one of its branches failed", `merge` is blocked (its parent `yes` failed) and `no` is skipped; `after` is blocked too.

- [ ] **Step 2: Run the tests to see them fail**

Run: `pnpm test packages/core/src/engine/execute.test.ts`
Expected: FAIL — `GraphCallbacks` not exported; the engine calls a function, not `callbacks.run`.

- [ ] **Step 3: Implement routing**

Replace `packages/core/src/engine/execute.ts` with:

```typescript
import type {
  JsonObject,
  NodeResult,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
} from '@wira/contracts';

export interface GraphCallbacks {
  run(node: WorkflowNode, inputs: JsonObject): Promise<NodeResult>;
  skip(node: WorkflowNode): Promise<void>;
}

export interface GraphRunSuccess {
  status: 'succeeded';
  outputs: Record<string, JsonObject>;
  skippedNodes: string[];
}

export interface GraphRunFailure {
  status: 'failed';
  outputs: Record<string, JsonObject>;
  skippedNodes: string[];
  failedNodes: string[];
}

type Settled = 'succeeded' | 'failed' | 'skipped' | 'blocked';

/** Expects a graph that passed `validateGraph`: one trigger, every node reachable from it. */
export async function executeGraph(
  graph: WorkflowGraph,
  callbacks: GraphCallbacks,
): Promise<GraphRunSuccess | GraphRunFailure> {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, WorkflowEdge[]>();
  for (const node of graph.nodes) incoming.set(node.id, []);
  for (const edge of graph.edges) incoming.get(edge.target)?.push(edge);

  const results = new Map<string, NodeResult>();
  const settled = new Map<string, Promise<Settled>>();

  function isActive(edge: WorkflowEdge): boolean {
    const result = results.get(edge.source);
    return result !== undefined && result.handle === (edge.sourceHandle ?? null);
  }

  function ancestorOutputs(nodeId: string): JsonObject {
    const inputs: JsonObject = {};
    const seen = new Set<string>();
    const stack = (incoming.get(nodeId) ?? []).map((edge) => edge.source);
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const result = results.get(id);
      if (result) inputs[id] = result.output;
      for (const edge of incoming.get(id) ?? []) stack.push(edge.source);
    }
    return inputs;
  }

  function settle(nodeId: string): Promise<Settled> {
    const existing = settled.get(nodeId);
    if (existing) return existing;

    const promise = (async (): Promise<Settled> => {
      const node = nodes.get(nodeId);
      if (!node) return 'blocked';
      const edges = incoming.get(nodeId) ?? [];
      const parents = await Promise.all(edges.map((edge) => settle(edge.source)));
      if (parents.some((state) => state === 'failed' || state === 'blocked')) return 'blocked';

      if (edges.length > 0 && !edges.some(isActive)) {
        try {
          await callbacks.skip(node);
          return 'skipped';
        } catch {
          return 'failed';
        }
      }

      try {
        results.set(nodeId, await callbacks.run(node, ancestorOutputs(nodeId)));
        return 'succeeded';
      } catch {
        return 'failed';
      }
    })();

    settled.set(nodeId, promise);
    return promise;
  }

  const states = await Promise.all(graph.nodes.map((node) => settle(node.id)));

  const outputs: Record<string, JsonObject> = {};
  const failedNodes: string[] = [];
  const skippedNodes: string[] = [];
  graph.nodes.forEach((node, index) => {
    const result = results.get(node.id);
    if (result) outputs[node.id] = result.output;
    if (states[index] === 'failed') failedNodes.push(node.id);
    if (states[index] === 'skipped') skippedNodes.push(node.id);
  });
  failedNodes.sort();
  skippedNodes.sort();

  if (failedNodes.length > 0) {
    return { status: 'failed', outputs, skippedNodes, failedNodes };
  }
  return { status: 'succeeded', outputs, skippedNodes };
}
```

- [ ] **Step 4: Keep the interpreter compiling**

In `apps/worker/src/hatchet/tasks.ts`, replace the `executeGraph(...)` call with:

```typescript
      const result = await executeGraph(input.graph, {
        run: async (node, inputs) => ({
          output: await ctx.spawnChild(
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
          handle: null,
        }),
        skip: async () => {},
      });
```

This adapter is temporary: Task 5 makes `runNode` return a `NodeResult`, and Task 7 records skips. No graph can produce a skipped node before Task 5 registers Condition in the worker.

- [ ] **Step 5: Run the tests and typecheck**

Run: `pnpm test packages/core apps/worker && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Ask the user to review, then commit**

```bash
git add packages/core apps/worker/src/hatchet/tasks.ts
git commit -m "feat(core): follow the handle a node returns and report skipped nodes"
```

---

### Task 5: Worker — node results, Condition and Merge, sleep entries

**Files:**
- Create: `apps/worker/src/nodes/condition.ts`, `merge.ts`, `delay.ts`
- Modify: `apps/worker/src/nodes/types.ts`, `registry.ts`, `manual-trigger.ts`, `transform.ts`, `apps/worker/src/steps/execute-step.ts`, `apps/worker/src/hatchet/tasks.ts`, `.cursor/rules/worker-nodes.mdc`
- Test: `apps/worker/src/nodes/condition.test.ts`, `merge.test.ts`, `delay.test.ts`, `registry.test.ts`, `manual-trigger.test.ts`, `transform.test.ts`, `apps/worker/src/steps/execute-step.test.ts`

**Interfaces:**
- Consumes: `evaluateCondition` (Task 3); `conditionDefinition`, `mergeDefinition`, `delayDefinition`, `DelayParameters`, `delaySeconds`, `NodeResult` (Task 2); `GraphCallbacks` (Task 4).
- Produces:
  - `type NodeImplementation = (parameters: JsonObject, inputs: JsonObject, ctx: NodeContext) => Promise<NodeResult>`
  - `type RegisteredNode = { definition; execution: 'task'; implementation: NodeImplementation } | { definition; execution: 'sleep'; seconds(parameters: JsonObject): number }`
  - `NodeRegistry.get(type, version): RegisteredNode | undefined`
  - `delaySecondsFor(parameters: JsonObject): number` in `nodes/delay.ts`
  - `executeStep(store, registry, input): Promise<NodeResult>`; the `run-node` task returns a `NodeResult`.

- [ ] **Step 1: Write the failing node tests**

`apps/worker/src/nodes/condition.test.ts`:

```typescript
import { conditionDefinition } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { condition } from './condition';
import type { NodeContext } from './registry';

const ctx: NodeContext = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  runId: '00000000-0000-4000-8000-000000000002',
  stepId: '00000000-0000-4000-8000-000000000003',
  triggerPayload: {},
};

const adult = {
  combinator: 'all',
  rules: [{ pointer: '/trigger/age', operator: 'greaterThan', value: 17 }],
};

describe('condition', () => {
  it('takes the true handle when the rules match', async () => {
    expect(await condition(adult, { trigger: { age: 36 } }, ctx)).toEqual({
      output: { result: true },
      handle: 'true',
    });
  });

  it('takes the false handle when they do not, including a missing value', async () => {
    expect(await condition(adult, { trigger: { age: 12 } }, ctx)).toEqual({
      output: { result: false },
      handle: 'false',
    });
    expect(await condition(adult, { trigger: {} }, ctx)).toMatchObject({ handle: 'false' });
  });

  it('rejects invalid parameters', async () => {
    await expect(condition({ combinator: 'all', rules: [] }, {}, ctx)).rejects.toThrow();
    expect(conditionDefinition.parameters.safeParse({ rules: [] }).success).toBe(false);
  });
});
```

`apps/worker/src/nodes/merge.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { merge } from './merge';
import type { NodeContext } from './registry';

const ctx: NodeContext = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  runId: '00000000-0000-4000-8000-000000000002',
  stepId: '00000000-0000-4000-8000-000000000003',
  triggerPayload: {},
};

describe('merge', () => {
  it('outputs an empty object on the unnamed handle', async () => {
    expect(await merge({}, { a: { x: 1 }, b: { y: 2 } }, ctx)).toEqual({
      output: {},
      handle: null,
    });
  });
});
```

`apps/worker/src/nodes/delay.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { delaySecondsFor } from './delay';

describe('delaySecondsFor', () => {
  it('converts validated parameters to seconds', () => {
    expect(delaySecondsFor({ amount: 2, unit: 'minutes' })).toBe(120);
  });

  it('rejects invalid parameters', () => {
    expect(() => delaySecondsFor({ amount: 8, unit: 'days' })).toThrow();
    expect(() => delaySecondsFor({})).toThrow();
  });
});
```

`apps/worker/src/nodes/registry.test.ts`:

```typescript
import { nodeDefinitions } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry } from './registry';

describe('workerNodeRegistry', () => {
  it('registers every node definition', () => {
    for (const definition of nodeDefinitions) {
      expect(workerNodeRegistry.get(definition.type, definition.version), definition.type).toBeDefined();
    }
  });

  it('runs Delay in the interpreter and everything else as a task', () => {
    const executions = Object.fromEntries(
      nodeDefinitions.map((definition) => [
        definition.type,
        workerNodeRegistry.get(definition.type, definition.version)?.execution,
      ]),
    );
    expect(executions).toEqual({
      'manual-trigger': 'task',
      transform: 'task',
      condition: 'task',
      merge: 'task',
      delay: 'sleep',
    });
  });
});
```

In `manual-trigger.test.ts`, change the expectation to:

```typescript
    expect(output).toEqual({ output: { email: 'ada@example.com' }, handle: null });
```

In `transform.test.ts`, change the first expectation to:

```typescript
    expect(output).toEqual({ output: { email: 'ada@example.com', first: 'Ada' }, handle: null });
```

- [ ] **Step 2: Update the `executeStep` tests**

In `apps/worker/src/steps/execute-step.test.ts`:

Replace the `registry()` function with:

```typescript
function registry(): NodeRegistry & { seenStepId?: string } {
  const seen: { stepId?: string } = {};
  return {
    get seenStepId() {
      return seen.stepId;
    },
    get(type, version) {
      const registered = workerNodeRegistry.get(type, version);
      if (registered?.execution !== 'task') return registered;
      return {
        ...registered,
        implementation: async (parameters, inputs, ctx: NodeContext) => {
          seen.stepId = ctx.stepId;
          return registered.implementation(parameters, inputs, ctx);
        },
      };
    },
  };
}
```

In the first test, change `const output = await executeStep(...)` and its expectation to:

```typescript
    const result = await executeStep(store, nodes, nodeInput());

    expect(result).toEqual({ output: { email: 'ada@example.com' }, handle: null });
```

Add these tests at the end of the `describe`:

```typescript
  it('returns the handle a condition takes', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: {
        id: 'check',
        type: 'condition',
        typeVersion: 1,
        parameters: { combinator: 'all', rules: [{ pointer: '/trigger/email', operator: 'exists' }] },
      },
    });

    expect(await executeStep(store, registry(), input)).toEqual({
      output: { result: true },
      handle: 'true',
    });
    expect(store.calls[1]).toMatchObject({ method: 'succeedStep', output: { result: true } });
  });

  it('fails the step for a node that runs in the interpreter', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: { id: 'wait', type: 'delay', typeVersion: 1, parameters: { amount: 1, unit: 'seconds' } },
    });

    await expect(executeStep(store, registry(), input)).rejects.toBeInstanceOf(PermanentNodeError);
    expect(store.calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });

  it('fails the step when an implementation returns a handle its definition lacks', async () => {
    const store = recordingStore();
    const broken: NodeRegistry = {
      get(type, version) {
        const registered = workerNodeRegistry.get(type, version);
        if (registered?.execution !== 'task') return registered;
        return { ...registered, implementation: async () => ({ output: {}, handle: 'maybe' }) };
      },
    };

    await expect(executeStep(store, broken, nodeInput())).rejects.toBeInstanceOf(
      PermanentNodeError,
    );
    expect(store.calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `pnpm test apps/worker`
Expected: FAIL — `./condition`, `./merge`, `./delay` not found; results are bare outputs.

- [ ] **Step 4: Change the implementation type and existing nodes**

Replace `apps/worker/src/nodes/types.ts` with:

```typescript
import type { JsonObject, NodeResult } from '@wira/contracts';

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
) => Promise<NodeResult>;
```

Replace `apps/worker/src/nodes/manual-trigger.ts` with:

```typescript
import type { NodeImplementation } from './types';

export const manualTrigger: NodeImplementation = async (_parameters, _inputs, ctx) => ({
  output: ctx.triggerPayload,
  handle: null,
});
```

In `apps/worker/src/nodes/transform.ts`, change `return output;` to:

```typescript
  return { output, handle: null };
```

- [ ] **Step 5: Add Condition, Merge and Delay**

`apps/worker/src/nodes/condition.ts`:

```typescript
import { ConditionParameters } from '@wira/contracts';
import { evaluateCondition } from '@wira/core';
import type { NodeImplementation } from './types';

export const condition: NodeImplementation = async (parameters, inputs) => {
  const result = evaluateCondition(ConditionParameters.parse(parameters), inputs);
  return { output: { result }, handle: result ? 'true' : 'false' };
};
```

`apps/worker/src/nodes/merge.ts`:

```typescript
import type { NodeImplementation } from './types';

export const merge: NodeImplementation = async () => ({ output: {}, handle: null });
```

`apps/worker/src/nodes/delay.ts`:

```typescript
import { DelayParameters, delaySeconds, type JsonObject } from '@wira/contracts';

export function delaySecondsFor(parameters: JsonObject): number {
  return delaySeconds(DelayParameters.parse(parameters));
}
```

Replace `apps/worker/src/nodes/registry.ts` with:

```typescript
import type { JsonObject, NodeDefinition } from '@wira/contracts';
import {
  conditionDefinition,
  delayDefinition,
  manualTriggerDefinition,
  mergeDefinition,
  transformDefinition,
} from '@wira/contracts';
import { condition } from './condition';
import { delaySecondsFor } from './delay';
import { manualTrigger } from './manual-trigger';
import { merge } from './merge';
import { transform } from './transform';
import type { NodeContext, NodeImplementation } from './types';

export type { NodeContext, NodeImplementation };

export type RegisteredNode =
  | { definition: NodeDefinition; execution: 'task'; implementation: NodeImplementation }
  | { definition: NodeDefinition; execution: 'sleep'; seconds(parameters: JsonObject): number };

export interface NodeRegistry {
  get(type: string, version: number): RegisteredNode | undefined;
}

const registeredNodes: RegisteredNode[] = [
  { definition: manualTriggerDefinition, execution: 'task', implementation: manualTrigger },
  { definition: transformDefinition, execution: 'task', implementation: transform },
  { definition: conditionDefinition, execution: 'task', implementation: condition },
  { definition: mergeDefinition, execution: 'task', implementation: merge },
  { definition: delayDefinition, execution: 'sleep', seconds: delaySecondsFor },
];

export const workerNodeRegistry: NodeRegistry = {
  get(type, version) {
    return registeredNodes.find(
      (node) => node.definition.type === type && node.definition.version === version,
    );
  },
};
```

- [ ] **Step 6: Return node results from `executeStep`**

In `apps/worker/src/steps/execute-step.ts`:

Add `NodeResult` to the type import from `@wira/contracts`. Change the function signature's return type to `Promise<NodeResult>`. Replace the body of the `try` block with:

```typescript
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (!registered) {
      throw new PermanentNodeError(`unknown node ${input.node.type}@${input.node.typeVersion}`);
    }
    if (registered.execution !== 'task') {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} runs in the interpreter, not as a task`,
      );
    }
    const parameters = registered.definition.parameters.parse(input.node.parameters);
    const result = await registered.implementation(parameters, input.inputs, {
      workspaceId: input.workspaceId,
      runId: input.runId,
      stepId,
      triggerPayload: input.triggerPayload,
    });
    if (!registered.definition.outgoing.includes(result.handle)) {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} returned unknown handle ${result.handle}`,
      );
    }
    const output = registered.definition.output.parse(result.output);
    await store.succeedStep(input.workspaceId, stepId, output);
    return { output, handle: result.handle };
```

- [ ] **Step 7: Pass node results straight through the interpreter**

In `apps/worker/src/hatchet/tasks.ts`, replace the `run` callback from Task 4 with:

```typescript
        run: (node, inputs) =>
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
```

Leave `skip: async () => {}` for Task 7. If the compiler says the `runNode` output type is not a `NodeResult`, give the task its output type explicitly (check the SDK's `hatchet.task` generic parameters in `node_modules/@hatchet-dev/typescript-sdk/v1/client/client.d.ts`); do not cast.

- [ ] **Step 8: Update the worker node rule**

In `.cursor/rules/worker-nodes.mdc`, replace item 1 and item 2 of the numbered list with:

```markdown
1. **Definition** in `packages/contracts/src/nodes/<type>.ts`: `type`, `version`, `incoming` (`none`, `one` or `many`), `outgoing` (output handles; `[null]` for one unnamed output), parameter schema and output schema.
2. **Implementation** in `apps/worker/src/nodes/<type>.ts`: a function that receives validated parameters, the outputs of every upstream node that ran (keyed by node id) and a context (`workspaceId`, `runId`, `stepId`, storage client, connections), and returns `{ output, handle }`. `handle` is one of the definition's `outgoing` handles; the engine follows only edges from it. Nodes that wait (Delay) are `sleep` entries in the registry instead: they provide `seconds(parameters)` and the interpreter does the waiting.
```

- [ ] **Step 9: Run the tests and typecheck**

Run: `pnpm test apps/worker && pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 10: Ask the user to review, then commit**

```bash
git add apps/worker .cursor/rules/worker-nodes.mdc
git commit -m "feat(worker): run Condition and Merge, return the handle a node takes"
```

---

### Task 6: Database and step store — skipped steps, finishing steps across tasks

**Files:**
- Modify: `packages/db/src/queries/runs.ts`, `packages/db/src/queries/engine.int.test.ts`, `packages/db/AGENTS.md`
- Modify: `apps/worker/src/steps/execute-step.ts`, `apps/worker/src/steps/db-step-store.ts`
- Test: `apps/worker/src/steps/execute-step.test.ts`, `apps/worker/src/steps/db-step-store.int.test.ts`

**Interfaces:**
- Consumes: `SkipNodeTaskInput`, `step.skipped` (Task 2).
- Produces:
  - `insertSkippedStep(db, workspaceId, { runId, nodeId, nodeType, nodeTypeVersion }): Promise<StepRow | undefined>`
  - `interface StepRef { workspaceId: string; runId: string; nodeId: string; stepId: string }`
  - `StepStore.succeedStep(step: StepRef, output: JsonObject)`, `StepStore.failStep(step: StepRef, message: string)`, `StepStore.skipStep(input: SkipNodeTaskInput): Promise<void>`

- [ ] **Step 1: Write the failing database test**

In `packages/db/src/queries/engine.int.test.ts`, add `insertSkippedStep` and `listSteps` to the import from `./runs`, and add at the end of the `describe`:

```typescript
  it('inserts a skipped step once', async () => {
    const workspaceId = await workspace();
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Skipped',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });
    const run = await insertRun(db, workspaceId, {
      workflowVersionId: version!.id,
      triggerPayload: fanOutJoinPayload,
    });
    const step = { runId: run.id, nodeId: 'contact', nodeType: 'transform', nodeTypeVersion: 1 };

    const first = await insertSkippedStep(db, workspaceId, step);
    const second = await insertSkippedStep(db, workspaceId, step);

    expect(first).toMatchObject({ status: 'skipped', attempt: 1, input: null, startedAt: null });
    expect(first?.finishedAt).toBeInstanceOf(Date);
    expect(second).toBeUndefined();
    expect(await listSteps(db, workspaceId, run.id)).toHaveLength(1);
  });
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm test:integration packages/db/src/queries/engine.int.test.ts`
Expected: FAIL — `insertSkippedStep` is not exported.

- [ ] **Step 3: Add the query**

In `packages/db/src/queries/runs.ts`, after `upsertRunningStep`, add:

```typescript
export async function insertSkippedStep(
  db: Database,
  workspaceId: string,
  input: { runId: string; nodeId: string; nodeType: string; nodeTypeVersion: number },
): Promise<StepRow | undefined> {
  const [row] = await db
    .insert(steps)
    .values({
      workspaceId,
      runId: input.runId,
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      nodeTypeVersion: input.nodeTypeVersion,
      status: 'skipped',
      attempt: 1,
      finishedAt: new Date(),
    })
    .onConflictDoNothing({ target: [steps.runId, steps.nodeId] })
    .returning();
  return row;
}
```

Run: `pnpm test:integration packages/db/src/queries/engine.int.test.ts`
Expected: PASS.

- [ ] **Step 4: Write the failing step store integration test**

`apps/worker/src/steps/db-step-store.int.test.ts`:

```typescript
import { randomUUID } from 'node:crypto';
import type { WorkflowGraph } from '@wira/contracts';
import {
  createDb,
  ensureWorkspace,
  insertRun,
  insertWorkflow,
  listRunEvents,
  listSteps,
  publishDraft,
  runEvents,
  runMigrations,
  runs,
  steps,
  workflowVersions,
  workflows,
  workspaces,
} from '@wira/db';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbStepStore } from './db-step-store';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const workspaceIds: string[] = [];

const graph: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

async function newRun(): Promise<{ workspaceId: string; runId: string }> {
  const workspaceId = randomUUID();
  workspaceIds.push(workspaceId);
  await ensureWorkspace(db, { id: workspaceId, name: 'Step store test' });
  const workflow = await insertWorkflow(db, workspaceId, {
    name: 'Step store',
    draftGraph: graph,
    draftLayout: { positions: {} },
  });
  const version = await publishDraft(db, workspaceId, workflow.id, {
    graph,
    layout: { positions: {} },
  });
  const run = await insertRun(db, workspaceId, {
    workflowVersionId: version!.id,
    triggerPayload: {},
  });
  return { workspaceId, runId: run.id };
}

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  if (workspaceIds.length > 0) {
    await db.delete(runEvents).where(inArray(runEvents.workspaceId, workspaceIds));
    await db.delete(steps).where(inArray(steps.workspaceId, workspaceIds));
    await db.delete(runs).where(inArray(runs.workspaceId, workspaceIds));
    await db.delete(workflowVersions).where(inArray(workflowVersions.workspaceId, workspaceIds));
    await db.delete(workflows).where(inArray(workflows.workspaceId, workspaceIds));
    await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
  }
  await close();
});

describe('db step store', () => {
  it('finishes a step that another store instance started', async () => {
    const { workspaceId, runId } = await newRun();
    const node = { id: 'wait', type: 'delay', typeVersion: 1, parameters: {} };

    const { stepId } = await createDbStepStore(db).startStep({
      workspaceId,
      runId,
      node,
      inputs: {},
      triggerPayload: {},
    });
    await createDbStepStore(db).succeedStep({ workspaceId, runId, nodeId: 'wait', stepId }, {});

    const [step] = await listSteps(db, workspaceId, runId);
    expect(step).toMatchObject({ id: stepId, status: 'succeeded', output: {} });
    const events = await listRunEvents(db, workspaceId, runId, 0);
    expect(events.map((event) => event.type)).toEqual(['step.started', 'step.succeeded']);
    expect(events[1]?.payload).toMatchObject({ stepId, nodeId: 'wait' });
  });

  it('records a skipped node once, with one event', async () => {
    const { workspaceId, runId } = await newRun();
    const store = createDbStepStore(db);
    const node = { id: 'contact', type: 'transform', typeVersion: 1, parameters: {} };

    await store.skipStep({ workspaceId, runId, node });
    await store.skipStep({ workspaceId, runId, node });

    const stored = await listSteps(db, workspaceId, runId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ nodeId: 'contact', status: 'skipped' });
    const events = await listRunEvents(db, workspaceId, runId, 0);
    expect(events.map((event) => event.type)).toEqual(['step.skipped']);
    expect(events[0]?.payload).toMatchObject({ nodeId: 'contact', stepId: stored[0]?.id });
  });
});
```

Check `packages/db/src/index.ts` and `packages/db/src/schema/index.ts` export every name imported above (`ensureWorkspace`, the tables, `listSteps`, `listRunEvents`); they are re-exported through `export *`. `drizzle-orm` is not yet a dependency of `@wira/worker`: add it with `pnpm --filter @wira/worker add -D drizzle-orm@^0.45.3` (the same range as `packages/db`).

- [ ] **Step 5: Run it to see it fail**

Run: `pnpm test:integration apps/worker/src/steps/db-step-store.int.test.ts`
Expected: FAIL — `succeedStep` takes `(workspaceId, stepId, output)` and throws "step ... was not started" for a fresh store; `skipStep` does not exist.

- [ ] **Step 6: Change the step store interface**

In `apps/worker/src/steps/execute-step.ts`, add `SkipNodeTaskInput` to the type import from `@wira/contracts` and replace the `StepStore` interface with:

```typescript
export interface StepRef {
  workspaceId: string;
  runId: string;
  nodeId: string;
  stepId: string;
}

export interface StepStore {
  startRun(input: StartRunTaskInput): Promise<void>;
  startStep(input: RunNodeInput): Promise<{ stepId: string }>;
  succeedStep(step: StepRef, output: JsonObject): Promise<void>;
  failStep(step: StepRef, message: string): Promise<void>;
  skipStep(input: SkipNodeTaskInput): Promise<void>;
  finishRun(input: FinishRunTaskInput): Promise<void>;
}
```

In `executeStep`, right after `const { stepId } = await store.startStep(input);` add:

```typescript
  const step: StepRef = {
    workspaceId: input.workspaceId,
    runId: input.runId,
    nodeId: input.node.id,
    stepId,
  };
```

and change the two store calls to `await store.succeedStep(step, output);` and `await store.failStep(step, message);`.

- [ ] **Step 7: Rewrite the database step store**

Replace `apps/worker/src/steps/db-step-store.ts` with:

```typescript
import {
  appendRunEvent,
  finishStep,
  insertSkippedStep,
  markRunFinished,
  markRunRunning,
  upsertRunningStep,
  type Database,
} from '@wira/db';
import type { StepRef, StepStore } from './execute-step';

export function createDbStepStore(db: Database): StepStore {
  return {
    async startRun(input) {
      await markRunRunning(db, input.workspaceId, input.runId);
      const occurredAt = new Date().toISOString();
      const payload = { type: 'run.started' as const, runId: input.runId, occurredAt };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: null,
        payload,
      });
    },

    async startStep(input) {
      const step = await upsertRunningStep(db, input.workspaceId, {
        runId: input.runId,
        nodeId: input.node.id,
        nodeType: input.node.type,
        nodeTypeVersion: input.node.typeVersion,
        input: input.inputs,
      });
      const occurredAt = new Date().toISOString();
      const payload = {
        type: 'step.started' as const,
        runId: input.runId,
        occurredAt,
        stepId: step.id,
        nodeId: input.node.id,
      };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: step.id,
        payload,
      });
      return { stepId: step.id };
    },

    async succeedStep(step, output) {
      await finishStep(db, step.workspaceId, step.stepId, { status: 'succeeded', output });
      await appendStepEvent(db, step, { type: 'step.succeeded' });
    },

    async failStep(step, message) {
      await finishStep(db, step.workspaceId, step.stepId, {
        status: 'failed',
        error: { message },
      });
      await appendStepEvent(db, step, { type: 'step.failed', message });
    },

    async skipStep(input) {
      const row = await insertSkippedStep(db, input.workspaceId, {
        runId: input.runId,
        nodeId: input.node.id,
        nodeType: input.node.type,
        nodeTypeVersion: input.node.typeVersion,
      });
      if (!row) return;
      await appendStepEvent(
        db,
        { workspaceId: input.workspaceId, runId: input.runId, nodeId: input.node.id, stepId: row.id },
        { type: 'step.skipped' },
      );
    },

    async finishRun(input) {
      await markRunFinished(db, input.workspaceId, input.runId, input.outcome, input.error);
      const occurredAt = new Date().toISOString();
      const payload =
        input.outcome === 'succeeded'
          ? { type: 'run.succeeded' as const, runId: input.runId, occurredAt }
          : {
              type: 'run.failed' as const,
              runId: input.runId,
              occurredAt,
              message: input.error?.message ?? 'run failed',
            };
      await appendRunEvent(db, input.workspaceId, {
        runId: input.runId,
        stepId: null,
        payload,
      });
    },
  };
}

async function appendStepEvent(
  db: Database,
  step: StepRef,
  event:
    | { type: 'step.succeeded' }
    | { type: 'step.skipped' }
    | { type: 'step.failed'; message: string },
): Promise<void> {
  const base = {
    runId: step.runId,
    occurredAt: new Date().toISOString(),
    stepId: step.stepId,
    nodeId: step.nodeId,
  };
  await appendRunEvent(db, step.workspaceId, {
    runId: step.runId,
    stepId: step.stepId,
    payload: { ...base, ...event },
  });
}
```

If TypeScript does not accept `{ ...base, ...event }` as `Omit<RunEvent, 'seq'>` (spreading a union), build the payload with a `switch` on `event.type` that returns each object literal explicitly, as the previous version did.

- [ ] **Step 8: Update the `executeStep` test store**

In `apps/worker/src/steps/execute-step.test.ts`, replace the `StoreCall` type and `recordingStore` with:

```typescript
type StoreCall =
  | { method: 'startStep'; input: RunNodeInput }
  | { method: 'succeedStep'; workspaceId: string; stepId: string; output: JsonObject }
  | { method: 'failStep'; workspaceId: string; stepId: string; message: string };

function recordingStore(): StepStore & { calls: StoreCall[]; refs: StepRef[] } {
  const calls: StoreCall[] = [];
  const refs: StepRef[] = [];
  return {
    calls,
    refs,
    async startRun() {},
    async startStep(input) {
      calls.push({ method: 'startStep', input });
      return { stepId };
    },
    async succeedStep(step, output) {
      refs.push(step);
      calls.push({ method: 'succeedStep', workspaceId: step.workspaceId, stepId: step.stepId, output });
    },
    async failStep(step, message) {
      refs.push(step);
      calls.push({ method: 'failStep', workspaceId: step.workspaceId, stepId: step.stepId, message });
    },
    async skipStep() {},
    async finishRun() {},
  };
}
```

Import `StepRef` alongside `executeStep` and `StepStore`. In the first test, add:

```typescript
    expect(store.refs).toEqual([{ workspaceId, runId, nodeId: 'contact', stepId }]);
```

- [ ] **Step 9: Document the query**

In `packages/db/AGENTS.md`, add after the line about version rows:

```markdown
- `insertSkippedStep` records a node the engine skipped; it is idempotent through the unique `(run_id, node_id)` index and returns `undefined` when the row already exists.
```

- [ ] **Step 10: Run everything this task touches**

Run: `pnpm test apps/worker && pnpm test:integration apps/worker/src/steps/db-step-store.int.test.ts packages/db/src/queries/engine.int.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 11: Ask the user to review, then commit**

```bash
git add packages/db apps/worker pnpm-lock.yaml
git commit -m "feat: record skipped steps and finish steps across tasks"
```

---

### Task 7: Interpreter — record skips, run Delay durably

**Files:**
- Create: `apps/worker/src/steps/delay-step.ts`
- Modify: `apps/worker/src/hatchet/tasks.ts`, `apps/worker/src/main.ts`, `apps/worker/AGENTS.md`
- Test: `apps/worker/src/steps/delay-step.test.ts`

**Interfaces:**
- Consumes: `StepStore`, `StepRef` (Task 6); `NodeRegistry`, `RegisteredNode` (Task 5); `START_DELAY_TASK`, `FINISH_DELAY_TASK`, `SKIP_NODE_TASK`, `StartDelayResult`, `FinishDelayTaskInput`, `SkipNodeTaskInput`, `DelayOutput` (Task 2).
- Produces:
  - `startDelayStep(store: StepStore, registry: NodeRegistry, input: RunNodeInput): Promise<StartDelayResult>`
  - `finishDelayStep(store: StepStore, input: FinishDelayTaskInput): Promise<void>`
  - `createWorkerTasks` returns `{ interpreter, startRun, runNode, startDelay, finishDelay, skipNode, finishRun }`

- [ ] **Step 1: Write the failing delay step tests**

`apps/worker/src/steps/delay-step.test.ts`:

```typescript
import type { JsonObject, RunNodeInput } from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry } from '../nodes/registry';
import { finishDelayStep, startDelayStep } from './delay-step';
import type { StepRef, StepStore } from './execute-step';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';
const stepId = '00000000-0000-4000-8000-000000000003';

function recordingStore() {
  const calls: { method: string; step?: StepRef; output?: JsonObject; message?: string }[] = [];
  const store: StepStore = {
    async startRun() {},
    async startStep() {
      calls.push({ method: 'startStep' });
      return { stepId };
    },
    async succeedStep(step, output) {
      calls.push({ method: 'succeedStep', step, output });
    },
    async failStep(step, message) {
      calls.push({ method: 'failStep', step, message });
    },
    async skipStep() {},
    async finishRun() {},
  };
  return { store, calls };
}

function delayInput(parameters: JsonObject, type = 'delay'): RunNodeInput {
  return {
    workspaceId,
    runId,
    node: { id: 'wait', type, typeVersion: 1, parameters },
    inputs: {},
    triggerPayload: {},
  };
}

describe('startDelayStep', () => {
  it('starts the step and returns how long to sleep', async () => {
    const { store, calls } = recordingStore();

    const started = await startDelayStep(
      store,
      workerNodeRegistry,
      delayInput({ amount: 2, unit: 'minutes' }),
    );

    expect(started).toEqual({ stepId, seconds: 120 });
    expect(calls.map((call) => call.method)).toEqual(['startStep']);
  });

  it('fails the step for invalid parameters', async () => {
    const { store, calls } = recordingStore();

    await expect(
      startDelayStep(store, workerNodeRegistry, delayInput({ amount: 8, unit: 'days' })),
    ).rejects.toBeInstanceOf(PermanentNodeError);
    expect(calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
    expect(calls[1]?.step).toEqual({ workspaceId, runId, nodeId: 'wait', stepId });
  });

  it('fails the step for a node that is not a sleep node', async () => {
    const { store, calls } = recordingStore();

    await expect(
      startDelayStep(store, workerNodeRegistry, delayInput({}, 'merge')),
    ).rejects.toBeInstanceOf(PermanentNodeError);
    expect(calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });
});

describe('finishDelayStep', () => {
  it('marks the step succeeded with an empty output', async () => {
    const { store, calls } = recordingStore();

    await finishDelayStep(store, { workspaceId, runId, nodeId: 'wait', stepId });

    expect(calls).toEqual([
      {
        method: 'succeedStep',
        step: { workspaceId, runId, nodeId: 'wait', stepId },
        output: {},
      },
    ]);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm test apps/worker/src/steps/delay-step.test.ts`
Expected: FAIL — `./delay-step` not found.

- [ ] **Step 3: Implement the delay steps**

`apps/worker/src/steps/delay-step.ts`:

```typescript
import {
  DelayOutput,
  type FinishDelayTaskInput,
  type RunNodeInput,
  type StartDelayResult,
} from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';
import type { StepRef, StepStore } from './execute-step';

export async function startDelayStep(
  store: StepStore,
  registry: NodeRegistry,
  input: RunNodeInput,
): Promise<StartDelayResult> {
  const { stepId } = await store.startStep(input);
  const step: StepRef = {
    workspaceId: input.workspaceId,
    runId: input.runId,
    nodeId: input.node.id,
    stepId,
  };
  try {
    const registered = registry.get(input.node.type, input.node.typeVersion);
    if (registered?.execution !== 'sleep') {
      throw new PermanentNodeError(
        `${input.node.type}@${input.node.typeVersion} is not a node that waits`,
      );
    }
    return { stepId, seconds: registered.seconds(input.node.parameters) };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'delay failed';
    await store.failStep(step, message);
    if (error instanceof PermanentNodeError) throw error;
    throw new PermanentNodeError(message);
  }
}

export async function finishDelayStep(
  store: StepStore,
  input: FinishDelayTaskInput,
): Promise<void> {
  await store.succeedStep(input, DelayOutput.parse({}));
}
```

Run: `pnpm test apps/worker/src/steps/delay-step.test.ts`
Expected: PASS.

- [ ] **Step 4: Wire the tasks and the interpreter**

Replace `apps/worker/src/hatchet/tasks.ts` with:

```typescript
import { NonRetryableError, type HatchetClient } from '@hatchet-dev/typescript-sdk/v1';
import {
  FINISH_DELAY_TASK,
  FINISH_RUN_TASK,
  FinishDelayTaskInput,
  FinishRunTaskInput,
  INTERPRETER_TASK,
  InterpreterInput,
  RUN_NODE_TASK,
  RunNodeInput,
  SKIP_NODE_TASK,
  START_DELAY_TASK,
  START_RUN_TASK,
  SkipNodeTaskInput,
  StartRunTaskInput,
  type JsonObject,
  type NodeResult,
  type WorkflowNode,
} from '@wira/contracts';
import { executeGraph } from '@wira/core';
import type { NodeRegistry } from '../nodes/registry';
import { finishDelayStep, startDelayStep } from '../steps/delay-step';
import { executeStep, type StepStore } from '../steps/execute-step';

async function nonRetryable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw new NonRetryableError(error instanceof Error ? error.message : 'task failed');
  }
}

export function createWorkerTasks(
  hatchet: HatchetClient,
  deps: { store: StepStore; registry: NodeRegistry },
) {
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
    fn: (raw) =>
      nonRetryable(() => executeStep(deps.store, deps.registry, RunNodeInput.parse(raw))),
  });

  const startDelay = hatchet.task({
    name: START_DELAY_TASK,
    executionTimeout: '5m',
    fn: (raw) =>
      nonRetryable(() => startDelayStep(deps.store, deps.registry, RunNodeInput.parse(raw))),
  });

  const finishDelay = hatchet.task({
    name: FINISH_DELAY_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await nonRetryable(() => finishDelayStep(deps.store, FinishDelayTaskInput.parse(raw)));
      return { ok: true };
    },
  });

  const skipNode = hatchet.task({
    name: SKIP_NODE_TASK,
    executionTimeout: '5m',
    fn: async (raw) => {
      await nonRetryable(() => deps.store.skipStep(SkipNodeTaskInput.parse(raw)));
      return { ok: true };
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
    // Must cover the longest Delay (7 days); child tasks keep their own 5-minute timeouts.
    executionTimeout: '170h',
    fn: async (raw, ctx) => {
      const input = InterpreterInput.parse(raw);
      const scope = { workspaceId: input.workspaceId, runId: input.runId };
      await ctx.spawnChild(startRun, scope, { key: 'start-run' });

      const nodeInput = (node: WorkflowNode, inputs: JsonObject) => ({
        ...scope,
        node,
        inputs,
        triggerPayload: input.triggerPayload,
      });

      const runDelay = async (node: WorkflowNode, inputs: JsonObject): Promise<NodeResult> => {
        const { stepId, seconds } = await ctx.spawnChild(startDelay, nodeInput(node, inputs), {
          key: `node:${node.id}`,
        });
        await ctx.sleepFor(`${seconds}s`);
        await ctx.spawnChild(
          finishDelay,
          { ...scope, nodeId: node.id, stepId },
          { key: `delay-finish:${node.id}` },
        );
        return { output: {}, handle: null };
      };

      const result = await executeGraph(input.graph, {
        run: (node, inputs) =>
          deps.registry.get(node.type, node.typeVersion)?.execution === 'sleep'
            ? runDelay(node, inputs)
            : ctx.spawnChild(runNode, nodeInput(node, inputs), { key: `node:${node.id}` }),
        skip: async (node) => {
          await ctx.spawnChild(skipNode, { ...scope, node }, { key: `skip:${node.id}` });
        },
      });

      await ctx.spawnChild(
        finishRun,
        {
          ...scope,
          outcome: result.status,
          error:
            result.status === 'failed'
              ? {
                  message: `nodes failed: ${result.failedNodes.join(', ')}`,
                  failedNodes: result.failedNodes,
                }
              : null,
        },
        { key: 'finish-run' },
      );
      return { status: result.status };
    },
  });

  return { interpreter, startRun, runNode, startDelay, finishDelay, skipNode, finishRun };
}

export type WorkerTasks = ReturnType<typeof createWorkerTasks>;
```

The interpreter keeps the SDK's default eviction policy (15-minute TTL, eviction under slot pressure allowed), so a sleeping run releases its slot. If the compiler rejects the `startDelay` output as lacking `stepId`/`seconds`, or `runNode`'s as not a `NodeResult`, give those tasks their output types through the `hatchet.task` generics; do not cast.

- [ ] **Step 5: Register the new tasks on the worker**

In `apps/worker/src/main.ts`, change the `workflows` array to:

```typescript
  workflows: [
    tasks.interpreter,
    tasks.startRun,
    tasks.runNode,
    tasks.startDelay,
    tasks.finishDelay,
    tasks.skipNode,
    tasks.finishRun,
  ],
```

- [ ] **Step 6: Document the interpreter rules**

In `apps/worker/AGENTS.md`, add after the line about `src/hatchet/`:

```markdown
- The interpreter is the only code that waits (`ctx.sleepFor`). It does no I/O itself: database writes happen in child tasks (`run-node`, `start-delay`, `finish-delay`, `skip-node`, `start-run`, `finish-run`), each spawned with a stable key so replays never repeat them.
- A step can start and finish in different tasks (Delay), possibly on different workers, so the step store keeps no in-memory state.
```

- [ ] **Step 7: Run tests, typecheck and lint**

Run: `pnpm test apps/worker && pnpm typecheck && pnpm lint`
Expected: PASS.

- [ ] **Step 8: Ask the user to review, then commit**

```bash
git add apps/worker
git commit -m "feat(worker): record skipped nodes and run Delay as a durable sleep"
```

---

### Task 8: End to end — a branching workflow through Hatchet and Postgres

**Files:**
- Modify: `packages/e2e/src/run.int.test.ts`

**Interfaces:**
- Consumes: everything above, through the API and a spawned worker.

- [ ] **Step 1: Write the end-to-end tests**

In `packages/e2e/src/run.int.test.ts`:

Add below `fanOutJoinPayload`:

```typescript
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
```

Extend the local view types:

```typescript
interface StepView {
  nodeId: string;
  status: string;
  output: Record<string, unknown> | null;
  startedAt: string | null;
  finishedAt: string | null;
}
```

```typescript
interface RunEventView {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}
```

Change `publishAndStart` to take the graph and payload generically:

```typescript
async function publishAndStart(
  name: string,
  graph: object,
  triggerPayload: Record<string, unknown> = fanOutJoinPayload,
): Promise<string> {
```

and send `triggerPayload` instead of `fanOutJoinPayload` in its `post(.../runs)` call.

Add a helper below `waitForRun`:

```typescript
function step(run: RunView, nodeId: string): StepView | undefined {
  return run.steps.find((item) => item.nodeId === nodeId);
}
```

Add inside `describe('end-to-end runs', ...)`:

```typescript
  it('waits on the true branch and skips the false branch', async () => {
    const runId = await publishAndStart('branching-true', branching, {
      email: 'ada@example.com',
      age: 36,
    });
    const run = await waitForRun(runId);

    expect(run.status).toBe('succeeded');
    expect(step(run, 'adult')?.output).toEqual({ result: true });
    const wait = step(run, 'wait');
    expect(wait?.status).toBe('succeeded');
    expect(Date.parse(wait!.finishedAt!) - Date.parse(wait!.startedAt!)).toBeGreaterThanOrEqual(
      2_000,
    );
    expect(step(run, 'contact')?.status).toBe('skipped');
    expect(step(run, 'merge')?.status).toBe('succeeded');
    expect(step(run, 'summary')?.output).toEqual({ email: 'ada@example.com', adult: true });

    const events = (await (await fetch(`${base}/runs/${runId}/events`)).json()) as RunEventView[];
    const skipped = events.filter((event) => event.type === 'step.skipped');
    expect(skipped.map((event) => event.payload.nodeId)).toEqual(['contact']);
    expect(events.at(-1)?.type).toBe('run.succeeded');
  }, 60_000);

  it('skips the delay on the false branch', async () => {
    const runId = await publishAndStart('branching-false', branching, {
      email: 'kid@example.com',
      age: 12,
    });
    const run = await waitForRun(runId);

    expect(run.status).toBe('succeeded');
    expect(step(run, 'wait')?.status).toBe('skipped');
    expect(step(run, 'contact')?.output).toEqual({ email: 'kid@example.com' });
    expect(step(run, 'summary')?.output).toEqual({ email: 'kid@example.com', adult: false });
  }, 60_000);
```

The existing test `'fails the broken branch and skips the join'` still expects no `join` row: a node after a failure is blocked, not skipped. Rename it to `'fails the broken branch and blocks the join'`.

- [ ] **Step 2: Run the end-to-end tests**

Stop `pnpm dev` first if it is running, so only the worker under test picks up tasks with this code (ask the user to stop it; do not kill their terminal yourself).

Run: `pnpm test:integration packages/e2e/src/run.int.test.ts`
Expected: all four tests PASS.

- [ ] **Step 3: Run the full suite**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration`
Expected: all PASS.

- [ ] **Step 4: Ask the user to review, then commit**

```bash
git add packages/e2e
git commit -m "test(e2e): run a branching workflow with a delay end to end"
```

- [ ] **Step 5: Hand back**

Tell the user sub-project 2a is done, and that the Notion roadmap should note "Condition, Merge and Delay run end to end (2a)" under M2, with 2b (palette, parameter forms, validation on the canvas) next. Update Notion only after they confirm.
