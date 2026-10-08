# M1 Track A: Engine slice — design

- **Date:** 2026-10-08
- **Milestone:** M1 Engine core, Track A (local, no auth)
- **Status:** Approved

## Goal

The thinnest path through the whole engine: a workflow graph is saved as a draft, published as an immutable version, run by a Hatchet interpreter, and inspected through the API. It proves the risky part (durable child spawning in Hatchet, with our own run, step and event records) on the simplest graph, before later tracks add retries, claim-check, live streaming and real nodes.

**Done when:** an integration test publishes the `fanOutJoin` fixture through the API, starts a run, and reads back a succeeded run whose steps hold the expected outputs and whose events arrive in order; the `failingBranch` fixture produces a failed run in which the failed node's descendant never started; the replay check (section 4) passes; `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass.

## Scope

M1 is split into three tracks, each with its own spec and plan:

- **Track A (this spec):** contracts, tables, publishing, interpreter, two nodes, run inspection API.
- **Track B:** retries and timeouts, failure handling, claim-check for large outputs and payloads, the server-sent events endpoint.
- **Track C:** HTTP request and AI extract nodes, the `add-node-type` skill.

M1 has no UI and nothing interactive. Engine behaviour is exercised by fixture workflows in tests; the graph editor arrives in M2.

## Non-goals

- Retries, timeouts, cancellation (Track B, or later for cancellation).
- `StorageRef` and claim-check (Track B). Until then, trigger payloads are capped in size.
- Server-sent events (Track B). Track A exposes events through a polling endpoint using the same `seq` cursor.
- HTTP request and AI extract nodes, token and cost columns, the `add-node-type` skill (Track C).
- A data-passing expression language. The transform node uses JSON Pointer field mapping; the language stays an open question for M4.
- Conditional branching (if or switch nodes), ports on edges, per-trigger payload schemas (M3).
- Any change to `apps/web`.

## Related ADRs

- **ADR-0002** (database is source of truth): runs, steps and events are written by our tasks to Postgres; the API reads only from Postgres. Hatchet holds only the interpreter's input and child results.
- **ADR-0003** (Hatchet interpreter task): one generic durable interpreter spawns one child per node; no workflow is registered with Hatchet individually.
- **ADR-0011** (claim-check): not implemented here; the payload size cap keeps large data out of Postgres and Hatchet until Track B.
- **ADR-0014** (local first): no new exposed services; the API and worker gain a Hatchet client pointed at the local Hatchet Lite.

No conflicts with accepted ADRs. A new ADR is needed only if the replay check fails and the execution model has to change.

The Notion data model page says IDs are UUIDv7, while `workspaces` uses `defaultRandom()` (v4). Track A's tables use UUIDv7 as the page says; `workspaces` keeps v4 (section 2).

## Design

### 1. Contracts (`packages/contracts`)

All schemas are Zod; JSON Schema is derived with `z.toJSONSchema`. Free-form data (node parameters, trigger payloads, node inputs and outputs) uses `JsonObject = z.record(z.string(), z.json())` rather than `unknown`: it is stored as JSONB and passed through Hatchet, whose task inputs and outputs must be JSON objects.

**`workflow/graph.ts`**

```typescript
export const WorkflowNode = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  typeVersion: z.number().int().positive(),
  name: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()),
});

export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
});

export const WorkflowGraph = z.object({
  formatVersion: z.literal(1),
  nodes: z.array(WorkflowNode),
  edges: z.array(WorkflowEdge),
});
```

Edges have no ports in M1. M2 maps the existing editor's model onto this format through an adapter, not the other way round.

**`nodes/definition.ts`** describes a node type: `type`, `version`, `kind` (`trigger` or `action`), `displayName`, and Zod schemas for `parameters` and `output`. One file per node type:

- `nodes/manual-trigger.ts`, `manual-trigger@1`: no parameters; its output is the run's trigger payload.
- `nodes/transform.ts`, `transform@1`: parameters `{ fields: Record<string, string> }`, where each value is a JSON Pointer (RFC 6901) into the node's inputs. Output: an object with one key per field.

**Node inputs.** A node receives `inputs`, an object keyed by upstream node id holding each upstream node's output, for example `{ "trigger": { "email": "a@b.c" }, "name": { "first": "Ada" } }`. A transform maps `{ "email": "/trigger/email" }`. A trigger node receives `{}`. A pointer that resolves to nothing fails the step permanently.

**`runs/`**

- `RunStatus` and `StepStatus`: `queued | running | succeeded | failed`.
- `RunEvent`: a versioned discriminated union on `type`: `run.started`, `step.started`, `step.succeeded`, `step.failed`, `run.succeeded`, `run.failed`. Every event carries `runId`, `seq` and `occurredAt`; step events add `stepId` and `nodeId`.
- `InterpreterInput`: `{ workspaceId, runId, graph, triggerPayload }`, plus the interpreter and child task names as constants, so the API and worker share one definition.

**`api/`**: request and response schemas for the endpoints in section 3, including `StartRunInput { triggerPayload: Record<string, unknown> }`.

### 2. Data model (`packages/db`)

Every table has `id`, `workspace_id` (not null, references `workspaces`, indexed), `created_at` and `updated_at`. JSONB columns are typed with `$type<...>()` from contracts.

**IDs are UUIDv7**, generated in `packages/db` with `uuid().primaryKey().$defaultFn(() => uuidv7())` from the `uuid` package. Time-ordered keys keep inserts at the end of the primary-key index, which matters for the append-heavy `runs`, `steps` and `run_events`. Generating them in Node rather than with Postgres 18's `uuidv7()` keeps migrations free of version-specific SQL, so WIRA still installs on older managed Postgres (ADR-0001). `$defaultFn` only applies to inserts made through Drizzle, which is every insert, since only `packages/db` talks to Postgres. `workspaces` keeps its v4 default; both share the `uuid` type.

No query relies on ID order for correctness. Lists order by `created_at` (with `id` only as a tiebreaker), and events by `seq`, so switching the generator later stays a one-line change.

| Table | Columns |
|---|---|
| `workflows` | `name`, `draft_graph` (`WorkflowGraph`), `latest_version` (int, default 0) |
| `workflow_versions` | `workflow_id`, `version` (int), `graph` (`WorkflowGraph`), `published_at`; unique `(workflow_id, version)`; immutable, no update query exists |
| `runs` | `workflow_version_id`, `status`, `trigger_payload` (JSONB), `hatchet_run_id` (nullable), `error` (JSONB, nullable), `last_event_seq` (int, default 0), `started_at`, `finished_at` |
| `steps` | `run_id`, `node_id`, `node_type`, `node_type_version`, `status`, `attempt`, `input`, `output`, `error` (JSONB, nullable), `started_at`, `finished_at`; unique `(run_id, node_id)` |
| `run_events` | `run_id`, `step_id` (nullable), `seq` (int), `type`, `payload` (`RunEvent`); unique `(run_id, seq)`; append-only |

**Version numbers.** Publishing runs in one transaction: `UPDATE workflows SET latest_version = latest_version + 1 WHERE id = $1 AND workspace_id = $2 RETURNING latest_version`, then inserts the version with that number. The row lock serializes concurrent publishes of the same workflow, so both succeed with distinct numbers. The unique constraint is a backstop.

**Event order.** Each event takes its `seq` from `UPDATE runs SET last_event_seq = last_event_seq + 1 ... RETURNING last_event_seq` in the same transaction as the event insert. Concurrent steps get a gap-free order per run, which Track B's event stream resumes from.

### 3. API (`apps/api`)

Two modules in the existing `routes.ts`, `service.ts`, `repo.ts` layout, registered in `app.ts`. Every query is scoped by `principal.workspaceId`.

**`workflows`**

| Endpoint | Behaviour |
|---|---|
| `POST /workflows` | `{ name, graph? }` → 201. Without a graph, the draft is an empty graph. |
| `GET /workflows`, `GET /workflows/:id` | List and read, including the draft. |
| `PUT /workflows/:id/draft` | Replaces the draft. Checked only against the `WorkflowGraph` shape; drafts may be incomplete. |
| `POST /workflows/:id/versions` | Validates the draft with `core` (section 4); 422 with issues on failure, otherwise 201 with the new version. |
| `GET /workflows/:id/versions`, `GET /workflow-versions/:id` | List and read snapshots. |

**`runs`**

| Endpoint | Behaviour |
|---|---|
| `POST /workflow-versions/:id/runs` | `{ triggerPayload }`, a JSON object up to 256 KB (413 above). Inserts a `queued` run, launches the interpreter, stores `hatchet_run_id`, returns 202 with the run. |
| `GET /runs/:id` | The run with its steps: status, input, output, error, timings. |
| `GET /runs/:id/events?after=<seq>` | Events with `seq` greater than `after`, in order. |

**Launching.** The runs service depends on a `RunLauncher` interface: `launch(input: InterpreterInput): Promise<{ hatchetRunId: string }>`. The Hatchet implementation lives in `apps/api/src/hatchet/` and enqueues without waiting. Route tests inject a fake, matching the existing `buildApp` plus `app.inject` style. If launching fails, the run is marked `failed` with the error and the API returns 503.

The API never reads run state from Hatchet.

**Errors.** `NotFoundError` exists in `core`. Track A adds `InvalidGraphError` (422, carries a list of issues) and maps both in the existing error handler. The 413 comes from Fastify's body limit on the run route.

**Config.** `HATCHET_CLIENT_TOKEN` becomes required in the API and worker configs, validated at startup, alongside `HATCHET_CLIENT_TLS_STRATEGY` (`tls`, `mtls` or `none`; default `tls`, and `.env.example` sets `none` for Hatchet Lite). Both are passed to `HatchetClient.init` explicitly. `.env.example` and the worker's `AGENTS.md` drop "optional until M1".

### 4. Engine logic (`packages/core/src/engine/`)

Framework-free and browser-safe, so M2's editor can reuse the validation.

**`validateGraph(graph, definitions)`** returns a list of issues, empty when valid:

- exactly one node of kind `trigger`, with no incoming edges;
- unique node and edge ids; every edge's `source` and `target` exist; no self-loops or duplicate edges;
- no cycles;
- every node reachable from the trigger;
- every `type@typeVersion` is a known definition, and its `parameters` parse against the definition's schema.

**`executeGraph(graph, spawn)`** schedules a valid graph. `spawn(node, inputs)` returns the node's output or throws. Each node gets one memoized promise that awaits its upstream nodes' promises, then calls `spawn`. The result awaits all node promises. A node starts as soon as all of its own upstream nodes finish; independent branches run in parallel; nothing uses `Promise.race`. The trigger payload doesn't pass through `executeGraph`; the worker's `spawn` adds it to every `run-node` input.

When a node fails, its descendants are skipped (no step is created for them) and independent branches carry on. The result is `failed`, naming the failed nodes, if any node failed; otherwise `succeeded` with each node's output. Whether a node runs therefore depends only on its own ancestors' results, never on which branch finished first, which keeps the set of spawns identical on replay. (A "stop everything on the first failure" rule would depend on completion order, which can differ on replay.)

`executeGraph` runs inside a durable task, so it must be deterministic: no clock, randomness, I/O or iteration over anything whose order can vary. Its only effects go through `spawn`.

**Fixtures** (`core/src/engine/fixtures.ts`, typed `WorkflowGraph` exports used by unit and integration tests):

- `fanOutJoin`: `trigger` (payload `{ firstName, lastName, email }`) → `name` (`{ first: "/trigger/firstName", last: "/trigger/lastName" }`) and `contact` (`{ email: "/trigger/email" }`) in parallel → `join` (`{ first: "/name/first", email: "/contact/email" }`).
- `failingBranch`: as above, but `contact` maps `/trigger/phone`, which the payload doesn't have.

### 5. Worker (`apps/worker`)

**Hatchet tasks** (`src/hatchet/`, the only files importing the Hatchet SDK):

- `interpreter` (durable task, `executionTimeout: '1h'`; Hatchet's default is 60 s). Input `InterpreterInput`. Calls `start-run`, then `executeGraph` with a `spawn` that calls `ctx.spawnChild(runNode, input, { key: 'node:' + node.id })`, then `finish-run` with the outcome. It does no I/O and nothing non-deterministic itself, as Hatchet requires of durable tasks. The key must go through `ctx.spawnChild`'s `key` option: in SDK 1.36, `task.run(input, { childKey })` inside a durable task forwards to the durable context, which reads only `key`, so the `childKey` would be dropped.
- `start-run`: sets the run to `running` with `started_at`, emits `run.started`.
- `run-node`: inserts or updates the step (`running`, `attempt`, `input`), emits `step.started`; looks up the node in the registry, parses parameters, calls the implementation, parses the output; writes `succeeded` with the output and emits `step.succeeded`, returning the output. On error, writes `failed` with the error, emits `step.failed`, and throws `NonRetryableError`.
- `finish-run`: sets `succeeded` or `failed` with `finished_at` and the error, emits `run.succeeded` or `run.failed`.

The stable key gives every child an identity that doesn't depend on spawn order, which can change on replay because completion order can.

The step logic of `run-node` lives in `src/steps/execute-step.ts` behind a `StepStore` interface, so it is unit-tested without Hatchet or Postgres; the task file only maps errors to `NonRetryableError`.

**Nodes** (`src/nodes/`): `registry.ts` maps `type@version` to definition and implementation; `manual-trigger.ts` and `transform.ts` with tests. An implementation is `(parameters, inputs, ctx) => Promise<output>`, `ctx = { workspaceId, runId, stepId, triggerPayload }`. Implementations don't import Hatchet. They throw `PermanentNodeError` or `RetryableNodeError` from `core`; in Track A, `run-node` maps both to `NonRetryableError`, and Track B adds retries.

**Startup.** `main.ts` connects to Postgres (`DATABASE_URL` joins the worker config) and Hatchet, registers the four tasks on one worker, logs `[worker] ready` once the worker is registered, and stops the worker and closes the database on `SIGINT` and `SIGTERM`.

### 6. Replay check

The first implementation task, before anything else is built on Hatchet. SDK `1.36.0` requires engine `v0.80.0` or later for durable eviction (`MinEngineVersion.DURABLE_EVICTION`); Hatchet Lite is pinned at `v0.110.7`.

An integration test registers a durable parent with a 2-second eviction TTL and three children, all in the test process:

1. The parent spawns `slow` (4 s) and then `fast` (0.5 s) with keys, so the second-spawned child finishes first.
2. It then spawns `join` (4 s) with both results. While it waits, the TTL evicts it; when `join` finishes, Hatchet restores it and replays the event log.
3. Pass: the parent returns `{ slow: 'slow', fast: 'fast', join: 'slow+fast' }`, each child ran exactly once, and no `NonDeterminismError` was raised.

Eviction forces a real replay without killing the worker. If the check fails, the fallback is to keep per-node scheduling but serialize spawns in a fixed order, and to record the change in a new ADR.

## Testing

**Unit (`pnpm test`)**

- Contract schemas: valid and invalid graphs, events, run input.
- `validateGraph`: one case per rule in section 4.
- `executeGraph` with a fake `spawn`: both branches start before either finishes; `join` starts only after both; its inputs are keyed by upstream id; a failure skips the failed node's descendants while an independent branch still runs.
- `manual-trigger` and `transform`: success, a missing pointer, invalid parameters.
- API routes with fake repos and launcher: create, save draft, publish (201, 422 with issues), start run (202, 404, 413, 503 when launching fails), read run and events.

**Integration (`pnpm test:integration`, needs `docker compose up -d`)**

- Two concurrent publishes of one workflow get versions 1 and 2.
- Concurrent event writes for one run get `seq` 1..n with no gaps or duplicates.
- End to end, in a new `e2e` workspace package: the test starts the API and the worker as child processes (apps can't import each other) and talks to the API over HTTP. Publish `fanOutJoin`, start a run, poll `GET /runs/:id` until it finishes: run `succeeded`, four steps `succeeded`, `join` output `{ first, email }`, events in `seq` order starting with `run.started` and ending with `run.succeeded`. Then `failingBranch`: run `failed`, `contact` `failed`, `name` `succeeded`, no `join` step.
- The replay check (section 6).

## Risks

- **Hatchet replay semantics** (medium): covered by the replay check, run first.
- **Hatchet Lite and SDK version mismatch** (low): confirmed in the first task; pin both.
- **End-to-end tests are slow or flaky** (medium): one worker per test file, polling with a timeout, unique workflow names per test.
