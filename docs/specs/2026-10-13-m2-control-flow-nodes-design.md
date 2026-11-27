# M2: Control-flow nodes — design

- **Date:** 2026-10-13
- **Milestone:** M2 Frontend graph migration (local, no auth)
- **Status:** Approved

## Goal

Condition, Merge and Delay run end to end. Node definitions declare their connections, the engine follows only the branch a Condition takes, nodes on the other branch are recorded as skipped, and Delay waits durably for up to 7 days.

**Done when:** with `docker compose up -d` and `pnpm dev`, a workflow `trigger → Condition → (true: Delay 2s) / (false: Transform) → Merge` publishes, and its test run succeeds; the run's steps show the Delay lasting at least 2 seconds and the Transform as `skipped`; `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass. The editor cannot set parameters yet (next spec), so the manual check writes the draft through the API.

## Scope

This is the third of six M2 specs. It is the backend half (2a) of "definition-driven palette and parameter forms; Condition, Merge and Delay; validation feedback". Remaining M2 work, each with its own spec:

1. (2b) Definition-driven palette and parameter forms; the editor's connection rules derived from definitions; validation issues shown on the canvas. 2b also decides whether nodes not connected to the trigger stay an error or become a warning that test runs ignore. Until then, drafts may contain them, but publish and test runs reject them (`unreachable`).
2. Server-sent events endpoint, the run viewer on the canvas and the run errors panel.
3. HTTP request and AI extract nodes; the `add-node-type` skill.

## Non-goals

- Any web change. `apps/web/.../model/node-specs.ts` keeps its hardcoded connection rules until 2b.
- Checking at publish that pointers name upstream nodes. It needs to know which parameters are pointers; 2b's forms pick from upstream nodes, so it lands there.
- Claim-check offloading of large inputs to S3 (ADR-0011). Inputs grow with graph depth (see section 2); offloading comes with the first node that produces large outputs.
- "Wait until a date" Delays, string or date comparison in Condition, negated operators beyond `notEquals`.
- Runs that are in flight across a deploy of this change. The node result shape changes, so an interpreter replaying old child results would fail. Acceptable while everything is local (ADR-0014).

## Related ADRs

- **ADR-0003** (Hatchet interpreter task): unchanged. The interpreter still reads a snapshot and spawns keyed children; it now also sleeps durably for Delay nodes, which is the waiting ADR-0003 chose Hatchet for.
- **ADR-0002** (database is source of truth): skipped nodes get step rows and events, so the UI never needs Hatchet to know what ran.
- **ADR-0011** (claim-check): deferred, see non-goals.

No new ADR: no boundary, dependency or persisted format changes. `WorkflowGraph` stays `formatVersion: 1`; existing edges already carry `sourceHandle`.

## Design

### 1. Contracts (`packages/contracts`)

**Connections on `NodeDefinition`** (`nodes/definition.ts`):

```typescript
export type Incoming = 'none' | 'one' | 'many';
/** `null` is a node's single unnamed output; strings are named outputs such as `'true'`. */
export type OutputHandle = string | null;

export interface NodeDefinition {
  // existing: type, version, kind, displayName, parameters, output
  incoming: Incoming;
  outgoing: readonly OutputHandle[];
}
```

| Node           | `incoming` | `outgoing`          | Parameters                    | Output                |
| -------------- | ---------- | ------------------- | ----------------------------- | --------------------- |
| Manual trigger | `none`     | `[null]`            | unchanged                     | unchanged             |
| Transform      | `one`      | `[null]`            | unchanged                     | unchanged             |
| Condition      | `one`      | `['true', 'false']` | `ConditionParameters`         | `{ result: boolean }` |
| Merge          | `many`     | `[null]`            | `{}` (strict)                 | `{}` (strict)         |
| Delay          | `one`      | `[null]`            | `DelayParameters`             | `{}` (strict)         |

The names `incoming` and `outgoing` avoid clashing with the `inputs` data passed to nodes and with node output data. Manual trigger and Transform stay version 1: their parameters and outputs do not change.

**Condition** (`nodes/condition.ts`):

```typescript
const pointer = z.string().startsWith('/');
const ConditionRule = z.discriminatedUnion('operator', [
  z.object({ pointer, operator: z.enum(['equals', 'notEquals', 'greaterThan', 'lessThan', 'contains']), value: z.json() }).strict(),
  z.object({ pointer, operator: z.enum(['exists', 'isEmpty']) }).strict(),
]);
export const ConditionParameters = z
  .object({ combinator: z.enum(['all', 'any']), rules: z.array(ConditionRule).min(1) })
  .strict();
```

Zod 4's `discriminatedUnion` accepts enum discriminators (checked against the installed version): a `value` on `exists` and a missing `value` on `equals` are both rejected.

**Delay** (`nodes/delay.ts`): `{ amount: positive int, unit: 'seconds' | 'minutes' | 'hours' | 'days' }`, strict, refined so the total is at most 7 days (`MAX_DELAY_SECONDS = 604_800`). It also exports `delaySeconds(parameters): number`, a pure helper next to the schema that the refinement and the worker both use.

**Registry** (`nodes/registry.ts`) lists all five definitions.

**Node result** (`runs/tasks.ts`):

```typescript
export const NodeResult = z.object({ output: JsonObject, handle: z.string().nullable() });
```

`RUN_NODE_TASK` returns a `NodeResult`. `RunNodeInput` is unchanged.

**New task names and inputs** (`runs/tasks.ts`):

| Constant                | Name                 | Input                                    | Returns                  |
| ----------------------- | -------------------- | ---------------------------------------- | ------------------------ |
| `START_DELAY_TASK`      | `wira-start-delay`   | `RunNodeInput`                           | `{ stepId, seconds }`    |
| `FINISH_DELAY_TASK`     | `wira-finish-delay`  | `{ workspaceId, runId, nodeId, stepId }` | `{ ok: true }`           |
| `SKIP_NODE_TASK`        | `wira-skip-node`     | `{ workspaceId, runId, node }`           | `{ ok: true }`           |

`FinishRunTaskInput` is unchanged; skipped nodes are recorded as they happen, not at the end.

**Runs** (`runs/status.ts`, `runs/events.ts`): `StepStatus` becomes its own enum, `queued | running | succeeded | failed | skipped`; `RunStatus` is unchanged. `RunEvent` adds `step.skipped` (`base` plus `stepId` and `nodeId`). `StepView` picks up the new status through `StepStatus`.

### 2. Engine (`packages/core`)

**`executeGraph(graph, callbacks)`** (`engine/execute.ts`):

```typescript
export interface GraphCallbacks {
  run(node: WorkflowNode, inputs: JsonObject): Promise<NodeResult>;
  skip(node: WorkflowNode): Promise<void>;
}
type Settled = 'succeeded' | 'failed' | 'skipped' | 'blocked';
```

The engine expects a graph that passed `validateGraph`: exactly one trigger (`trigger_count`), and every node reachable from it (`unreachable`). The trigger is then the only node without incoming edges; it runs immediately with `inputs = {}`. Every other node waits until all its parents have settled, then:

1. If any parent is `failed` or `blocked`, the node is **blocked**. It does not run and is not recorded; the run fails, as it does today.
2. An incoming edge is **active** when its source `succeeded` and `(edge.sourceHandle ?? null)` equals the handle the source returned. If no incoming edge is active, the node is **skipped**: the engine awaits `callbacks.skip(node)`. A rejected `skip` makes the node `failed`.
3. Otherwise the node runs with `inputs` = the outputs of every ancestor (transitively upstream node) that succeeded, keyed by node id. A rejected `run` makes it `failed`.

Consequences: after a Condition returns `false`, every node reachable only through `true` is skipped; a Merge runs once each incoming branch has finished or been skipped, and is skipped when all were; a failure anywhere upstream of a Merge blocks it.

The result gains `skippedNodes: string[]` (sorted) next to `outputs` and, on failure, `failedNodes`.

`executeGraph` does not take definitions: handles are on the edges and in the node results.

**Inputs grow with depth.** Each node receives all upstream outputs, and each step row stores its input. Until claim-check lands, deep graphs with large outputs store a lot; fine for the M2 node set.

**`evaluateCondition(parameters, inputs): boolean`** (`engine/condition.ts`), pure, using `readJsonPointer`. A pointer that resolves to nothing gives the value `undefined`, and each operator handles it explicitly:

| Operator      | Rule is true when                                                                  | `undefined` |
| ------------- | ---------------------------------------------------------------------------------- | ----------- |
| `equals`      | deep JSON equality (key order ignored, no type coercion)                            | false       |
| `notEquals`   | `!equals`                                                                          | true        |
| `greaterThan` | both are numbers and the value is greater                                           | false       |
| `lessThan`    | both are numbers and the value is less                                              | false       |
| `contains`    | string contains the string `value`, or array has an element deep-equal to `value`   | false       |
| `exists`      | the value is not `undefined` (`null` exists)                                        | false       |
| `isEmpty`     | `undefined`, `null`, `''`, `[]` or `{}`                                             | true        |

`all` requires every rule to be true, `any` at least one.

**`validateGraph`** (`engine/validate.ts`) gains:

- `invalid_handle`: an edge's `sourceHandle ?? null` is not in the source definition's `outgoing` (a Delay edge with `'true'`, a Condition edge without a handle). Skipped for unknown source types, which already report `unknown_node`.
- `too_many_inputs`: a node whose definition has `incoming: 'one'` has more than one incoming edge.
- The existing "trigger has an incoming edge" check applies to any node with `incoming: 'none'`. It keeps the code `trigger_incoming`.

Validation runs at publish and test-run time only. Versions published before this change keep running as stored.

### 3. Worker (`apps/worker`)

**Registry entries** (`nodes/registry.ts`) become a union, so the interpreter dispatches on the entry rather than on a type string:

```typescript
type RegisteredNode =
  | { definition: NodeDefinition; execution: 'task'; implementation: NodeImplementation }
  | { definition: NodeDefinition; execution: 'sleep'; seconds(parameters: JsonObject): number };
```

**Node implementations** (`nodes/types.ts`) return `Promise<NodeResult>`:

- Manual trigger and Transform return `{ output, handle: null }`.
- Condition (`nodes/condition.ts`): `const result = evaluateCondition(parameters, inputs)`, returns `{ output: { result }, handle: result ? 'true' : 'false' }`.
- Merge (`nodes/merge.ts`): returns `{ output: {}, handle: null }`.
- Delay (`nodes/delay.ts`) is a `sleep` entry: `delaySecondsFor(parameters)` parses `DelayParameters` and returns `delaySeconds(...)`. It has no implementation function; the interpreter does the waiting.

`executeStep` validates `output` against the definition's output schema, stores only `output` in the step row and returns the `NodeResult`. The handle is not stored; skipped rows show which branch was not taken.

**Interpreter** (`hatchet/tasks.ts`):

```typescript
executeGraph(input.graph, {
  run: (node, inputs) =>
    registry.get(node.type, node.typeVersion)?.execution === 'sleep'
      ? runDelay(node, inputs)
      : ctx.spawnChild(runNode, { ...scope, node, inputs, triggerPayload }, { key: `node:${node.id}` }),
  skip: (node) => ctx.spawnChild(skipNode, { ...scope, node }, { key: `skip:${node.id}` }),
});
```

`runDelay` runs inside the interpreter, because a durable task may only spawn children and wait:

1. `ctx.spawnChild(startDelay, { ...scope, node, inputs, triggerPayload }, { key: `node:${node.id}` })` upserts the running step, computes the duration with the registry entry's `seconds(parameters)` and returns `{ stepId, seconds }`. Invalid parameters record a failed step and throw `NonRetryableError`.
2. `ctx.sleepFor(`${seconds}s`)`.
3. `ctx.spawnChild(finishDelay, { ...scope, nodeId: node.id, stepId }, { key: `delay-finish:${node.id}` })` marks the step succeeded with output `{}`.
4. Returns `{ output: {}, handle: null }`.

The interpreter gets `executionTimeout` derived from `MAX_DELAY_SECONDS` (`ceil(MAX/3600) + 2` hours, 170h today; `validateGraph` rejects graphs whose longest chained Delay path exceeds `MAX_DELAY_SECONDS` with `delay_too_long`; child tasks keep their 5-minute timeouts, so a hung child still fails the run quickly) and keeps the SDK's default eviction policy (`DEFAULT_DURABLE_TASK_EVICTION_POLICY` in SDK 1.36.0: `ttl: '15m'`, `allowCapacityEviction: true`), so an interpreter that waits longer than 15 minutes releases its durable slot and replays on wake-up.

**Replay spike first.** The SDK sends `spawnChild` and `sleepFor` through one ordered durable event log. The existing replay test proves concurrent keyed spawns survive eviction; concurrent sleeps (two Delays on parallel branches) are not proven. The first plan task extends the replay test: a durable parent that, under eviction, runs two concurrent branches, each spawning a keyed child, sleeping (2s and 3s) and spawning another, then a join. It must complete with every child run exactly once. If it fails, stop and return to this design; the fallback is a separate `wira-run-delay` durable task per Delay node, spawned with key `node:<id>`, which runs the same three steps alone.

**Step store** (`steps/execute-step.ts`, `steps/db-step-store.ts`):

- `succeedStep` and `failStep` take `StepRef = { workspaceId, runId, nodeId, stepId }`. The in-memory `openSteps` map goes away: a Delay's step starts and finishes in different tasks, possibly on different workers.
- New `skipStep({ workspaceId, runId, node })`: calls `insertSkippedStep` and, only when a row was inserted, appends `step.skipped`. A retried skip task therefore writes neither a second row nor a second event.

**Tasks** `startDelay`, `finishDelay` and `skipNode` are plain tasks with `executionTimeout: '5m'`; `skipNode` and `finishDelay` throw `NonRetryableError` like `runNode`. All new tasks are registered on the worker in `main.ts`.

### 4. Database (`packages/db`)

No migration: `steps.status` is `text`.

- New query `insertSkippedStep(db, workspaceId, { runId, nodeId, nodeType, nodeTypeVersion })`: inserts `status: 'skipped'`, `attempt: 1`, `input`, `output` and `started_at` null, `finished_at` now; `on conflict (run_id, node_id) do nothing`; returns the row or `undefined`.
- `finishStep` keeps its signature (it already scopes by workspace and step id).

### 5. Error handling summary

| Situation                                   | Result                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| Condition pointer resolves to nothing       | The operator's `undefined` column; not an error                            |
| Invalid parameters in a stored snapshot     | Permanent node error, step `failed` (publish validation normally stops it)  |
| Node fails                                  | Downstream nodes blocked (no rows), run `failed` with `failedNodes`         |
| Recording a skip fails                      | That node counts as failed; run `failed`                                    |
| Worker restarts during a Delay              | Hatchet replays the interpreter; keyed children are not re-run; sleep resumes |

## Testing

- **Contracts:** Condition rules require `value` for value operators and reject it for `exists` and `isEmpty`; at least one rule; strict objects. Delay accepts 7 days and rejects 7 days plus a second, zero and fractions; `delaySeconds` per unit. Merge and Delay outputs reject extra keys. Every registered definition declares `incoming` and `outgoing`. `StepStatus` accepts `skipped`; `RunEvent` parses `step.skipped`.
- **Core, `evaluateCondition`:** every operator with a matching value, a non-matching value and `undefined`; `equals` ignores key order and does not coerce `'18'` to `18`; `contains` on strings and arrays; `all` and `any`.
- **Core, `executeGraph`:** the taken branch runs and the other is skipped through to its end; skipping does not cross into nodes that also have an active edge; Merge runs after one finished and one skipped branch, and is skipped when both are skipped; a failure blocks a downstream Merge; inputs include every succeeded ancestor and exclude skipped ones; `skip` is called once per skipped node; a rejected `skip` fails the node; existing linear and fan-out graphs give the same results as before.
- **Core, `validateGraph`:** `invalid_handle` for a named handle on a single-output node and a missing handle on a Condition; `too_many_inputs` on Transform but not on Merge; `trigger_incoming` for any `incoming: 'none'` node.
- **Worker unit:** Condition returns `{ result }` and the matching handle; Merge returns `{}`; Transform and trigger return `handle: null`; `executeStep` returns a `NodeResult` and stores only the output, and rejects a handle the definition does not declare; the delay start and finish functions.
- **Integration (`pnpm test:integration`):**
  - The replay spike above.
  - Database: `insertSkippedStep` inserts once and returns `undefined` on the second call.
  - Step store: a step started by one store instance is finished by another (two processes); `skipStep` twice writes one row and one event.
  - End to end through Hatchet and Postgres: the "done when" workflow with a 2-second Delay. The run succeeds; the Delay step's `finished_at - started_at` is at least 2 seconds; the Transform step is `skipped` with one `step.skipped` event; the Merge step succeeded.
- **Manual check:** see "Done when".

## Docs

- `.cursor/rules/worker-nodes.mdc`: implementations return `{ output, handle }`; a definition declares `incoming` and `outgoing`; waiting nodes are `sleep` registry entries handled by the interpreter, with no implementation function.
- `apps/worker/AGENTS.md`: the interpreter is the only code that sleeps; step start and finish may happen in different tasks, so the step store keeps no in-memory state.
- `packages/db/AGENTS.md`: `insertSkippedStep` is idempotent through the `(run_id, node_id)` index.
- Notion roadmap, after merge: note under M2 that Condition, Merge and Delay run end to end (2a); 2b remains.
