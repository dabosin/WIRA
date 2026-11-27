# M2 follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the M2 follow-ups before stage 4: new nodes open their panel, step pickers and defaults only offer steps that certainly ran, Merge passes on its branch's data, a tidier panel, pointer cursors, a run list with expandable steps, and a pulsing running node.

**Architecture:** Pure logic (`alwaysRunBefore`, `carried`) goes in `packages/core` and is used by validation, the engine and the editor. The Merge change adds one field (`carried`) to the Hatchet child input and nothing else on the Hatchet side. The run list is one new read endpoint over existing tables plus one index; the editor reads it with TanStack Query and keeps polling until stage 4 adds events.

**Tech Stack:** TypeScript, Zod, Vitest, Fastify (`@fastify/type-provider-zod`), Drizzle, TanStack Query v5, React, Zustand, Tailwind v4.

**Spec:** `docs/specs/2026-10-17-m2-follow-ups-design.md`

## Global constraints

- Every task starts with a failing test, then the minimal change (superpowers:test-driven-development).
- **Do not commit on your own.** The user reviews first. Each task ends with a review gate: run the checks, summarise the diff, wait for approval, then run the listed commit command.
- Look up library APIs with Context7 before using one not already used in the repo (TanStack Query infinite queries and Drizzle were checked while planning; recheck if a signature does not compile).
- `packages/core` imports no `node:*` modules. `packages/contracts` depends only on Zod.
- Run `pnpm typecheck && pnpm lint && pnpm test` before the final review; `pnpm test:integration` needs `docker compose up -d`.
- Commit format follows `git log` (short imperative subject, no scope prefix unless the log uses one).

## Deviations from the spec

Found while planning; the spec was updated to match.

1. `alwaysRunBefore` enumerates Condition outcomes instead of using a dominator rule. The dominator rule would reject the fan-out fixture that core, db, e2e and api tests use.
2. Merge outputs `{}` for more than one carried step instead of failing, for the same reason.
3. `carried` is computed for every node with an incoming edge, not only nodes with several.
4. New issue code `pointer_may_not_run`; `invalid_pointer` keeps its meaning (not upstream at all).
5. New nodes get no seeded rows. The default step is applied when a Condition rule gets its operator and when a Transform entry is named.
6. The existing `node-pulse` keyframes already use the accent colour, so the running highlight loops them unchanged.
7. Run list: ordering and cursor use `date_trunc('milliseconds', created_at)` and the list never selects `trigger_payload`. Invalid cursor is a 400 through a new `InvalidInputError`.

## File structure

| File                                                                       | Action | Responsibility                                                   |
| -------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------- |
| `packages/core/src/engine/always-run.ts` (+ test)                          | Create | `alwaysRunBefore`                                                |
| `packages/core/src/engine/execute.ts` (+ test)                             | Modify | `carried`, `isUtility`, third `run` argument                     |
| `packages/core/src/engine/validate.ts` (+ test)                            | Modify | `pointer_may_not_run`                                            |
| `packages/core/src/parameters/fields.ts` (+ test)                          | Modify | `pointerSeed` in `initialValue` / `initialParameters`            |
| `packages/core/src/errors.ts`, `index.ts`                                  | Modify | `InvalidInputError`, export `always-run`                         |
| `packages/contracts/src/nodes/{definition,condition,delay,merge}.ts`       | Modify | `utility` flag, `MergeOutput`                                    |
| `packages/contracts/src/runs/tasks.ts` (+ test)                            | Modify | `RunNodeInput.carried`                                           |
| `packages/contracts/src/api/runs.ts` (+ test)                              | Modify | `RunListQuery`, `RunSummary`, `RunSummaryPage`                   |
| `apps/worker/src/nodes/{types,merge}.ts`, `steps/execute-step.ts`          | Modify | `ctx.carried`, Merge output                                      |
| `apps/worker/src/hatchet/tasks.ts`                                         | Modify | pass `carried`, `isUtility`                                      |
| `packages/db/src/schema/runs.ts`, `drizzle/0003_*`                         | Modify | index on `workflow_version_id`                                   |
| `packages/db/src/queries/runs.ts` (+ int test)                             | Modify | `listRunsForWorkflow`                                            |
| `apps/api/src/modules/runs/{cursor,repo,service,routes}.ts`, `errors.ts`   | Modify | list route, cursor, 400                                          |
| `apps/web/.../model/steps.ts` (+ test)                                     | Create | `pickableSteps`, `defaultStep` (replaces `ancestors.ts`)         |
| `apps/web/.../model/{issues,node-specs}.ts`                                | Modify | new issue code, `isUtilityNode`                                  |
| `apps/web/.../details/parameters/*`                                        | Modify | step picker, default seeding                                     |
| `apps/web/.../details/node-details-panel.tsx`                              | Modify | layout                                                           |
| `apps/web/.../store/editor-store.ts`, `use-palette-visible.ts`, new hook   | Modify | select on add, runs panel, run watching                          |
| `apps/web/.../editor/runs/*`, `run-watcher.tsx`                            | Create | Runs panel, formatting, watcher                                  |
| `apps/web/.../repository/*`, `src/test/fake-workflow-repository.ts`        | Modify | `listRuns`                                                       |
| `apps/web/src/index.css`, `canvas/{canvas.css,workflow-node.tsx}`          | Modify | pointer cursor, running overlay                                  |
| `docs/…`, `AGENTS.md` files                                                | Modify | notes                                                            |

Run web tests with `pnpm --filter @wira/web test -- <pattern>` (adjust the filter to the package name in `apps/web/package.json`).

---

## Task 1: `alwaysRunBefore` (core)

**Files:** Create `packages/core/src/engine/always-run.ts`, `always-run.test.ts`; modify `packages/core/src/index.ts`.

**Interfaces:**

```ts
export const MAX_ASSIGNMENTS = 1024;
export function alwaysRunBefore(graph: WorkflowGraph, nodeId: string, limit?: number): string[];
```

Returns ids in `graph.nodes` order. `limit` exists so tests can force the fallback.

- [ ] **Step 1: Write the failing tests**

```ts
// packages/core/src/engine/always-run.test.ts
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { alwaysRunBefore } from './always-run';
import { fanOutJoin } from './fixtures';

function node(id: string, type = 'transform'): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

function edge(source: string, target: string, sourceHandle?: string): WorkflowEdge {
  return {
    id: `${source}${sourceHandle ? `:${sourceHandle}` : ''}->${target}`,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
  };
}

function graph(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowGraph {
  return { formatVersion: 1, nodes, edges };
}

/** trigger → check → (true: wait | false: a) → merge → b */
const diamond = graph(
  [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('wait', 'delay'),
    node('a'),
    node('merge', 'merge'),
    node('b'),
  ],
  [
    edge('trigger', 'check'),
    edge('check', 'wait', 'true'),
    edge('check', 'a', 'false'),
    edge('wait', 'merge'),
    edge('a', 'merge'),
    edge('merge', 'b'),
  ],
);

describe('alwaysRunBefore', () => {
  it('lists every earlier node of a chain', () => {
    const chain = graph(
      [node('trigger', 'manual-trigger'), node('first'), node('second')],
      [edge('trigger', 'first'), edge('first', 'second')],
    );
    expect(alwaysRunBefore(chain, 'second')).toEqual(['trigger', 'first']);
    expect(alwaysRunBefore(chain, 'trigger')).toEqual([]);
  });

  it('excludes the branches of a Condition but keeps the Condition and the Merge', () => {
    expect(alwaysRunBefore(diamond, 'wait')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'a')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'merge')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'b')).toEqual(['trigger', 'check', 'merge']);
  });

  it('keeps parallel branches that no Condition separates', () => {
    expect(alwaysRunBefore(fanOutJoin, 'join')).toEqual(['trigger', 'name', 'contact', 'merge']);
    expect(alwaysRunBefore(fanOutJoin, 'merge')).toEqual(['trigger', 'name', 'contact']);
  });

  it('drops a step that only one outcome of a Condition reaches', () => {
    const skippable = graph(
      [node('trigger', 'manual-trigger'), node('check', 'condition'), node('a'), node('merge', 'merge')],
      [
        edge('trigger', 'check'),
        edge('check', 'a', 'true'),
        edge('a', 'merge'),
        edge('trigger', 'merge'),
      ],
    );
    expect(alwaysRunBefore(skippable, 'merge')).toEqual(['trigger', 'check']);
  });

  it('handles nested Conditions', () => {
    const nested = graph(
      [
        node('trigger', 'manual-trigger'),
        node('c1', 'condition'),
        node('c2', 'condition'),
        node('x'),
        node('y'),
        node('z'),
        node('m', 'merge'),
      ],
      [
        edge('trigger', 'c1'),
        edge('c1', 'c2', 'true'),
        edge('c1', 'x', 'false'),
        edge('c2', 'y', 'true'),
        edge('c2', 'z', 'false'),
        edge('y', 'm'),
        edge('z', 'm'),
        edge('x', 'm'),
      ],
    );
    expect(alwaysRunBefore(nested, 'm')).toEqual(['trigger', 'c1']);
    expect(alwaysRunBefore(nested, 'y')).toEqual(['trigger', 'c1', 'c2']);
  });

  it('falls back to the nodes on every path above the combination limit', () => {
    expect(alwaysRunBefore(diamond, 'b', 0)).toEqual(['trigger', 'check', 'merge']);
    // Stricter than the exact answer: `name` and `contact` are parallel, not on every path.
    expect(alwaysRunBefore(fanOutJoin, 'join', 0)).toEqual(['trigger', 'merge']);
  });

  it('returns nothing for an unknown node or one nothing reaches', () => {
    expect(alwaysRunBefore(diamond, 'ghost')).toEqual([]);
    const loop = graph([node('a'), node('b')], [edge('a', 'b'), edge('b', 'a')]);
    expect(alwaysRunBefore(loop, 'b')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `pnpm --filter @wira/core test -- always-run`
Expected: FAIL, `Cannot find module './always-run'`.

- [ ] **Step 3: Implement**

```ts
// packages/core/src/engine/always-run.ts
import type { WorkflowEdge, WorkflowGraph } from '@wira/contracts';

/** Above this many outcome combinations the exact answer is replaced by a stricter, cheaper one. */
export const MAX_ASSIGNMENTS = 1024;

/** The outcome of a branching node that matches none of its connected handles. */
const OTHER = '\u0000other';

const handleOf = (edge: WorkflowEdge): string | null => edge.sourceHandle ?? null;

/**
 * The upstream nodes that have run whenever `nodeId` runs, whatever way each Condition goes.
 * Only branching nodes (a node with an outgoing named handle) can skip a step, so every combination
 * of their outcomes is tried. Ids come back in `graph.nodes` order.
 */
export function alwaysRunBefore(
  graph: WorkflowGraph,
  nodeId: string,
  limit: number = MAX_ASSIGNMENTS,
): string[] {
  const outgoing = new Map<string, WorkflowEdge[]>();
  const incoming = new Map<string, WorkflowEdge[]>();
  for (const node of graph.nodes) {
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!incoming.has(edge.source) || !incoming.has(edge.target)) continue;
    outgoing.get(edge.source)?.push(edge);
    incoming.get(edge.target)?.push(edge);
  }
  if (!incoming.has(nodeId)) return [];

  const roots = graph.nodes
    .filter((node) => (incoming.get(node.id) ?? []).length === 0)
    .map((node) => node.id);

  /** Nodes reached from the roots over the edges `active` accepts, never entering `blocked`. */
  function reach(active: (edge: WorkflowEdge) => boolean, blocked?: string): Set<string> {
    const seen = new Set(roots.filter((id) => id !== blocked));
    const queue = [...seen];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      for (const edge of outgoing.get(next) ?? []) {
        if (edge.target === blocked || seen.has(edge.target) || !active(edge)) continue;
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
    return seen;
  }

  if (!reach(() => true).has(nodeId)) return [];

  const ancestors = new Set<string>();
  const stack = (incoming.get(nodeId) ?? []).map((edge) => edge.source);
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (next === nodeId || ancestors.has(next)) continue;
    ancestors.add(next);
    for (const edge of incoming.get(next) ?? []) stack.push(edge.source);
  }
  const inOrder = (ids: Set<string>) =>
    graph.nodes.map((node) => node.id).filter((id) => ids.has(id));

  const branching = inOrder(ancestors).filter((id) =>
    (outgoing.get(id) ?? []).some((edge) => handleOf(edge) !== null),
  );
  const outcomes = branching.map((id) => [
    ...new Set(
      (outgoing.get(id) ?? [])
        .map(handleOf)
        .filter((handle): handle is string => handle !== null),
    ),
    OTHER,
  ]);

  let combinations = 1;
  for (const options of outcomes) {
    combinations *= options.length;
    if (combinations > limit) break;
  }
  if (combinations > limit) {
    // Stricter than the exact answer: the ancestors that lie on every path to the node.
    return inOrder(ancestors).filter((candidate) => !reach(() => true, candidate).has(nodeId));
  }

  const chosen = outcomes.map(() => 0);
  let certain = new Set(ancestors);
  let nodeRan = false;
  for (let step = 0; step < combinations; step += 1) {
    const picked = new Map(
      branching.map((id, index) => [id, outcomes[index]?.[chosen[index] ?? 0] ?? OTHER]),
    );
    const ran = reach((edge) => {
      const outcome = picked.get(edge.source);
      return outcome === undefined || handleOf(edge) === outcome;
    });
    if (ran.has(nodeId)) {
      nodeRan = true;
      certain = new Set([...certain].filter((id) => ran.has(id)));
    }
    for (let index = 0; index < chosen.length; index += 1) {
      chosen[index] = (chosen[index] ?? 0) + 1;
      if ((chosen[index] ?? 0) < (outcomes[index]?.length ?? 1)) break;
      chosen[index] = 0;
    }
  }
  return nodeRan ? inOrder(certain) : [];
}
```

Add `export * from './engine/always-run';` to `packages/core/src/index.ts`, in alphabetical position before `./engine/condition`.

- [ ] **Step 4: Run to see it pass**

Run: `pnpm --filter @wira/core test -- always-run && pnpm --filter @wira/core typecheck`
Expected: PASS.

- [ ] **Step 5: Review gate.** Show the diff, wait for approval, then:
  `git add packages/core && git commit -m "Add alwaysRunBefore to core"`

---

## Task 2: Contracts and engine: `utility`, `carried`, Merge output

**Files:** modify `packages/contracts/src/nodes/{definition,condition,delay,merge}.ts`, `nodes/merge.test.ts`, `runs/tasks.ts`, `runs/tasks.test.ts`; modify `packages/core/src/engine/execute.ts`, `execute.test.ts`.

**Interfaces:**

```ts
// contracts
interface NodeDefinition { /* … */ utility?: boolean }
const MergeOutput: z.ZodType<JsonObject>
type RunNodeInput = { /* … */ carried: string[] } // input default []

// core
interface NodeRunContext { carried: string[] }
interface GraphCallbacks {
  run(node: WorkflowNode, inputs: JsonObject, context: NodeRunContext): Promise<NodeResult>;
  skip(node: WorkflowNode): Promise<void>;
  isUtility?(node: WorkflowNode): boolean;
}
```

- [ ] **Step 1: Failing tests**

`packages/contracts/src/runs/tasks.test.ts`, inside `describe('task contracts', …)`:

```ts
it('defaults the carried steps of a run-node input to none', () => {
  const input = {
    ...ids,
    node: { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} },
    inputs: {},
    triggerPayload: {},
  };
  expect(RunNodeInput.parse(input).carried).toEqual([]);
  expect(RunNodeInput.parse({ ...input, carried: ['a'] }).carried).toEqual(['a']);
});
```

`packages/contracts/src/nodes/merge.test.ts`: replace the assertion that a non-empty output is rejected with:

```ts
it('accepts any JSON object as output', () => {
  expect(MergeOutput.safeParse({}).success).toBe(true);
  expect(MergeOutput.safeParse({ email: 'ada@example.com' }).success).toBe(true);
  expect(MergeOutput.safeParse([]).success).toBe(false);
});
```

(Open the file first and keep its other tests; only the strict-`{}` output test changes.)

`packages/core/src/engine/execute.test.ts`: add after `recorder`:

```ts
function carriedRecorder(handles: Record<string, string> = {}, utility: string[] = []) {
  const carried: Record<string, string[]> = {};
  const callbacks: GraphCallbacks = {
    async run(item, _inputs, context): Promise<NodeResult> {
      carried[item.id] = context.carried;
      return { output: { from: item.id }, handle: handles[item.id] ?? null };
    },
    async skip() {},
    isUtility: (item) => utility.includes(item.id),
  };
  return { callbacks, carried };
}
```

and tests in `describe('executeGraph', …)`:

```ts
describe('carried steps', () => {
  it('carries the step of the branch that ran into a Merge', async () => {
    const taken = carriedRecorder({ check: 'true' });
    await executeGraph(branching, taken.callbacks);
    expect(taken.carried.merge).toEqual(['yes']);

    const other = carriedRecorder({ check: 'false' });
    await executeGraph(branching, other.callbacks);
    expect(other.carried.merge).toEqual(['no']);
  });

  it('looks through a utility step and stops at a Condition', async () => {
    const run = carriedRecorder({ check: 'true' }, ['yes']);
    await executeGraph(branching, run.callbacks);
    expect(run.carried.merge).toEqual([]);
  });

  it('carries nothing when a Condition is wired straight to the Merge', async () => {
    const direct: WorkflowGraph = {
      formatVersion: 1,
      nodes: [node('trigger', 'manual-trigger'), node('check', 'condition'), node('other'), node('merge', 'merge')],
      edges: [
        { id: 'e1', source: 'trigger', target: 'check' },
        { id: 'e2', source: 'check', sourceHandle: 'true', target: 'merge' },
        { id: 'e3', source: 'check', sourceHandle: 'false', target: 'other' },
        { id: 'e4', source: 'other', target: 'merge' },
      ],
    };
    const run = carriedRecorder({ check: 'true' });
    await executeGraph(direct, run.callbacks);
    expect(run.carried.merge).toEqual([]);
  });

  it('carries every active branch of a parallel fan-out', async () => {
    const run = carriedRecorder();
    await executeGraph(fanOutJoin, run.callbacks);
    expect(run.carried.merge).toEqual(['name', 'contact']);
    expect(run.carried.join).toEqual(['merge']);
    expect(run.carried.trigger).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @wira/contracts test && pnpm --filter @wira/core test -- execute`
Expected: FAIL (`carried` undefined, `MergeOutput` rejects `{ email }`).

- [ ] **Step 3: Implement contracts**

`definition.ts`, in `NodeDefinition` after `output`:

```ts
  /**
   * Nothing a later step should read: the editor skips it when picking a default step and the engine
   * looks through it when a Merge works out which branch ran. Condition and Delay.
   */
  utility?: boolean;
```

`condition.ts` and `delay.ts`: add `utility: true,` to the exported definition objects. `merge.ts`:

```ts
import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const MergeParameters = z.object({}).strict();
/** The output of the step that ran on the branch, or `{}` when there is none. */
export const MergeOutput = JsonObject;
```

(keep the rest of the file). `tasks.ts`, in `RunNodeInput` add `carried: z.array(z.string()).default([]),`.

- [ ] **Step 4: Implement the engine**

In `execute.ts`:

```ts
export interface NodeRunContext {
  /** The steps whose output a Merge passes on: one per active branch (see `carriedBy`). */
  carried: string[];
}

export interface GraphCallbacks {
  run(node: WorkflowNode, inputs: JsonObject, context: NodeRunContext): Promise<NodeResult>;
  skip(node: WorkflowNode): Promise<void>;
  /** Nodes that hold nothing a later step should read (Condition, Delay). Default: none. */
  isUtility?(node: WorkflowNode): boolean;
}
```

Inside `executeGraph`, after `ancestorOutputs`:

```ts
  /** Walks back from every active edge into `nodeId` to the step whose output the branch ends with. */
  function carriedBy(nodeId: string): string[] {
    const carried: string[] = [];
    for (const edge of incoming.get(nodeId) ?? []) {
      if (!isActive(edge)) continue;
      let current: string | undefined = edge.source;
      const seen = new Set<string>();
      while (current !== undefined && !seen.has(current)) {
        seen.add(current);
        const result = results.get(current);
        const step = nodes.get(current);
        if (!result || !step || result.handle !== null) break;
        if (!callbacks.isUtility?.(step)) {
          if (!carried.includes(current)) carried.push(current);
          break;
        }
        current = (incoming.get(current) ?? []).find(isActive)?.source;
      }
    }
    return carried;
  }
```

and change the call to `callbacks.run(node, ancestorOutputs(nodeId), { carried: carriedBy(nodeId) })`.

- [ ] **Step 5: Run**

Run: `pnpm --filter @wira/contracts test && pnpm --filter @wira/core test && pnpm --filter @wira/contracts typecheck && pnpm --filter @wira/core typecheck`
Expected: PASS. If other packages' typecheck now fails on `RunNodeInput` literals, that is Task 3.

- [ ] **Step 6: Review gate.** Commit: `git add packages/contracts packages/core && git commit -m "Add utility nodes and carried steps to the contracts and engine"`

---

## Task 3: Worker: Merge output and wiring

**Files:** modify `apps/worker/src/nodes/{types,merge}.ts`, `nodes/merge.test.ts`, `nodes/condition.test.ts`, `steps/execute-step.ts`, `steps/execute-step.test.ts`, `steps/delay-step.test.ts`, `steps/db-step-store.int.test.ts`, `hatchet/tasks.ts`.

- [ ] **Step 1: Failing tests**

`merge.test.ts` (also add `carried: []` to its `ctx`):

```ts
describe('merge', () => {
  const inputs = { a: { x: 1 }, b: { y: 2 } };

  it('outputs the carried step on the unnamed handle', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['b'] })).toEqual({
      output: { y: 2 },
      handle: null,
    });
  });

  it('outputs an empty object when nothing is carried', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: [] })).toEqual({ output: {}, handle: null });
  });

  it('outputs an empty object when parallel branches are carried', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['a', 'b'] })).toEqual({
      output: {},
      handle: null,
    });
  });

  it('outputs an empty object when the carried step has no stored output', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['gone'] })).toEqual({
      output: {},
      handle: null,
    });
  });
});
```

`execute-step.test.ts`: add `carried: []` to `nodeInput()`, and a test:

```ts
it('gives the node the steps carried into it', async () => {
  const store = recordingStore();
  const result = await executeStep(
    store,
    workerNodeRegistry,
    nodeInput({
      node: { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} },
      inputs: { contact: { email: 'ada@example.com' } },
      carried: ['contact'],
    }),
  );
  expect(result).toEqual({ output: { email: 'ada@example.com' }, handle: null });
});
```

Add `carried: []` to the `NodeContext` in `condition.test.ts`, to `delayInput()` in `delay-step.test.ts` and to the two `startStep({...})` literals in `db-step-store.int.test.ts`.

- [ ] **Step 2: Run to see failures**

Run: `pnpm --filter @wira/worker typecheck` (expect errors for `carried`) and `pnpm --filter @wira/worker test -- merge`.

- [ ] **Step 3: Implement**

`nodes/types.ts` add to `NodeContext`:

```ts
  /** Steps whose output the engine passes on; only Merge reads it. */
  carried: string[];
```

`nodes/merge.ts`:

```ts
import { isRecord } from '@wira/core';
import type { NodeImplementation } from './types';

/** Passes on the output of the step that ended the branch that ran. Parallel branches pass on nothing. */
export const merge: NodeImplementation = async (_parameters, inputs, ctx) => {
  const [only, ...rest] = ctx.carried;
  const value = only !== undefined && rest.length === 0 ? inputs[only] : undefined;
  return { output: isRecord(value) ? value : {}, handle: null };
};
```

(If `isRecord` is not exported from `@wira/core`, it is: `fields.ts` exports it. Its type guard returns `Record<string, unknown>`; cast with `as JsonObject` if the compiler asks.)

`steps/execute-step.ts`, in the `implementation` call context add `carried: input.carried,`.

`hatchet/tasks.ts`:

```ts
const nodeInput = (node: WorkflowNode, inputs: JsonObject, carried: string[]) => ({
  ...scope, node, inputs, carried, triggerPayload: input.triggerPayload,
});
const runDelay = async (node: WorkflowNode, inputs: JsonObject, carried: string[]) => { … nodeInput(node, inputs, carried) … };

const result = await executeGraph(input.graph, {
  run: (node, inputs, { carried }) =>
    deps.registry.get(node.type, node.typeVersion)?.execution === 'sleep'
      ? runDelay(node, inputs, carried)
      : ctx.spawnChild(runNode, nodeInput(node, inputs, carried), { key: `node:${node.id}` })
          .then((result) => parseChild(NodeResult, result, node)),
  skip: …unchanged,
  isUtility: (node) => deps.registry.get(node.type, node.typeVersion)?.definition.utility === true,
});
```

- [ ] **Step 4: Run**

Run: `pnpm --filter @wira/worker typecheck && pnpm --filter @wira/worker test`
Expected: PASS. Then `pnpm test:integration` (docker up) to confirm `db-step-store` and the e2e fan-out still pass.

- [ ] **Step 5: Review gate.** Commit: `git add apps/worker && git commit -m "Merge passes on the branch that ran"`

---

## Task 4: Validation: `pointer_may_not_run`

**Files:** modify `packages/core/src/engine/validate.ts`, `validate.test.ts`; `apps/web/.../model/issues.ts`, `issues.test.ts`.

- [ ] **Step 1: Failing tests** in `validate.test.ts`, inside `describe('invalid_pointer', …)` (rename the describe to `'pointers'`):

```ts
it('rejects a pointer at a branch step after the Merge, but not inside the branch', () => {
  const branchStep = transformReading('left', '/check/x');
  const edges = [
    { id: 'e1', source: 'trigger', target: 'check' },
    { id: 'e2', source: 'check', sourceHandle: 'true', target: 'left' },
    { id: 'e3', source: 'check', sourceHandle: 'false', target: 'wait' },
    { id: 'e4', source: 'left', target: 'merge' },
    { id: 'e5', source: 'wait', target: 'merge' },
    { id: 'e6', source: 'merge', target: 'after' },
  ];
  const after = (pointer: string) => transformReading('after', pointer);
  const inside = transformReading('inner', '/left/x');

  expect(
    issuesFor({ nodes: [trigger, condition, branchStep, delay, merge, after('/left/x')], edges }),
  ).toEqual([
    expect.objectContaining({ code: 'pointer_may_not_run', nodeId: 'after', path: ['fields', 'a'] }),
  ]);
  expect(
    codes({ nodes: [trigger, condition, branchStep, delay, merge, after('/merge/x')], edges }),
  ).toEqual([]);
  expect(
    codes({
      nodes: [trigger, condition, branchStep, delay, merge, inside, after('/check/x')],
      edges: [...edges, { id: 'e7', source: 'left', target: 'inner' }],
    }),
  ).toEqual([]);
});

it('accepts pointers at parallel branches that no Condition separates', () => {
  const join = transformReading('join', '/name/first');
  expect(
    codes({
      nodes: [trigger, name, { ...name, id: 'contact' }, merge, join],
      edges: [
        { id: 'e1', source: 'trigger', target: 'name' },
        { id: 'e2', source: 'trigger', target: 'contact' },
        { id: 'e3', source: 'name', target: 'merge' },
        { id: 'e4', source: 'contact', target: 'merge' },
        { id: 'e5', source: 'merge', target: 'join' },
      ],
    }),
  ).toEqual([]);
});
```

(Inside the first test the `inside` node reads `/left/x`; `left`'s own parameters read `/check/x`, both always run before their node. Adjust the transform parameters if `transformReading` builds a different shape; it builds `{ fields: { a: pointer } }`.)

`issues.test.ts`: add

```ts
it('treats pointer_may_not_run as an error on the field', () => {
  expect(severityOf('pointer_may_not_run')).toBe('error');
  expect(isParameterIssue({ code: 'pointer_may_not_run', message: '' })).toBe(true);
  expect(fieldMessage({ code: 'pointer_may_not_run', message: '' })).toBe(
    'Points at a step that may not have run',
  );
});
```

(import `severityOf`, `isParameterIssue`, `fieldMessage` if not yet imported there.)

- [ ] **Step 2: Run to see failures**

Run: `pnpm --filter @wira/core test -- validate` and the web `issues` test.

- [ ] **Step 3: Implement**

`validate.ts`: import `alwaysRunBefore` from `./always-run`; in the node loop replace the pointer check:

```ts
const upstream = ancestorsOf(node.id);
const certain = new Set(alwaysRunBefore(graph, node.id));
for (const { path, pointer } of collectPointers(fieldsOf(definition), node.parameters)) {
  const target = firstSegment(pointer);
  if (!upstream.has(target)) {
    issues.push({
      code: 'invalid_pointer',
      message: `${node.id}: ${pointer} does not point at an upstream node`,
      nodeId: node.id,
      path,
    });
  } else if (!certain.has(target)) {
    issues.push({
      code: 'pointer_may_not_run',
      message: `${node.id}: ${pointer} points at a step that may not have run`,
      nodeId: node.id,
      path,
    });
  }
}
```

`issues.ts`: add `'pointer_may_not_run'` to `PARAMETER_CODES`; in `fieldMessage`:

```ts
if (issue.code === 'pointer_may_not_run') return 'Points at a step that may not have run';
```

and in `describeIssue`:

```ts
case 'pointer_may_not_run':
  return `${where} points at a step that may not have run`;
```

- [ ] **Step 4: Run all graph users**

Run: `pnpm --filter @wira/core test && pnpm --filter @wira/web test -- issues && pnpm --filter @wira/api test`
Expected: PASS (the api tests use the fan-out fixture, which must still validate).

- [ ] **Step 5: Review gate.** Commit: `git add packages/core apps/web && git commit -m "Reject pointers at steps that may not have run"`

---

## Task 5: Step picker and default step (core seed + web)

**Files:** modify `packages/core/src/parameters/fields.ts`, its test; create `apps/web/src/features/workflows/editor/model/steps.ts`, `steps.test.ts`; delete `ancestors.ts`, `ancestors.test.ts`; modify `model/node-specs.ts`, `details/parameters/{parameter-context.ts,parameter-form.tsx,inputs.tsx,fields.tsx}`, `details/node-details-panel.test.tsx`.

**Interfaces:**

```ts
// core
export function initialValue(field: ParameterField, pointerSeed?: string): JsonValue | undefined;
export function initialParameters(field: ParameterField, pointerSeed?: string): JsonObject;

// web model
export interface StepOption { id: string; label: string }
export function pickableSteps(document: EditorDocument, nodeId: string): StepOption[];
export function defaultStep(document: EditorDocument, nodeId: string): string | undefined;
export function isUtilityNode(node: WorkflowNode): boolean; // node-specs.ts

// ParameterContextValue: `ancestors` becomes `steps: StepOption[]`, plus `defaultPointer: string | undefined`
```

- [ ] **Step 1: Failing tests**

Core, in the existing `fields.test.ts`, inside `describe('initialParameters', …)`:

```ts
it('seeds a pointer field with the given pointer and leaves other kinds alone', () => {
  expect(initialValue({ kind: 'pointer' })).toBeUndefined();
  expect(initialValue({ kind: 'pointer' }, '/trigger')).toBe('/trigger');
  expect(initialValue({ kind: 'string' }, '/trigger')).toBeUndefined();
});

it('seeds required pointer properties of an object, not containers', () => {
  const field: ParameterField = {
    kind: 'object',
    properties: [
      { key: 'source', required: true, field: { kind: 'pointer' } },
      { key: 'maybe', required: false, field: { kind: 'pointer' } },
    ],
  };
  expect(initialParameters(field, '/trigger')).toEqual({ source: '/trigger' });
  expect(initialParameters(fieldsOf(transformDefinition), '/trigger')).toEqual({ fields: {} });
  expect(initialParameters(fieldsOf(conditionDefinition), '/trigger')).toEqual(
    initialParameters(fieldsOf(conditionDefinition)),
  );
});
```

Web `steps.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { defaultStep, pickableSteps } from './steps';
import { doc, edge, node } from './test-fixtures';

const diamond = doc(
  [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('wait', 'delay'),
    { ...node('a', 'transform'), name: 'Transform A' },
    node('merge', 'merge'),
    node('b', 'transform'),
  ],
  [
    edge('trigger', 'check'),
    edge('check', 'wait', 'true'),
    edge('check', 'a', 'false'),
    edge('wait', 'merge'),
    edge('a', 'merge'),
    edge('merge', 'b'),
  ],
);

describe('pickableSteps', () => {
  it('lists the steps that always run before the node, left to right, with labels', () => {
    expect(pickableSteps(diamond, 'b')).toEqual([
      { id: 'trigger', label: 'Manual trigger' },
      { id: 'check', label: 'Condition' },
      { id: 'merge', label: 'Merge' },
    ]);
    expect(pickableSteps(diamond, 'trigger')).toEqual([]);
  });
});

describe('defaultStep', () => {
  it('skips utility nodes and starts at the trigger', () => {
    expect(defaultStep(diamond, 'a')).toBe('trigger');
    expect(defaultStep(diamond, 'wait')).toBe('trigger');
  });

  it('takes a Merge as the step', () => {
    expect(defaultStep(diamond, 'b')).toBe('merge');
  });

  it('has no default without a parent', () => {
    expect(defaultStep(diamond, 'trigger')).toBeUndefined();
    expect(defaultStep(doc([node('lone', 'transform')]), 'lone')).toBeUndefined();
  });

  it('walks through a chain of utility nodes', () => {
    const chain = doc(
      [node('trigger', 'manual-trigger'), node('w1', 'delay'), node('w2', 'delay'), node('t', 'transform')],
      [edge('trigger', 'w1'), edge('w1', 'w2'), edge('w2', 't')],
    );
    expect(defaultStep(chain, 't')).toBe('trigger');
  });
});
```

In `node-details-panel.test.tsx`, add to the pointer tests (reuse `change`, `renderPanel`):

```ts
it('offers only steps that always run before the node', () => {
  renderPanel(
    doc(
      [
        node('trigger', 'manual-trigger'),
        node('check', 'condition'),
        { ...node('a', 'transform'), name: 'Transform A' },
        node('wait', 'delay'),
        node('merge', 'merge'),
        { ...node('pick', 'transform'), parameters: { fields: { email: '/trigger/email' } } },
      ],
      [
        edge('trigger', 'check'),
        edge('check', 'a', 'true'),
        edge('check', 'wait', 'false'),
        edge('a', 'merge'),
        edge('wait', 'merge'),
        edge('merge', 'pick'),
      ],
    ),
    'pick',
  );
  const options = within(screen.getByLabelText('email value')).getAllByRole('option');
  expect(options.map((option) => option.textContent)).toEqual(['Manual trigger', 'Condition', 'Merge']);
});

it('starts a new Transform entry at the default step once it is named', () => {
  const { getStore } = renderPanel(
    doc(
      [node('trigger', 'manual-trigger'), { ...node('pick', 'transform'), parameters: { fields: {} } }],
      [edge('trigger', 'pick')],
    ),
    'pick',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
  change('Fields name 1', 'email');
  expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('trigger');
  apply();
  expect(getStore().getState().document.graph.nodes.find((item) => item.id === 'pick')?.parameters).toEqual({
    fields: { email: '/trigger' },
  });
});

it('starts a new Condition rule at the default step once it has an operator', () => {
  renderPanel(
    doc(
      [node('trigger', 'manual-trigger'), node('check', 'condition')],
      [edge('trigger', 'check')],
    ),
    'check',
  );
  fireEvent.click(screen.getByRole('button', { name: /Add rule/ }));
  change('Operator', 'exists');
  expect((screen.getByLabelText('Field') as HTMLSelectElement).value).toBe('trigger');
});
```

(Use the label texts the existing Condition tests use for the operator and field selects; grep `Operator` in the test file and copy.) Import `within`, `node`, `edge` where missing.

- [ ] **Step 2: Run to see failures.** `pnpm --filter @wira/core test -- fields` and the web `steps` and panel tests.

- [ ] **Step 3: Core**

```ts
export function initialValue(field: ParameterField, pointerSeed?: string): JsonValue | undefined {
  if (field.default !== undefined) return field.default;
  switch (field.kind) {
    case 'pointer':
      return pointerSeed;
    case 'object':
      return initialParameters(field, pointerSeed);
    case 'union':
    case 'map':
      return {};
    case 'array':
      return [];
    default:
      return undefined;
  }
}

export function initialParameters(field: ParameterField, pointerSeed?: string): JsonObject {
  const result: JsonObject = {};
  if (field.kind !== 'object') return result;
  for (const property of field.properties) {
    const value = property.required
      ? initialValue(property.field, pointerSeed)
      : property.field.default;
    if (value !== undefined) result[property.key] = value;
  }
  return result;
}
```

- [ ] **Step 4: Web model**

`node-specs.ts`, append:

```ts
export function isUtilityNode(node: WorkflowNode): boolean {
  return findDefinition(node.type, node.typeVersion)?.utility === true;
}
```

`steps.ts`:

```ts
import { alwaysRunBefore } from '@wira/core';
import { isUtilityNode, nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export interface StepOption {
  id: string;
  label: string;
}

/** The steps a pointer in `nodeId` may name: those that have run whenever it runs, left to right. */
export function pickableSteps(document: EditorDocument, nodeId: string): StepOption[] {
  const certain = new Set(alwaysRunBefore(document.graph, nodeId));
  const x = (id: string) => document.positions[id]?.x ?? 0;
  const y = (id: string) => document.positions[id]?.y ?? 0;
  return document.graph.nodes
    .filter((item) => certain.has(item.id))
    .sort((a, b) => x(a.id) - x(b.id) || y(a.id) - y(b.id))
    .map((item) => ({ id: item.id, label: nodeLabel(item) }));
}

/** The nearest earlier step that is not a utility node, found along single-parent edges. */
export function defaultStep(document: EditorDocument, nodeId: string): string | undefined {
  const pickable = new Set(pickableSteps(document, nodeId).map((step) => step.id));
  const seen = new Set([nodeId]);
  let current = nodeId;
  for (;;) {
    const parents = document.graph.edges.filter((item) => item.target === current);
    const parentId = parents.length === 1 ? parents[0]?.source : undefined;
    if (parentId === undefined || seen.has(parentId)) return undefined;
    seen.add(parentId);
    const parent = document.graph.nodes.find((item) => item.id === parentId);
    if (!parent) return undefined;
    if (!isUtilityNode(parent)) return pickable.has(parentId) ? parentId : undefined;
    current = parentId;
  }
}
```

Delete `ancestors.ts` and `ancestors.test.ts` (`git rm`).

- [ ] **Step 5: Web wiring**

`parameter-context.ts`: replace `import type { AncestorOption } …` with `import type { StepOption } from '../../model/steps';`; replace the `ancestors` member with

```ts
  /** Steps that have run whenever this node runs: what a pointer may refer to. */
  steps: StepOption[];
  /** `/<stepId>` of the nearest earlier step; what a new pointer field starts with. */
  defaultPointer: string | undefined;
```

`parameter-form.tsx`: replace the `ancestors` memo with

```ts
const steps = useMemo(() => pickableSteps(document, node.id), [document, node.id]);
const defaultPointer = useMemo(() => {
  const step = defaultStep(document, node.id);
  return step === undefined ? undefined : `/${step}`;
}, [document, node.id]);
```

(import both from `../../model/steps`; escape is unnecessary because node ids are used as stored by `encodePointer`; use `encodePointer(step, '')` from `./codecs` to keep `~`/`/` escaping consistent: `` `${encodePointer(step, '')}` `` returns `/<id>`.) Put `steps, defaultPointer` into the context value and its dependency list; make `ParameterForm` return `null` instead of the "No settings" paragraph (this is also Task 6's removal; do it here so the file is touched once):

```ts
if (field.kind !== 'object' || field.properties.length === 0) return null;
```

`inputs.tsx` `PointerInput`: rename `ancestors` to `steps` everywhere (`const { steps, change } = useParameterContext();`, the `known` check, the `disabled` condition, the placeholder text, the `.map`).

`fields.tsx`:

- `UnionField`: `const { change, defaultPointer } = useParameterContext();` and `initialValue(property.field, defaultPointer)` in `choose`.
- `MapField.rename`: `const { change, defaultPointer } = useParameterContext();`; in the branch that names a row with nothing stored, add the seed:

```ts
    const from = storedKey(row);
    if (from !== undefined && from !== next) {
      /* unchanged */
    } else if (from === undefined && row.held) {
      change(path, { ...record, [next]: row.held.value });
    } else if (from === undefined) {
      const seed = initialValue(field.value, defaultPointer);
      if (seed !== undefined) change(path, { ...record, [next]: seed });
    }
```

- Array `Add` button: `initialValue(field.item, defaultPointer)` (item unions ignore the seed; a list of pointers would use it).

`node-details-panel.test.tsx` `FieldHarness` context (line ~776): `ancestors: []` becomes `steps: [], defaultPointer: undefined`. Update the two tests that mention "Connect this node first" and "Missing node" only if they fail; the text is unchanged.

- [ ] **Step 6: Run and fix**

Run: `pnpm --filter @wira/core test && pnpm --filter @wira/web test -- steps node-details-panel`
Expected: PASS. Tests that typed a pointer into a freshly named Transform row from `Select a step…` may now start at `trigger`; adjust such tests to assert the seeded value instead (they exercise the same widgets). Do not weaken assertions about stored values.

- [ ] **Step 7: Review gate.** Commit: `git add -A packages/core apps/web && git commit -m "Offer only always-run steps and default new fields to the previous step"`

---

## Task 6: Details panel layout

**Files:** modify `apps/web/.../details/node-details-panel.tsx`, `node-details-panel.test.tsx`.

- [ ] **Step 1: Failing tests** (replace the test `says there are no settings for a node without parameters`):

```ts
it('shows only the name and the Apply row for a node without parameters', () => {
  renderPanel(
    doc([node('trigger', 'manual-trigger'), node('join', 'merge')], [edge('trigger', 'join')]),
    'join',
  );
  expect(screen.queryByText('No settings')).toBeNull();
  expect(screen.getByLabelText('Name')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
});

it('does not show the node type or id rows', () => {
  renderPanel(delayGraph(), 'wait');
  expect(screen.queryByText('ID')).toBeNull();
  expect(screen.queryByText('wait')).toBeNull();
  expect(screen.queryByText('Type')).toBeNull();
});

it('shows the node type under a custom name only', () => {
  const { stored } = renderPanel(delayGraph(), 'wait');
  const header = screen.getByRole('heading', { name: 'Delay' }).parentElement as HTMLElement;
  expect(within(header).queryByText('Delay', { selector: 'p' })).toBeNull();

  change('Name', 'Cool down');
  apply();
  expect(stored('wait')?.name).toBe('Cool down');
  const named = screen.getByRole('heading', { name: 'Cool down' }).parentElement as HTMLElement;
  expect(within(named).getByText('Delay', { selector: 'p' })).toBeTruthy();
});

it('puts the description before the name field', () => {
  renderPanel(delayGraph(), 'wait');
  const description = screen.getByText(getNodePresentation('delay').description);
  const name = screen.getByLabelText('Name');
  expect(description.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
```

(import `within` and `getNodePresentation` from `'../catalog'`.)

- [ ] **Step 2: Run to see failures.**

- [ ] **Step 3: Implement** in `node-details-panel.tsx`:

Header block:

```tsx
<div className="flex items-center gap-2">
  <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
    <Icon className="size-4" aria-hidden="true" />
  </span>
  <div className="min-w-0 flex-1">
    <h2 className="truncate text-sm font-semibold">{node.name ?? label}</h2>
    {node.name ? <p className="truncate text-xs text-label-secondary">{label}</p> : null}
  </div>
  <Button …close…/>
</div>
```

Remove the whole `<dl>` at the bottom. In `NodeForm`, render `{children}` before the Name block (move the `{children}` line above `<div className="flex flex-col gap-1.5">`) and update the prop comment to `/** Shown above the name: the description and the node's problems. */`.

- [ ] **Step 4: Run.** `pnpm --filter @wira/web test -- node-details-panel` → PASS.

- [ ] **Step 5: Review gate.** Commit: `git add apps/web && git commit -m "Tidy the node details panel"`

---

## Task 7: Select a node when it is added

**Files:** modify `store/editor-store.ts`, `store/editor-store.test.ts`; fix existing tests as they fail.

- [ ] **Step 1: Failing tests** in `editor-store.test.ts`, inside `describe('dispatch', …)`:

```ts
it('selects a node that was added, and undo clears the selection', () => {
  const { store } = setup();
  store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
  const id = store.getState().document.graph.nodes.at(-1)?.id;
  expect(store.getState().ui.selectedNodeId).toBe(id);
  expect(store.getState().view.nodes.find((item) => item.id === id)?.selected).toBe(true);

  store.getState().undo();
  expect(store.getState().ui.selectedNodeId).toBeNull();
});

it('does not select anything for other commands', () => {
  const { store } = setup(
    doc([node('trigger', 'manual-trigger'), node('wait', 'delay')], [edge('trigger', 'wait')]),
  );
  store.getState().dispatch({ type: 'renameNode', nodeId: 'wait', name: 'Pause' });
  expect(store.getState().ui.selectedNodeId).toBeNull();
});
```

and an editor-page test:

```ts
it('opens the details panel of a node that was just added', async () => {
  await openEditor();
  fireEvent.click(paletteItem(/^Delay/));
  expect(await screen.findByRole('complementary', { name: 'Node details' })).toBeTruthy();
  expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
});
```

- [ ] **Step 2: Run to see failures.**

- [ ] **Step 3: Implement.** In `dispatch`, after the `commit(...)` call and before `return true`:

```ts
if (command.type === 'addNode') {
  const added = get().document.graph.nodes.at(-1)?.id;
  if (added) get().selectNode(added);
}
```

- [ ] **Step 4: Run the whole web suite and fix fallout**

Run: `pnpm --filter @wira/web test`
Expected failures, all of one kind: tests that add a node through the palette and then use the palette again (the palette now hides while a node is selected), or assert `selectedNodeId` is null after an add. Fix each by calling `openPalette()` / `selectNode(null)` before the next palette use, or by asserting the new selection. Do not change production code for these.

- [ ] **Step 5: Review gate.** Commit: `git add apps/web && git commit -m "Open the details panel of a new node"`

---

## Task 8: Pointer cursor

**Files:** modify `apps/web/src/index.css`.

CSS is not applied in happy-dom, so this task is verified in the browser.

- [ ] **Step 1: Implement.** Inside `@layer base` in `index.css`, after the `body` rule:

```css
  button:not(:disabled),
  [role='button']:not([aria-disabled='true']),
  summary {
    cursor: pointer;
  }
```

- [ ] **Step 2: Verify in the browser.** `pnpm dev`, open the editor, and with the browser tool run `getComputedStyle(document.querySelector('button')).cursor` for a header button, an icon button (node delete, panel close) and a disabled button (Apply with no changes). Expected: `pointer`, `pointer`, `default`.

- [ ] **Step 3: Review gate.** Commit: `git add apps/web && git commit -m "Show a pointer cursor on buttons"`

---

## Task 9: Run list, database and API

**Files:** modify `packages/contracts/src/api/runs.ts` (+ a test file `api/runs.test.ts` if absent), `packages/core/src/errors.ts`, `packages/db/src/schema/runs.ts`, `packages/db/src/queries/runs.ts`; generate `packages/db/drizzle/0003_*`; create `apps/api/src/modules/runs/cursor.ts`, `cursor.test.ts`; modify `apps/api/src/modules/runs/{repo,service,routes}.ts`, `apps/api/src/errors.ts`, `apps/api/src/app.test.ts`; add a db integration test file `packages/db/src/queries/run-list.int.test.ts`.

**Interfaces:**

```ts
// contracts
const RunListQuery: { limit: number (1..50, default 20); before?: string }
const RunSummary: { id; workflowVersionId; versionKind: 'test'|'published'; version: number|null; status; error: {message}|null; startedAt; finishedAt; createdAt }
const RunSummaryPage: { items: RunSummary[]; nextCursor: string | null }

// core
class InvalidInputError extends DomainError { code = 'invalid_input' }

// db
interface RunListRow { id; workflowVersionId; versionKind: WorkflowVersionKind; version: number | null;
  status: string; error: RunError | null; startedAt: Date | null; finishedAt: Date | null; createdAt: Date }
interface RunListCursor { createdAt: Date; id: string }
function listRunsForWorkflow(db, workspaceId, workflowId, options: { limit: number; before?: RunListCursor }): Promise<RunListRow[]>

// api
RunRepo.listForWorkflow(workspaceId, workflowId, options): Promise<RunListRow[]>
RunService.listForWorkflow(principal, workflowId, query: { limit: number; before?: string | undefined }): Promise<RunSummaryPage>
```

- [ ] **Step 1: Contract tests** (`packages/contracts/src/api/runs.test.ts`, create if missing):

```ts
import { describe, expect, it } from 'vitest';
import { RunListQuery, RunSummaryPage } from './runs';

describe('run list contracts', () => {
  it('defaults and bounds the page size', () => {
    expect(RunListQuery.parse({}).limit).toBe(20);
    expect(RunListQuery.parse({ limit: '5' }).limit).toBe(5);
    expect(RunListQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(RunListQuery.safeParse({ limit: '51' }).success).toBe(false);
  });

  it('parses a page of summaries', () => {
    const page = {
      items: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          workflowVersionId: '00000000-0000-4000-8000-000000000002',
          versionKind: 'test',
          version: null,
          status: 'running',
          error: null,
          startedAt: '2026-10-17T10:00:00.000Z',
          finishedAt: null,
          createdAt: '2026-10-17T10:00:00.000Z',
        },
      ],
      nextCursor: null,
    };
    expect(RunSummaryPage.parse(page)).toEqual(page);
  });
});
```

Implementation in `api/runs.ts`:

```ts
export const RUN_LIST_DEFAULT_LIMIT = 20;
export const RUN_LIST_MAX_LIMIT = 50;

export const RunListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(RUN_LIST_MAX_LIMIT).default(RUN_LIST_DEFAULT_LIMIT),
  before: z.string().min(1).max(200).optional(),
});
export type RunListQuery = z.infer<typeof RunListQuery>;

export const RunSummary = z.object({
  id: z.uuid(),
  workflowVersionId: z.uuid(),
  versionKind: z.enum(['test', 'published']),
  version: z.number().int().positive().nullable(),
  status: RunStatus,
  error: z.object({ message: z.string() }).nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type RunSummary = z.infer<typeof RunSummary>;

export const RunSummaryPage = z.object({
  items: z.array(RunSummary),
  nextCursor: z.string().nullable(),
});
export type RunSummaryPage = z.infer<typeof RunSummaryPage>;
```

Run: `pnpm --filter @wira/contracts test` (fail, then pass).

- [ ] **Step 2: `InvalidInputError`.** Append to `packages/core/src/errors.ts`:

```ts
export class InvalidInputError extends DomainError {
  override readonly code = 'invalid_input';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidInputError';
  }
}
```

In `apps/api/src/errors.ts` import it and add before the `ConflictError` branch:

```ts
    if (error instanceof InvalidInputError) {
      const body: ErrorResponse = { statusCode: 400, error: 'Bad Request', message: error.message };
      return reply.code(400).send(body);
    }
```

- [ ] **Step 3: Schema and migration.** In `schema/runs.ts` change the table callback to:

```ts
  (table) => [
    index('runs_workspace_id_idx').on(table.workspaceId),
    index('runs_workflow_version_id_idx').on(table.workflowVersionId),
  ],
```

Run `pnpm --filter @wira/db db:generate`, read `drizzle/0003_*.sql`. Expected content: one `CREATE INDEX "runs_workflow_version_id_idx" ON "runs" USING btree ("workflow_version_id");`. In the review message explain: touches only the `runs` table, adds an index (takes a short write lock while building, which is fine on a local database; on a large table use `CREATE INDEX CONCURRENTLY` in a hand-reviewed follow-up), cannot lose data. Then `pnpm db:migrate`.

- [ ] **Step 4: Failing db integration test** `packages/db/src/queries/run-list.int.test.ts`, following the setup of `engine.int.test.ts` (copy its imports, `createDb`, `workspace()` helper, `beforeAll`/`afterAll`):

```ts
describe('listRunsForWorkflow', () => {
  async function seed(workspaceId: string, runCount: number) {
    const workflow = await insertWorkflow(db, workspaceId, {
      name: 'Runs',
      draftGraph: fanOutJoin,
      draftLayout: { positions: {} },
    });
    const version = await publishDraft(db, workspaceId, workflow.id, {
      graph: fanOutJoin,
      layout: { positions: {} },
    });
    const ids: string[] = [];
    for (let index = 0; index < runCount; index += 1) {
      const run = await insertRun(db, workspaceId, {
        workflowVersionId: version!.id,
        triggerPayload: { index },
      });
      ids.push(run.id);
    }
    return { workflow, version: version!, ids };
  }

  it('lists newest first and walks every page without gaps or repeats', async () => {
    const workspaceId = await workspace();
    const { workflow, ids } = await seed(workspaceId, 5);

    const seen: string[] = [];
    let before: RunListCursor | undefined;
    for (let page = 0; page < 5; page += 1) {
      const rows = await listRunsForWorkflow(db, workspaceId, workflow.id, {
        limit: 2,
        ...(before ? { before } : {}),
      });
      seen.push(...rows.map((row) => row.id));
      const last = rows.at(-1);
      if (rows.length < 2 || !last) break;
      before = { createdAt: last.createdAt, id: last.id };
    }

    expect(seen).toHaveLength(5);
    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen).toEqual([...ids].reverse());
  });

  it('reports the version and leaves out the trigger payload', async () => {
    const workspaceId = await workspace();
    const { workflow, version } = await seed(workspaceId, 1);
    const [row] = await listRunsForWorkflow(db, workspaceId, workflow.id, { limit: 10 });
    expect(row).toMatchObject({
      workflowVersionId: version.id,
      versionKind: 'published',
      version: 1,
      status: 'queued',
    });
    expect(row).not.toHaveProperty('triggerPayload');
  });

  it('never returns runs of another workspace or workflow', async () => {
    const mine = await workspace();
    const theirs = await workspace();
    const first = await seed(mine, 1);
    const second = await seed(mine, 1);
    const foreign = await seed(theirs, 1);

    const rows = await listRunsForWorkflow(db, mine, first.workflow.id, { limit: 10 });
    expect(rows.map((row) => row.id)).toEqual(first.ids);
    expect(await listRunsForWorkflow(db, theirs, first.workflow.id, { limit: 10 })).toEqual([]);
    expect(rows.map((row) => row.id)).not.toContain(second.ids[0]);
    expect(rows.map((row) => row.id)).not.toContain(foreign.ids[0]);
  });
});
```

(import `RunListCursor` from the queries module and `fanOutJoin` the same way `engine.int.test.ts` does; the sequential inserts land within a few milliseconds, which exercises the tie-break.)

Run: `pnpm test:integration -- run-list` → FAIL (`listRunsForWorkflow` missing).

- [ ] **Step 5: Query.** In `queries/runs.ts` add `desc, lt, or` to the `drizzle-orm` import and `workflowVersions` plus the `WorkflowVersionKind` type to the schema import, then:

```ts
export interface RunListRow {
  id: string;
  workflowVersionId: string;
  versionKind: WorkflowVersionKind;
  version: number | null;
  status: string;
  error: RunError | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface RunListCursor {
  createdAt: Date;
  id: string;
}

/**
 * One workflow's runs, newest first, without their trigger payloads. Postgres keeps microseconds
 * and JavaScript dates only milliseconds, so ordering, the cursor comparison and the returned
 * `createdAt` all use the value truncated to milliseconds; otherwise a page boundary could skip a row.
 */
export async function listRunsForWorkflow(
  db: Database,
  workspaceId: string,
  workflowId: string,
  options: { limit: number; before?: RunListCursor },
): Promise<RunListRow[]> {
  const createdMs = sql`date_trunc('milliseconds', ${runs.createdAt})`;
  const createdIso = sql<string>`to_char(${createdMs} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const { before } = options;

  const rows = await db
    .select({
      id: runs.id,
      workflowVersionId: runs.workflowVersionId,
      versionKind: workflowVersions.kind,
      version: workflowVersions.version,
      status: runs.status,
      error: runs.error,
      startedAt: runs.startedAt,
      finishedAt: runs.finishedAt,
      createdAt: createdIso,
    })
    .from(runs)
    .innerJoin(workflowVersions, eq(runs.workflowVersionId, workflowVersions.id))
    .where(
      and(
        eq(runs.workspaceId, workspaceId),
        eq(workflowVersions.workspaceId, workspaceId),
        eq(workflowVersions.workflowId, workflowId),
        before
          ? or(
              lt(createdMs, before.createdAt),
              and(eq(createdMs, before.createdAt), lt(runs.id, before.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(createdMs), desc(runs.id))
    .limit(options.limit);

  return rows.map((row) => ({ ...row, createdAt: new Date(row.createdAt) }));
}
```

If Drizzle rejects a `Date` parameter against a raw `sql` operand, pass `before.createdAt.toISOString()` instead and cast: `` sql`${before.createdAt.toISOString()}::timestamptz` ``. Check with Context7 (Drizzle `sql`, `lt`) if the first form does not typecheck. Run `pnpm test:integration -- run-list` → PASS.

- [ ] **Step 6: Cursor module with tests.** `apps/api/src/modules/runs/cursor.test.ts`:

```ts
import { InvalidInputError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { decodeRunCursor, encodeRunCursor } from './cursor';

const cursor = { createdAt: new Date('2026-10-17T10:00:00.123Z'), id: '00000000-0000-4000-8000-000000000001' };

describe('run cursor', () => {
  it('round-trips', () => {
    expect(decodeRunCursor(encodeRunCursor(cursor))).toEqual(cursor);
  });

  it.each(['', 'not base64!', Buffer.from('{}').toString('base64url'), Buffer.from('nope').toString('base64url')])(
    'rejects %j',
    (text) => {
      expect(() => decodeRunCursor(text)).toThrow(InvalidInputError);
    },
  );
});
```

`cursor.ts`:

```ts
import { InvalidInputError } from '@wira/core';
import type { RunListCursor } from '@wira/db';
import { z } from 'zod';

const Payload = z.object({ t: z.iso.datetime(), i: z.uuid() });

export function encodeRunCursor(cursor: RunListCursor): string {
  const payload: z.infer<typeof Payload> = { t: cursor.createdAt.toISOString(), i: cursor.id };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

export function decodeRunCursor(text: string): RunListCursor {
  try {
    const payload = Payload.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
    return { createdAt: new Date(payload.t), id: payload.i };
  } catch {
    throw new InvalidInputError('The cursor is not valid');
  }
}
```

Check that `apps/api` depends on `zod`; if not, add it to `apps/api/package.json` the way other apps do (see its existing imports); the api already imports `@fastify/type-provider-zod`, so `zod` is a dependency.

- [ ] **Step 7: API tests, then service, repo and route.** In `app.test.ts` extend `fakeRunRepo` with:

```ts
    listForWorkflow: async (wsId, workflowId, options) => {
      const versionById = new Map(
        workflowRepo.versionRows
          .filter((row) => row.workspaceId === wsId && row.workflowId === workflowId)
          .map((row) => [row.id, row]),
      );
      return runRows
        .filter((row) => row.workspaceId === wsId && versionById.has(row.workflowVersionId))
        .sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
        )
        .filter(
          (row) =>
            !options.before ||
            row.createdAt.getTime() < options.before.createdAt.getTime() ||
            (row.createdAt.getTime() === options.before.createdAt.getTime() &&
              row.id < options.before.id),
        )
        .slice(0, options.limit)
        .map((row) => {
          const version = versionById.get(row.workflowVersionId)!;
          return {
            id: row.id,
            workflowVersionId: row.workflowVersionId,
            versionKind: version.kind,
            version: version.version,
            status: row.status,
            error: row.error,
            startedAt: row.startedAt,
            finishedAt: row.finishedAt,
            createdAt: row.createdAt,
          };
        });
    },
```

and tests in `describe('runs API', …)`:

```ts
describe('GET /workflows/:id/runs', () => {
  const workflowId = '00000000-0000-4000-8000-000000000011';
  const versionId = '00000000-0000-4000-8000-000000000010';

  function setup(count: number) {
    const workflowRepo = workflowRepoWithPublishedVersion();
    const runRepo = fakeRunRepo(workflowRepo);
    for (let index = 0; index < count; index += 1) {
      runRepo.runRows.push({
        id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
        workspaceId,
        workflowVersionId: versionId,
        status: 'succeeded',
        triggerPayload: {},
        hatchetRunId: null,
        error: null,
        lastEventSeq: 0,
        startedAt: null,
        finishedAt: null,
        createdAt: new Date(timestamp.getTime() + index * 1000),
        updatedAt: timestamp,
      });
    }
    return appWith([localWorkspace], workflowRepo, { runRepo });
  }

  it('returns the newest runs with a cursor and walks to the end', async () => {
    app = setup(3);
    const first = await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?limit=2` });
    expect(first.statusCode).toBe(200);
    const page = first.json();
    expect(page.items.map((item: { id: string }) => item.id.slice(-3))).toEqual(['102', '101']);
    expect(page.items[0]).toMatchObject({ versionKind: 'published', version: 1, status: 'succeeded' });
    expect(page.nextCursor).toEqual(expect.any(String));

    const second = await app.inject({
      method: 'GET',
      url: `/workflows/${workflowId}/runs?limit=2&before=${page.nextCursor}`,
    });
    expect(second.json().items.map((item: { id: string }) => item.id.slice(-3))).toEqual(['100']);
    expect(second.json().nextCursor).toBeNull();
  });

  it('returns 404 for an unknown workflow', async () => {
    app = setup(0);
    const response = await app.inject({
      method: 'GET',
      url: '/workflows/00000000-0000-4000-8000-000000000099/runs',
    });
    expect(response.statusCode).toBe(404);
  });

  it('rejects a cursor that cannot be decoded and an out-of-range limit', async () => {
    app = setup(1);
    expect(
      (await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?before=garbage` })).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: `/workflows/${workflowId}/runs?limit=51` })).statusCode,
    ).toBe(400);
  });

  it('does not list runs of a workflow in another workspace', async () => {
    app = setup(1);
    // The principal's workspace owns the workflow; ask as a workspace that does not.
    const other = appWith([localWorkspace, otherWorkspace], emptyWorkflowRepo());
    const response = await other.inject({ method: 'GET', url: `/workflows/${workflowId}/runs` });
    expect(response.statusCode).toBe(404);
    await other.close();
  });
});
```

Move `workflowRepoWithPublishedVersion` out of `describe('runs API')` to file scope so both blocks use it; its ids are `versionId` and `workflowId` above.

Run `pnpm --filter @wira/api test -- app` → FAIL (route missing / type errors).

Implement. `repo.ts`: add `listRunsForWorkflow, type RunListCursor, type RunListRow` to the `@wira/db` import and

```ts
  listForWorkflow(
    workspaceId: string,
    workflowId: string,
    options: { limit: number; before?: RunListCursor },
  ): Promise<RunListRow[]>;
```

with `listForWorkflow: (workspaceId, workflowId, options) => listRunsForWorkflow(db, workspaceId, workflowId, options),` in `createRunRepo`. `service.ts`: import `RunSummary, RunSummaryPage` (types) from contracts and `decodeRunCursor, encodeRunCursor` from `./cursor`; add to the interface

```ts
  listForWorkflow(
    principal: Principal,
    workflowId: string,
    query: { limit: number; before?: string | undefined },
  ): Promise<RunSummaryPage>;
```

and implementation:

```ts
    async listForWorkflow(principal, workflowId, query) {
      const workflow = await repo.findWorkflow(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const before = query.before === undefined ? undefined : decodeRunCursor(query.before);
      const rows = await repo.listForWorkflow(principal.workspaceId, workflowId, {
        limit: query.limit + 1,
        ...(before ? { before } : {}),
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        items: page.map(toRunSummary),
        nextCursor:
          rows.length > query.limit && last
            ? encodeRunCursor({ createdAt: last.createdAt, id: last.id })
            : null,
      };
    },
```

with

```ts
function toRunSummary(row: RunListRow): RunSummary {
  return {
    id: row.id,
    workflowVersionId: row.workflowVersionId,
    versionKind: row.versionKind,
    version: row.version,
    status: RunStatus.parse(row.status),
    error: row.error,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
```

`routes.ts`: import `RunListQuery, RunSummaryPage` and add

```ts
    app.get(
      '/workflows/:id/runs',
      {
        schema: {
          params: IdParams,
          querystring: RunListQuery,
          response: { 200: RunSummaryPage, 400: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request) =>
        service.listForWorkflow(request.principal, request.params.id, request.query),
    );
```

- [ ] **Step 8: Run**

Run: `pnpm --filter @wira/api test && pnpm --filter @wira/api typecheck && pnpm test:integration`
Expected: PASS. Also hit the live endpoint once: `curl -s 'http://127.0.0.1:<api port>/workflows/<id>/runs?limit=2'` after starting `pnpm dev` and a test run (port from `.env.example`).

- [ ] **Step 9: Docs.** Add to `packages/db/AGENTS.md`: `- listRunsForWorkflow orders and compares on created_at truncated to milliseconds and never selects trigger_payload; keep both when changing it.` Add a line about `GET /workflows/:id/runs` to `apps/api/AGENTS.md` if it lists routes.

- [ ] **Step 10: Review gate.** Include the migration explanation. Commit: `git add -A packages apps docs && git commit -m "List a workflow's runs"`

---

## Task 10: Run list in the editor

**Files:** modify `repository/{workflow-repository,api-repository,queries}.ts`, `src/test/fake-workflow-repository.ts`, `api-repository.test.ts`, `editor/store/editor-store.ts`, `store/use-palette-visible.ts`, `editor/editor-header.tsx`, `editor/editor-page.tsx`, `editor/header-actions.tsx`; create `store/use-runs-visible.ts`, `editor/runs/{run-format.ts,run-format.test.ts,runs-panel.tsx,runs-panel.test.tsx}`.

**Interfaces:**

```ts
// repository
listRuns(workflowId: string, options?: { before?: string }): Promise<RunSummaryPage>;

// queries
export const runListKey: (workflowId: string) => readonly ['workflows', string, 'runs'];
export function runListQuery(repository: WorkflowRepository, workflowId: string): /* infiniteQueryOptions */;

// store ui
runsOpen: boolean;  openRuns(): void;  closeRuns(): void;

// run-format
durationMs(startedAt: string | null, finishedAt: string | null): number | null;
formatDuration(ms: number | null): string;
versionLabel(run: Pick<RunSummary, 'versionKind' | 'version'>): string;
statusLabel(status: string): string;
```

- [ ] **Step 1: Failing tests.**

`run-format.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { durationMs, formatDuration, statusLabel, versionLabel } from './run-format';

describe('run formatting', () => {
  it('measures a finished run and gives nothing for an unfinished one', () => {
    expect(durationMs('2026-10-17T10:00:00.000Z', '2026-10-17T10:00:02.500Z')).toBe(2500);
    expect(durationMs('2026-10-17T10:00:00.000Z', null)).toBeNull();
    expect(durationMs(null, null)).toBeNull();
  });

  it('formats durations', () => {
    expect(formatDuration(null)).toBe('–');
    expect(formatDuration(240)).toBe('240 ms');
    expect(formatDuration(2500)).toBe('2.5 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });

  it('labels versions and statuses', () => {
    expect(versionLabel({ versionKind: 'test', version: null })).toBe('Test');
    expect(versionLabel({ versionKind: 'published', version: 3 })).toBe('v3');
    expect(statusLabel('succeeded')).toBe('Succeeded');
  });
});
```

`api-repository.test.ts`, inside the `describe`:

```ts
it('lists runs with the page size and cursor', async () => {
  const page = { items: [], nextCursor: null };
  const fetchMock = stubFetch(() => Response.json(page));
  expect(await repository.listRuns(id)).toEqual(page);
  expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/workflows/${id}/runs?limit=20`);
  await repository.listRuns(id, { before: 'abc' });
  expect(fetchMock.mock.calls[1]?.[0]).toBe(`/api/workflows/${id}/runs?limit=20&before=abc`);
});
```

`runs-panel.test.tsx` (use the pattern of `run-toast.test.tsx`, real timers):

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RunView } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../../test/fake-workflow-repository';
import { renderApp } from '../../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const repository = createFakeWorkflowRepository();
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

describe('runs panel', () => {
  it('says there are no runs yet', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    expect(await screen.findByText(/No runs yet/)).toBeTruthy();
  });

  it('lists a started run and swaps with the palette', async () => {
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('Run succeeded');

    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });
    expect(within(panel).getByText('Test')).toBeTruthy();
    expect(within(panel).getByText('Succeeded')).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Close runs' }));
    expect(screen.getByRole('complementary', { name: 'Node palette' })).toBeTruthy();
  });

  it('expands a run to show its steps', async () => {
    const { repository } = await openEditor();
    const real = repository.getRun.bind(repository);
    vi.spyOn(repository, 'getRun').mockImplementation(async (id): Promise<RunView> => ({
      ...(await real(id)),
      steps: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          nodeId: 'trigger',
          nodeType: 'manual-trigger',
          nodeTypeVersion: 1,
          status: 'failed',
          attempt: 2,
          input: { email: 'ada@example.com' },
          output: null,
          error: { message: 'boom' },
          startedAt: '2026-10-17T10:00:00.000Z',
          finishedAt: '2026-10-17T10:00:01.500Z',
        },
      ],
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await screen.findByText('Run succeeded');
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });

    fireEvent.click(await within(panel).findByRole('button', { name: /Test/ }));

    expect(await within(panel).findByText('Manual trigger')).toBeTruthy();
    expect(within(panel).getByText('Failed')).toBeTruthy();
    expect(within(panel).getByText(/attempt 2/i)).toBeTruthy();
    expect(within(panel).getByText('1.5 s')).toBeTruthy();
    expect(within(panel).getByText('boom')).toBeTruthy();
  });

  it('loads more runs on request', async () => {
    const { repository, created } = await openEditor();
    for (let index = 0; index < 21; index += 1) {
      await repository.startTestRun(created.id, { triggerPayload: {} });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Runs' }));
    const panel = await screen.findByRole('complementary', { name: 'Runs' });
    await waitFor(() => expect(within(panel).getAllByText('Test')).toHaveLength(20));

    fireEvent.click(within(panel).getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(panel).getAllByText('Test')).toHaveLength(21));
    expect(within(panel).queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});
```

(After `Run` finishes, the expanded row's `Succeeded` text appears twice — row status and step is `Failed`; the test only asserts the step badge `Failed`. If `getAllByText('Succeeded')` is needed, adapt.)

- [ ] **Step 2: Run to see failures.** `pnpm --filter @wira/web test -- run-format api-repository runs-panel`.

- [ ] **Step 3: Repository layer.**

`workflow-repository.ts`: import `RunSummaryPage`; add `listRuns(workflowId: string, options?: { before?: string }): Promise<RunSummaryPage>;`.

`api-repository.ts`: import `RunSummaryPage`; add

```ts
const RUNS_PAGE_SIZE = 20;
// …inside the returned object:
    listRuns: (workflowId, options) => {
      const query = new URLSearchParams({ limit: String(RUNS_PAGE_SIZE) });
      if (options?.before !== undefined) query.set('before', options.before);
      return requestJson('GET', `/workflows/${workflowId}/runs?${query}`, RunSummaryPage);
    },
```

`fake-workflow-repository.ts`: keep a `runWorkflows = new Map<string, string>()` (run id to workflow id), set it in `startTestRun` (`runWorkflows.set(run.id, id)`), and add:

```ts
    async listRuns(workflowId, options) {
      entryFor(workflowId);
      const newestFirst = [...runs.values()]
        .filter((run) => runWorkflows.get(run.id) === workflowId)
        .reverse();
      const start = options?.before
        ? newestFirst.findIndex((run) => run.id === options.before) + 1
        : 0;
      const page = newestFirst.slice(start, start + 20);
      const last = page.at(-1);
      return structuredClone({
        items: page.map((run) => ({
          id: run.id,
          workflowVersionId: run.workflowVersionId,
          versionKind: 'test' as const,
          version: null,
          status: run.status,
          error: run.error,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          createdAt: run.createdAt,
        })),
        nextCursor: last && start + 20 < newestFirst.length ? last.id : null,
      });
    },
```

(`Map` preserves insertion order, so `reverse()` is newest first; the cursor in the fake is the last item's id.)

`queries.ts`: import `infiniteQueryOptions`, and add

```ts
export const runListKey = (workflowId: string) => ['workflows', workflowId, 'runs'] as const;

export function runListQuery(repository: WorkflowRepository, workflowId: string) {
  return infiniteQueryOptions({
    queryKey: runListKey(workflowId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      repository.listRuns(workflowId, pageParam === undefined ? undefined : { before: pageParam }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const unfinished = query.state.data?.pages.some((page) =>
        page.items.some((run) => run.status === 'queued' || run.status === 'running'),
      );
      return unfinished ? RUN_POLL_INTERVAL_MS : false;
    },
  });
}
```

`header-actions.tsx`: in the run mutation's `onSuccess`: after `showRunToast(started.id)` add `void queryClient.invalidateQueries({ queryKey: runListKey(workflowId) });` (import `runListKey`).

- [ ] **Step 4: Store.** In `EditorUiState` add `runsOpen: boolean;`; initial `runsOpen: false`; in `EditorState` add `openRuns: () => void; closeRuns: () => void;`; implementations:

```ts
      openRuns: () => {
        set((state) => ({
          view: withSelection(state.view, null),
          ui: { ...state.ui, selectedNodeId: null, runsOpen: true },
        }));
      },

      closeRuns: () => set((state) => ({ ui: { ...state.ui, runsOpen: false } })),
```

and in `openPalette` add `runsOpen: false` to the ui object. `use-palette-visible.ts`:

```ts
return useEditorStore(
  (state) =>
    state.ui.palette.open && state.ui.selectedNodeId === null && !state.ui.runsOpen,
);
```

New `use-runs-visible.ts`:

```ts
import { useEditorStore } from './editor-store-context';

/** A selected node takes the sidebar over, so the runs panel only shows while nothing is selected. */
export function useRunsVisible(): boolean {
  return useEditorStore((state) => state.ui.runsOpen && state.ui.selectedNodeId === null);
}
```

`editor-page.tsx` `EditorWorkspace`:

```tsx
const runsVisible = useRunsVisible();
// …
{hasSelection ? (
  <NodeDetailsPanel />
) : runsVisible ? (
  <RunsPanel workflowId={workflow.id} />
) : paletteVisible ? (
  <NodePalette />
) : null}
```

`editor-header.tsx`: add before `HeaderActions`:

```tsx
<Button
  size="sm"
  variant="secondary"
  aria-pressed={runsVisible}
  onClick={() => (runsVisible ? closeRuns() : openRuns())}
>
  <ClockCounterClockwise className="size-4" aria-hidden="true" />
  Runs
</Button>
```

with `const runsVisible = useRunsVisible(); const openRuns = useEditorStore((s) => s.openRuns); const closeRuns = useEditorStore((s) => s.closeRuns);`. Note the palette `Nodes` button's `openPalette()` already clears `runsOpen`.

- [ ] **Step 5: Formatting helpers.** `run-format.ts`:

```ts
import { humanize } from '@wira/core';

export function durationMs(startedAt: string | null, finishedAt: string | null): number | null {
  if (startedAt === null || finishedAt === null) return null;
  return Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime());
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '–';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function versionLabel(run: { versionKind: 'test' | 'published'; version: number | null }): string {
  return run.versionKind === 'test' || run.version === null ? 'Test' : `v${run.version}`;
}

export const statusLabel = humanize;
```

- [ ] **Step 6: The panel.** `runs-panel.tsx`:

```tsx
import { CaretDown, CaretRight, X } from '@phosphor-icons/react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { RunSummary, StepView } from '@wira/contracts';
import { useState } from 'react';
import { Button } from '../../../../components/ui/button';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { nodeLabel } from '../model/node-specs';
import { runListQuery, runQuery } from '../../repository/queries';
import { useWorkflowRepository } from '../../repository/repository-context';
import { useEditorStore } from '../store/editor-store-context';
import { durationMs, formatDuration, statusLabel, versionLabel } from './run-format';

export function RunsPanel({ workflowId }: { workflowId: string }) {
  const repository = useWorkflowRepository();
  const closeRuns = useEditorStore((state) => state.closeRuns);
  const list = useInfiniteQuery(runListQuery(repository, workflowId));
  const runs = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <aside
      aria-label="Runs"
      className="flex w-96 shrink-0 flex-col gap-3 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">Runs</h2>
        <Button variant="ghost" size="icon" aria-label="Close runs" onClick={closeRuns}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {list.isPending ? (
        <p className="text-sm text-label-secondary">Loading…</p>
      ) : list.isError ? (
        <p className="text-sm text-danger">Couldn't load the runs</p>
      ) : runs.length === 0 ? (
        <p className="text-sm text-label-secondary">No runs yet. Use Run to start one.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </aside>
  );
}

function statusColor(status: string): string {
  return status === 'failed' ? 'text-danger' : status === 'succeeded' ? 'text-success' : 'text-label-secondary';
}

function RunRow({ run }: { run: RunSummary }) {
  const [open, setOpen] = useState(false);
  const Caret = open ? CaretDown : CaretRight;
  const started = run.startedAt ?? run.createdAt;
  return (
    <li className="rounded-control border border-stroke">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 p-3 text-left text-xs"
        onClick={() => setOpen(!open)}
      >
        <Caret className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="font-semibold">{versionLabel(run)}</span>
        <span className={cn('font-semibold', statusColor(run.status))}>{statusLabel(run.status)}</span>
        <span className="ml-auto text-label-tertiary">
          {new Date(started).toLocaleString()} · {formatDuration(durationMs(run.startedAt, run.finishedAt))}
        </span>
      </button>
      {open ? <RunDetails runId={run.id} /> : null}
    </li>
  );
}

function RunDetails({ runId }: { runId: string }) {
  const repository = useWorkflowRepository();
  const run = useQuery(runQuery(repository, runId));
  const nodes = useEditorStore((state) => state.document.graph.nodes);

  if (run.isPending) return <p className="px-3 pb-3 text-xs text-label-secondary">Loading…</p>;
  if (run.isError) return <p className="px-3 pb-3 text-xs text-danger">Couldn't load this run</p>;

  return (
    <div className="flex flex-col gap-2 border-t border-stroke p-3">
      {run.data.error ? <p className="text-xs text-danger">{run.data.error.message}</p> : null}
      {run.data.steps.length === 0 ? (
        <p className="text-xs text-label-secondary">No steps yet</p>
      ) : (
        run.data.steps.map((step) => {
          const node = nodes.find((item) => item.id === step.nodeId);
          const title = node ? nodeLabel(node) : getNodePresentation(step.nodeType).label;
          return <StepDetails key={step.id} step={step} title={title} />;
        })
      )}
    </div>
  );
}

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <details>
      <summary className="text-xs text-label-secondary">{title}</summary>
      <pre className="mt-1 overflow-x-auto rounded-control bg-surface-muted p-2 font-mono text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

function StepDetails({ step, title }: { step: StepView; title: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-control bg-surface-app p-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold">{title}</span>
        <span className={cn('font-semibold', statusColor(step.status))}>{statusLabel(step.status)}</span>
        {step.attempt > 1 ? <span className="text-label-tertiary">attempt {step.attempt}</span> : null}
        <span className="ml-auto text-label-tertiary">
          {formatDuration(durationMs(step.startedAt, step.finishedAt))}
        </span>
      </div>
      {step.error ? <p className="text-xs text-danger">{step.error.message}</p> : null}
      {step.input ? <Json title="Input" value={step.input} /> : null}
      {step.output ? <Json title="Output" value={step.output} /> : null}
    </div>
  );
}
```

- [ ] **Step 7: Run and fix.** `pnpm --filter @wira/web test && pnpm --filter @wira/web typecheck && pnpm --filter @wira/web lint`. The test that expands a run finds the row button with `/Test/`: if the button's accessible name also matches other buttons, narrow it. In the "Succeeded" assertion of the second test the step list is closed, so the text is unique.

- [ ] **Step 8: Browser check.** `pnpm dev`; run a workflow twice, open Runs, expand a run, check a failed step shows its error. Screenshot for the review.

- [ ] **Step 9: Review gate.** Commit: `git add -A apps/web && git commit -m "Show a workflow's runs in the editor"`

---

## Task 11: Highlight the running node

**Files:** modify `editor/store/editor-store.ts`, `editor-store.test.ts`, `editor/header-actions.tsx`, `editor/editor-page.tsx`, `editor/canvas/workflow-node.tsx`, `editor/canvas/canvas.css`; create `editor/run-watcher.tsx`, `editor/run-watcher.test.tsx`.

**Interfaces:**

```ts
// store ui
activeRunId: string | null;
runningNodeIds: readonly string[];
// actions
setActiveRun(runId: string | null): void;   // also clears runningNodeIds
setRunningNodes(nodeIds: readonly string[]): void; // keeps the old array when equal
```

- [ ] **Step 1: Failing tests.**

Store (`editor-store.test.ts`):

```ts
describe('run watching', () => {
  it('keeps the running node list stable when it does not change', () => {
    const { store } = setup();
    store.getState().setActiveRun('run-1');
    store.getState().setRunningNodes(['a', 'b']);
    const before = store.getState().ui.runningNodeIds;
    store.getState().setRunningNodes(['a', 'b']);
    expect(store.getState().ui.runningNodeIds).toBe(before);
  });

  it('clears the running nodes when the run is cleared', () => {
    const { store } = setup();
    store.getState().setActiveRun('run-1');
    store.getState().setRunningNodes(['a']);
    store.getState().setActiveRun(null);
    expect(store.getState().ui.runningNodeIds).toEqual([]);
    expect(store.getState().ui.activeRunId).toBeNull();
  });
});
```

`run-watcher.test.tsx` (pattern of `run-toast.test.tsx`):

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { RunView } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository, seedWorkflow } from '../../../test/fake-workflow-repository';
import { renderApp } from '../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('running node highlight', () => {
  it('marks the node of a running step and clears it when the run finishes', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    const triggerId = created.draftGraph.nodes[0]!.id;
    const real = repository.getRun.bind(repository);
    const getRun = vi.spyOn(repository, 'getRun');
    getRun.mockImplementationOnce(
      async (id): Promise<RunView> => ({
        ...(await real(id)),
        status: 'running',
        steps: [
          {
            id: '00000000-0000-4000-8000-0000000000a1',
            nodeId: triggerId,
            nodeType: 'manual-trigger',
            nodeTypeVersion: 1,
            status: 'running',
            attempt: 1,
            input: null,
            output: null,
            error: null,
            startedAt: '2026-10-17T10:00:00.000Z',
            finishedAt: null,
          },
        ],
      }),
    );
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    await waitFor(() => expect(document.querySelector('[data-running]')).not.toBeNull());
    await waitFor(() => expect(document.querySelector('[data-running]')).toBeNull(), {
      timeout: 3000,
    });
  });
});
```

(The first `getRun` returns running; the 1 s poll then falls through to the fake's default, which finishes the run.)

- [ ] **Step 2: Run to see failures.**

- [ ] **Step 3: Store.** Add to `EditorUiState`: `activeRunId: string | null; runningNodeIds: readonly string[];`; initial `activeRunId: null, runningNodeIds: []`; to `EditorState`: `setActiveRun`, `setRunningNodes`; implementations:

```ts
      setActiveRun: (runId) =>
        set((state) => ({ ui: { ...state.ui, activeRunId: runId, runningNodeIds: [] } })),

      setRunningNodes: (nodeIds) =>
        set((state) => {
          const same =
            state.ui.runningNodeIds.length === nodeIds.length &&
            state.ui.runningNodeIds.every((id, index) => id === nodeIds[index]);
          return same ? state : { ui: { ...state.ui, runningNodeIds: nodeIds } };
        }),
```

- [ ] **Step 4: Watcher and wiring.** `run-watcher.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { runQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { useEditorStore } from './store/editor-store-context';

/** Follows the run the editor started and tells the store which nodes are running. Renders nothing. */
export function RunWatcher() {
  const repository = useWorkflowRepository();
  const runId = useEditorStore((state) => state.ui.activeRunId);
  const setActiveRun = useEditorStore((state) => state.setActiveRun);
  const setRunningNodes = useEditorStore((state) => state.setRunningNodes);
  const run = useQuery({ ...runQuery(repository, runId ?? ''), enabled: runId !== null });
  const { data, isError } = run;

  useEffect(() => {
    if (runId === null) return;
    if (isError || data?.status === 'succeeded' || data?.status === 'failed') {
      setActiveRun(null);
      return;
    }
    setRunningNodes(
      data ? data.steps.filter((step) => step.status === 'running').map((step) => step.nodeId) : [],
    );
  }, [data, isError, runId, setActiveRun, setRunningNodes]);

  return null;
}
```

`editor-page.tsx`: render `<RunWatcher />` inside `EditorWorkspace`'s root `div`. `header-actions.tsx` run `onSuccess`: `store.getState().setActiveRun(started.id);` before `showRunToast`.

`workflow-node.tsx`: add `const running = useEditorStore((state) => state.ui.runningNodeIds.includes(id));` and, next to the pulse span:

```tsx
      {running ? (
        <span
          data-running=""
          aria-hidden="true"
          className="node-running absolute inset-0 rounded-card"
        />
      ) : null}
```

`canvas.css`, after `.workflow-canvas .node-pulse`:

```css
.workflow-canvas .node-running {
  pointer-events: none;
  animation: node-pulse 1s ease-out infinite;
}
```

- [ ] **Step 5: Run.** `pnpm --filter @wira/web test -- run-watcher editor-store` → PASS; then the whole web suite.

- [ ] **Step 6: Browser check.** Build `trigger → Delay (10 s)`; press Run; the Delay pulses while it waits and stops when the run ends. A Transform alone will usually finish between polls and not show; that is the limit stated in the spec.

- [ ] **Step 7: Review gate.** Commit: `git add -A apps/web && git commit -m "Pulse the node that is running"`

---

## Task 12: Final verification and documentation

- [ ] **Step 1: Full checks.** `pnpm typecheck && pnpm lint && pnpm test`, then `docker compose up -d && pnpm db:migrate && pnpm test:integration`. Expected: all pass. Paste the summary lines in the report.
- [ ] **Step 2: Walk the spec's "Done when" in the browser** on `trigger → Condition → (true: Delay / false: Transform A) → Merge → Transform B`: adding a node opens its panel; Transform B's picker offers Trigger, Condition and Merge; a test run on the false branch lets Transform B read `/merge/<field>`; the running node pulses; the run appears in the list with steps; pointer cursors on all buttons.
- [ ] **Step 3: Docs.** Add one line each to `apps/web/AGENTS.md` (step picker comes from `alwaysRunBefore`; utility nodes; Runs panel) and `apps/worker/AGENTS.md` (`ctx.carried`; Merge output) if those files describe node conventions. Update the spec status to `Implemented`.
- [ ] **Step 4: Notion.** After the user confirms, add the follow-ups under M2 in the roadmap page and link the spec (use the Notion MCP; page ids are in the earlier notes).
- [ ] **Step 5: Review gate.** Commit docs: `git add docs apps && git commit -m "Document the M2 follow-ups"`
