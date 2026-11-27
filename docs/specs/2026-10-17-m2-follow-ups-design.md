# M2 follow-ups: editor polish, Merge data, run list — design

- **Date:** 2026-10-17
- **Milestone:** M2 Frontend graph migration (local, no auth)
- **Status:** Ready for review

## Goal

Small gaps found after stage 3 ("Configure nodes in the editor") and before stage 4 ("Watch runs live"):

1. A new node opens its details panel at once.
2. A new step field starts at a sensible step, and a field can only name steps that are certain to have run.
3. Merge passes on the data of the branch that ran, so nodes after it can read it.
4. The details panel is tidier.
5. Buttons show a pointer cursor.
6. The editor lists a workflow's runs, each expandable to its steps.
7. The node that is running on a test run is highlighted on the canvas.

**Done when:** in the browser, adding a node opens its panel; on `trigger → Condition → (true: Delay / false: Transform A) → Merge → Transform B`, Transform B's step picker offers Trigger, Condition and Merge but neither Delay nor Transform A; a test run on the false branch lets Transform B read `/merge/<field>` from Transform A's output; a test run shows the running node pulsing and appears in the run list with its steps; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.

## Non-goals

- Server-sent events, step status overlays for finished steps, timings on the canvas and the run errors panel. They stay in stage 4.
- Combining the data of branches that run in parallel. The editor cannot create parallel branches (one connection per output), but the engine and the API accept them (see the fan-out fixture). A Merge that sees more than one carried step outputs `{}`; later steps read each parallel branch by its own node id, as they do today.
- Backfilling default steps when a node is connected after its fields were created.
- A beginner or advanced editor mode.
- Run list filters, search, deletion and retention.

## Related ADRs

- **ADR-0017** (parameter forms from JSON Schema): the details panel and the step picker change; the Apply model does not.
- **ADR-0002** (database is the source of truth): the run list and the highlight read runs from our API, never from Hatchet.
- **ADR-0003** (Hatchet interpreter task): unchanged. Merge still runs as a task; it receives one more field.
- **ADR-0016** (test runs): the run list shows test and published runs.

No new ADR. The workflow format, the database schema (apart from a possible index, see section 6) and node versions do not change. Pointer validation gets stricter, which is a rule change inside an existing check.

## Design

### 1. New nodes open their details panel (`apps/web`)

Every `addNode` command (palette click, drag from the palette, the add placeholder on the canvas) selects the new node, so the details panel opens. In `editor-store.ts`, `dispatch` already knows the new node id (it passes it to `commit` for the canvas focus); it also sets `ui.selectedNodeId` and the view selection (`withSelection`).

The details panel replaces the palette while a node is selected. Closing the panel brings the palette back if it was open (`usePaletteVisible` already works this way). Undoing the add clears the selection through the existing `keep()` logic.

### 2. Which steps a field may name

#### 2a. `alwaysRunBefore(graph, nodeId)` (`packages/core`)

New pure function in `engine/`. It returns the ids of the upstream nodes that have run whenever `nodeId` runs, whatever way each branching node goes. A **branching node** is a node with an outgoing edge that has a `sourceHandle` (a Condition). Only branching nodes decide that a step is skipped, so:

1. Take the branching nodes among the ancestors of `nodeId`. Each one has one outcome per distinct handle on its outgoing edges, plus one "other" outcome for a handle with no edge.
2. For every combination of outcomes, mark which nodes run: start at the nodes without incoming edges and follow edges that are active (an edge from a branching node is active only when its handle is the chosen outcome; every other edge is always active).
3. Keep the ancestors that ran in every combination in which `nodeId` ran.

Parallel branches without a Condition between them therefore all count: both ran, so both may be read. Branches separated by a Condition do not.

Cost: the number of combinations is capped at 1024 (`MAX_ASSIGNMENTS`). Above the cap the function returns only the ancestors that lie on every path from the start nodes to `nodeId` (remove the candidate and check whether `nodeId` is still reachable). That answer is stricter but never wrong.

On `trigger → Condition → (Delay | Transform A) → Merge → Transform B`:

| Node | Always runs before it |
| ---- | --------------------- |
| Delay, Transform A | Trigger, Condition |
| Merge | Trigger, Condition |
| Transform B | Trigger, Condition, Merge |

On the fan-out fixture (`trigger → name, contact → merge → join`) the join gets Trigger, name, contact and Merge.

#### 2b. Pointer validation uses it

`validate.ts` keeps reporting `invalid_pointer` when a pointer's first segment is not an ancestor. It also reports a new code, `pointer_may_not_run`, when the first segment is an ancestor that is not in `alwaysRunBefore`. Message: `<node>: <pointer> points at a step that may not have run`. The editor treats it as an error on the field and shows "Points at a step that may not have run"; publish and test runs reject it.

Drafts saved with such pointers are flagged the next time they are validated; there is no migration.

#### 2c. The picker lists only those steps

`apps/web/.../model/ancestors.ts` (`ancestorsOf`) is replaced by a function that returns `alwaysRunBefore` mapped to option labels, ordered left to right as today. A pointer already stored for a step that is no longer allowed stays in the select as "Missing node" (today's behaviour for unknown ids) so it is visible and can be changed.

#### 2d. The default step for a new pointer field

Applies to every newly created pointer field: when a Condition rule gets its operator (that is when its Field is created) and when a new Transform entry is named (that is when its value is created).

Starting at the node, walk back along single-parent edges and take the first node that is not a **utility** node. The Trigger and Merge qualify. If the node has no parent, there is no default and the field stays empty.

**Utility marker.** `NodeDefinition` gets an optional `utility?: boolean`, set to `true` for Condition and Delay. It means "this node has nothing a later step should read". `kind` stays `'trigger' | 'action'`.

The default value is the pointer `/<nodeId>` (whole output); the user types the path. `initialValue` in `packages/core` takes an optional `pointerSeed` (a pointer string) and returns it for a `pointer` field; the form passes it when it creates a field. Adding a node does not need it today: a new Condition starts with no rules and a new Transform with no entries.

On the example graph: Transform A and the Delay default to Trigger (the Condition is utility and is skipped); Transform B defaults to Merge.

### 3. Merge passes on the branch's data

**What it outputs.** The output of the last non-utility step on the branch that ran, looking back no further than the Condition. If that branch has no such step, `{}`. On the example graph the Merge outputs Transform A's data on false runs and `{}` on true runs.

**Engine (`packages/core/engine/execute.ts`).** For every node with an incoming edge, the engine computes `carried: string[]` before running it (only Merge reads it today). For each active incoming edge it walks back from the edge's source:

1. If the node has no result, or returned a named handle (a branching node such as Condition), stop; this branch carries nothing.
2. If the node is utility (Delay), continue to its single parent.
3. Otherwise this node is carried; add its id.

The walk needs to know which nodes are utility, so `GraphCallbacks` gains an optional `isUtility(node: WorkflowNode): boolean` (default: no node is utility), answered from the definitions by the interpreter. `run` receives `{ carried }` as a third argument.

**Contracts (`packages/contracts/runs/tasks.ts`).** `RunNodeInput` gains `carried: z.array(z.string()).default([])`.

**Worker.** `merge` becomes:

- no carried ids: output `{}`;
- one id: output `inputs[id]`;
- more than one: output `{}`. The branches ran in parallel and every one of them can be read by its own node id.

`MergeOutput` changes from strict `{}` to a JSON object. Merge stays version 1: no stored graph can point into a Merge today, so nothing existing breaks. The editor treats Merge as a normal (non-utility) step, which is why it can be a default (see 2d).

**Compatibility.** Runs in flight across the deploy of this change would replay child tasks with the old input shape. Acceptable while everything is local (ADR-0014), as in the control-flow spec.

**Known limit.** Fields can still differ between branches. If one branch's last step outputs `email` and the other's does not, `/merge/email` fails on runs that take the other branch. This is the same as Make's Merge, but it now sits at one visible step.

### 4. Details panel layout (`node-details-panel.tsx`, `parameter-form.tsx`)

From top to bottom:

1. Header: icon, title (`node.name ?? label`) and the close button.
2. Subheader under the title: the node type's display name (for example "Condition"). Hidden when the node has no custom name, because the title already shows it.
3. Description, then the node's problems list (today the "summary" block, moved above Name).
4. Name field.
5. Parameters.
6. Apply, Revert and status.

Removed: the Type and ID rows at the bottom, and the "No settings" text. A node without parameters shows the Name field and the Apply row only.

### 5. Pointer cursor (`apps/web/src/index.css`)

Tailwind v4 no longer sets `cursor: pointer` on buttons. Add to `@layer base`:

```css
button:not(:disabled),
[role='button']:not([aria-disabled='true']),
summary {
  cursor: pointer;
}
```

This covers `Button`, icon buttons, and Radix triggers and menu items that render buttons. jsdom does not apply Tailwind's stylesheet, so there is no unit test; check it in the browser.

### 6. Run list

**API.** `GET /workflows/:id/runs?limit=<1..50, default 20>&before=<cursor>` returns `{ items: RunSummary[], nextCursor: string | null }`, newest first.

`RunSummary` (`packages/contracts/api/runs.ts`): `id`, `workflowVersionId`, `versionKind: 'test' | 'published'`, `version: number | null`, `status`, `error`, `startedAt`, `finishedAt`, `createdAt`. No steps and no trigger payload; those come from the existing `GET /runs/:id` when a row is expanded.

**Database (`packages/db/queries/runs.ts`).** `listRunsForWorkflow(db, workspaceId, workflowId, { limit, before })` joins `runs` to `workflow_versions` on `workflow_version_id` and filters on `workflow_versions.workflow_id` and both `workspace_id` columns. It selects only the summary columns (never `trigger_payload`, which can be 256 KB per run). Keyset pagination on `(created_at, id)` descending; the cursor encodes those two values. Postgres keeps microseconds and JavaScript dates keep milliseconds, so both the ordering and the comparison use `date_trunc('milliseconds', created_at)`; otherwise a row created within the same millisecond could be skipped between pages. `runs` has no index on `workflow_version_id`, so the migration adds one (`pnpm db:generate`; explain the SQL as the migration rule requires). A cursor that cannot be decoded is a 400 (`InvalidInputError`, new in `packages/core/errors.ts`).

**API module.** Route and service in `apps/api/src/modules/runs/`, scoped by `Principal` like the other routes. Unknown workflow: 404.

**Web.** A query for the list that refetches while any listed run is `queued` or `running` (same 1 s interval as `runQuery`). Each row shows status, version label ("Test" or "v3"), started time and duration. Expanding a row fetches the run with `runQuery` and shows each step: node name, status, attempt, duration, and input, output and error as formatted JSON.

**Where it lives.** A Runs panel inside the editor, for that workflow only, opened from a button in the editor header. It takes the place of the node panel or palette while open. Stage 4 replaces the polling with the event stream.

### 7. Running node highlight

No backend change. The editor keeps `activeRunId` in its UI state, set when a test run starts and cleared when the run finishes. A hook reads `runQuery(activeRunId)`, which already polls every second, and collects the node ids of steps with status `running`. The node renders a `data-running` overlay that plays the existing `node-pulse` animation on a loop (the same animation and accent colour as the pulse when a problem is selected).

**Limit.** Steps are seen only if they are running at one of the once-a-second checks. A Transform that takes a few milliseconds will rarely show; a Delay, and later HTTP and AI nodes, will. Stage 4 replaces the polling with the event stream and removes the limit.

## Testing

- **core:** `alwaysRunBefore` (linear chain, diamond, the fan-out fixture, a Condition with one handle connected, nested Conditions, the over-the-cap fallback, a node nothing reaches); `validate` reports `pointer_may_not_run` for a pointer at a branch node after a Merge, accepts one inside the same branch, accepts the fan-out fixture, and keeps `invalid_pointer` for a sibling branch; `executeGraph` computes `carried` for a Merge after a true branch with a Delay, after a false branch with a Transform, with a Condition wired straight to the Merge, and with two active edges.
- **worker:** `merge` with zero, one and two carried ids; `executeStep` passes `carried` to the node.
- **contracts:** `RunNodeInput` default for `carried`; `RunSummary` and the list response.
- **db (integration):** `listRunsForWorkflow` scoping by workspace, ordering and the cursor.
- **api:** the list route (paging, unknown workflow, other workspace).
- **web:** adding a node selects it and opens the panel; the picker lists only always-run steps; new fields start at the default step; panel order and removed rows; the run list renders and expands; a running step marks its node.