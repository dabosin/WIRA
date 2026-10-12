# M2: Editor on the API — design

- **Date:** 2026-10-12
- **Milestone:** M2 Frontend graph migration (local, no auth)
- **Status:** Approved

## Goal

Replace the editor's localStorage repository with the API. The editor autosaves drafts (graph and node positions) to Postgres, publishes versions, and test-runs the current draft from the header.

**Done when:** with `docker compose up -d` and `pnpm dev`, I can create a workflow, edit it, reload and see the same graph and positions; a second tab editing the same workflow gets a conflict instead of silently overwriting; a trigger-only workflow publishes ("Published · v1") and its test run ends with "Run succeeded"; publishing a graph with a Condition node lists its issues; `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass.

## Scope

This is the second of five M2 specs. Remaining M2 work, each with its own spec:

1. Definition-driven palette and parameter forms; definitions and worker implementations for Condition, Merge and Delay (the interpreter follows Condition branches); validation feedback in the editor.
2. Server-sent events endpoint and the run viewer on the canvas.
3. HTTP request and AI extract nodes; the `add-node-type` skill.

Until (1) lands, publish and test runs reject graphs that contain Condition, Merge or Delay (`unknown_node`). The editor shows those issues; it does not try to fix them.

## Non-goals

- Payload editor for the manual trigger. Test runs send `{}`.
- Run viewer, run list, step output display. The run toast only shows the final status.
- Viewport persistence on the server. The viewport stays in localStorage (`wira.viewport.<workflowId>`), as a per-user preference.
- Importing workflows from localStorage. Existing local data is dropped.
- Renaming or deleting workflows. Version history UI and rollback.
- Production triggers (schedules, webhooks). They arrive in M3 and will only run published versions.
- Content-hash deduplication of test snapshots across all history (only the newest is reused).

## Related ADRs

- **ADR-0002** (database is source of truth): unchanged; run status comes from `GET /runs/:id`.
- **ADR-0003** (Hatchet interpreter task): unchanged; the interpreter still runs a version snapshot. Test snapshots are version rows.
- **ADR-0014** (local first): unchanged; everything binds to localhost.
- **ADR-0015** (frontend stack and editor state): the editor store still owns the open document; TanStack Query holds server data.
- **New ADR-0016** (test runs and layout): test runs execute frozen draft snapshots stored in `workflow_versions` with `kind = 'test'`; node positions are stored as a layout next to the executable graph, not inside it.

## Design

### 1. Contracts

**New, `packages/contracts/src/workflow/layout.ts`:**

```typescript
export const XYPosition = z.object({ x: z.number(), y: z.number() });
export const WorkflowLayout = z.object({ positions: z.record(z.string(), XYPosition) });
export const emptyLayout: WorkflowLayout = { positions: {} };
```

`WorkflowLayout` is an object, not a bare map, so the viewport or notes can be added later without breaking stored data. `WorkflowGraph` does not change; `formatVersion` stays `1`.

**`packages/contracts/src/api/workflows.ts`:**

```typescript
CreateWorkflowInput = { name, graph?: WorkflowGraph, layout?: WorkflowLayout }
WorkflowSummary     = { id, name, latestVersion, nodeCount, createdAt, updatedAt }
WorkflowDetail      = WorkflowSummary & {
  draftGraph: WorkflowGraph,
  draftLayout: WorkflowLayout,
  draftRevision: number,          // int ≥ 0
  hasUnpublishedChanges: boolean,
}
SaveDraftInput   = { graph: WorkflowGraph, layout: WorkflowLayout, baseRevision: number }
PatchLayoutInput = { positions: Record<string, XYPosition> }

WorkflowVersionSummary = discriminatedUnion('kind', [
  { kind: 'published', id, workflowId, version: number, publishedAt: datetime, createdAt },
  { kind: 'test',      id, workflowId, createdAt },
])
WorkflowVersionDetail  = each variant & { graph: WorkflowGraph, layout: WorkflowLayout }
PublishedVersionDetail = the published variant of WorkflowVersionDetail (returned by publish)
WorkflowVersionList    = PublishedVersionSummary[]
```

`hasUnpublishedChanges` is `true` when no version is published, or when the draft graph differs from the latest published graph. Layout is ignored.

`StartRunRequest`, `RunView` and `InvalidGraphResponse` are unchanged. `ErrorResponse` is reused for 409.

### 2. Database

One migration, generated with `pnpm db:generate`:

| Table               | Change                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `workflows`         | add `draft_layout jsonb not null default '{"positions":{}}'`, `draft_revision integer not null default 0`        |
| `workflow_versions` | add `kind text not null default 'published'`, `layout jsonb not null default '{"positions":{}}'`; `version` and `published_at` drop `not null`; check constraint `workflow_versions_kind_check`: `(kind = 'published' and version is not null and published_at is not null) or (kind = 'test' and version is null and published_at is null)` |

Adding columns with constant defaults does not rewrite the tables; dropping `not null` does not either; the check constraint scans `workflow_versions` once while holding a lock (small table, local only). No data is lost: existing rows become published versions with an empty layout. The unique index on `(workflow_id, version)` stays; Postgres treats nulls as distinct, so test rows do not collide.

**Queries (`packages/db/src/queries/workflows.ts`):**

- `insertWorkflow` takes `draftLayout`.
- `findWorkflow` and `listWorkflows` also return `hasUnpublishedChanges` (a left join on the latest published version, `draft_graph is distinct from graph`; jsonb equality ignores key order) and `nodeCount` (`jsonb_array_length(draft_graph->'nodes')`). They return a row type that extends `WorkflowRow` with those two fields.
- `saveDraft(db, workspaceId, workflowId, { graph, layout, baseRevision })`: one `update ... set draft_graph, draft_layout, draft_revision = draft_revision + 1, updated_at = now() where id and workspace_id and draft_revision = baseRevision returning`. Returns the updated row (with the two computed fields), or `undefined` when nothing matched.
- `patchDraftLayout(db, workspaceId, workflowId, positions)`: one `update` statement that merges `positions` into `draft_layout->'positions'`, keeping only keys that are node ids in `draft_graph->'nodes'`. It does not change `draft_revision` or `updated_at`. Returns whether a row matched.
- `publishDraft` copies `draft_layout` into the version (`kind = 'published'`).
- `freezeTestSnapshot(db, workspaceId, workflowId, { graph, layout })`: takes the graph the service validated (as `publishDraft` does), so a save landing between validation and freezing cannot slip an unvalidated graph into a run. In a transaction it locks the workflow row; if the newest `kind = 'test'` version of that workflow has an equal graph (jsonb equality; layout is ignored, as for `hasUnpublishedChanges`), returns it unchanged; otherwise inserts a new `kind = 'test'` version with the given graph and layout and `version` and `published_at` null. Returns `undefined` when the workflow does not exist. A reused snapshot keeps the layout it was frozen with: it has the same node ids, possibly in older positions.
- `listVersions` returns only `kind = 'published'`, ordered by `version`.

`publishDraft`, `freezeTestSnapshot` and `appendRunEvent` are the only queries that create version rows or increment counters; `saveDraft` is the only one that increments `draft_revision`. `packages/db/AGENTS.md` is updated to say so.

### 3. API

| Endpoint                         | Behaviour                                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `POST /workflows`                | Accepts `layout`; defaults to the empty layout.                                                                   |
| `PUT /workflows/:id/draft`       | Saves if `baseRevision` matches. 200 `WorkflowDetail`; 409 `ErrorResponse` (`code: 'conflict'`); 404.             |
| `PATCH /workflows/:id/layout`    | New. Merges positions. 204; 404.                                                                                  |
| `POST /workflows/:id/versions`   | Unchanged apart from copying the layout. 201; 404; 422 with issues.                                               |
| `GET /workflows/:id/versions`    | Published versions only.                                                                                          |
| `GET /workflow-versions/:id`     | Either kind.                                                                                                      |
| `POST /workflows/:id/test-runs`  | New. Body `StartRunRequest`. 202 `RunView`; 404; 413; 422 with issues; 503 when launching fails.                  |
| `POST /workflow-versions/:id/runs` | Unchanged; accepts either kind.                                                                                 |

- **Layout keys.** The draft PUT drops positions whose key is not a node id in the submitted graph, so stored layouts never name missing nodes (the layout PATCH does the same in SQL). Nodes without a position are allowed (section 4, "Nodes without positions").
- **Conflict.** When `saveDraft` returns `undefined`, the service checks whether the workflow exists: missing is `NotFoundError`, present is a new `ConflictError` in `packages/core/src/errors.ts` (`code: 'conflict'`), mapped to 409 by the existing error handler.
- **Test runs** live in the runs module. `RunService.startTest(principal, workflowId, input)` loads the workflow, validates its draft with `validateGraph` (throws `InvalidGraphError`, 422), calls `freezeTestSnapshot`, then shares a private `launch(principal, version, input)` with `start`. The run repo gets the workflow and snapshot queries it needs. The draft is read on the server, so the web app must have saved before calling (section 4).
- Routes keep the module rules: schemas from contracts, the principal's workspace id, no inline Zod.

### 4. Web: repository and draft saver

**Repository** (`features/workflows/repository/workflow-repository.ts`), replacing `stored-workflow.ts`:

```typescript
interface WorkflowRepository {
  list(): Promise<WorkflowSummary[]>;
  get(id: string): Promise<WorkflowDetail | null>;
  create(input: CreateWorkflowInput): Promise<WorkflowDetail>;
  saveDraft(id: string, input: SaveDraftInput): Promise<WorkflowDetail>;
  patchLayout(id: string, input: PatchLayoutInput): Promise<void>;
  publish(id: string): Promise<PublishedVersionDetail>;
  startTestRun(id: string, input: StartRunRequest): Promise<RunView>;
  getRun(id: string): Promise<RunView>;
}
```

- `api-repository.ts`: the app default. Uses a new `requestJson(method, path, { body, schema })` in `src/api.ts` that throws `ApiError { status, body }` for non-2xx responses (body parsed as JSON when possible). The repository maps 404 and 400 (an id that is not a UUID) on `get` to `null`, 409 on `saveDraft` to `DraftConflictError`, and 422 on `publish` and `startTestRun` to `InvalidGraphApiError { issues }` (parsed with `InvalidGraphResponse`). Every success body is parsed with its contract schema.
- `test/in-memory-repository.ts`: a fake with the same behaviour (revisions, conflicts, layout merge, publish, test runs that finish on the next `getRun`), used by component and page tests.
- `local-storage-repository.ts`, its test and `stored-workflow.ts` are deleted. `repository-context.tsx` defaults to the API repository.
- `newWorkflowDocument()` (in `editor/model/`) returns the seeded trigger graph and its layout; the create dialog sends both.
- Query options and mutations in `queries.ts` switch to the contract types. `workflowQuery` keeps `staleTime: Infinity` and `gcTime: 0` in the editor.

**Draft saver** (`features/workflows/repository/draft-saver.ts`), plain TypeScript:

```typescript
type SaveStatus = 'saved' | 'saving' | 'error' | 'conflict';

interface DraftSaver {
  save(document: EditorDocument): void;
  flush(): Promise<void>;
  getStatus(): SaveStatus;
  subscribe(listener: () => void): () => void;
  hasUnsavedChanges(): boolean;
}

function createDraftSaver(options: {
  repository: WorkflowRepository;
  workflowId: string;
  confirmed: EditorDocument;     // the document the editor opened with
  revision: number;              // WorkflowDetail.draftRevision
  onSaved?: (detail: WorkflowDetail) => void;  // after a successful PUT
}): DraftSaver;
```

- **State:** `confirmed` (the last document the server acknowledged; the client's own object, so graph identity can be compared), `revision`, `pending` (the newest unsent document, or none) and at most one request in flight.
- **Sending:** `save` replaces `pending` and starts sending if idle. Each send takes `pending` and compares it with `confirmed`:
  - same `graph` object: `patchLayout` with the positions whose `x` or `y` differ (no request if none differ);
  - different `graph` object: `saveDraft({ graph, layout: { positions }, baseRevision: revision })`.
  Positions only change on their own when the node set is unchanged, so a patch never names a deleted node. When a send finishes and `pending` holds a newer document, the next send starts.
- **Success:** `confirmed` becomes the sent document; a PUT also takes `revision` from the response and calls `onSaved`, which writes the detail into the query cache (badge) and invalidates the list.
- **Failure:** status `error`; `confirmed` is unchanged and the failed document goes back to `pending` unless a newer one arrived. The next `save` or `flush` retries; because `confirmed` did not move, a graph change is always retried as a full PUT.
- **Conflict (409):** status `conflict`; no further requests are sent.
- **`flush()`:** resolves when nothing is pending or in flight and the status is `saved`; retries an `error` first; rejects if the retry fails or the status is `conflict`.
- **`hasUnsavedChanges()`** is true while something is pending or in flight; the editor page registers a `beforeunload` warning while it is true.

**Nodes without positions.** A stored layout may lack positions for some or all nodes. This happens for every workflow that existed before this migration (`draft_layout` defaults to empty), for workflows created through the API without `layout` (hand-written M1 graphs, curl, tests, seeds; later imports, templates and generated workflows), and for versions published before the migration. The editor keeps handling it in the browser:

- The editor page builds the document from `draftGraph` and `draftLayout.positions`. The saver's `confirmed` is that document as stored; the store applies `withFallbackPositions` on top, as today.
- Opening a workflow writes nothing. The fallback layout is deterministic, so every open shows the same arrangement.
- The first save sends the fallback positions too: a patch compares every position with `confirmed`, which has none for those nodes, and a PUT always sends the full layout.
- The run viewer (later spec) uses the same fallback for snapshots without positions.

The server does not compute positions; moving the fallback layout to `packages/core` is not needed while every reader is the web app.

**Editor store.** `EditorDeps` becomes `{ save(document: EditorDocument): void; createId? }`. `commit` calls `deps.save(next.document)`. `persist()`, the save sequence counter and `saveStatus` are removed from the store; save status is read from the saver with `useSyncExternalStore` through a `useSaveStatus()` hook provided next to the store. Commands, undo, redo, the view and `model/` are unchanged.

The editor page creates the saver once per opened workflow (`useState` initialiser, like the store) and passes `save: (document) => saver.save(document)` to the store.

### 5. Web: header, Publish and Run

Header, left to right: back link, name, then save status, publish badge, **Publish**, **Run**, **Nodes**.

- **Save status:** "Saving…", "Saved", "Couldn't save" (danger) or "Changed elsewhere" with a **Reload** button (reloads the page).
- **Publish badge** (from the workflow query): "Not published" when `latestVersion` is 0, "Unpublished changes" when `hasUnpublishedChanges`, otherwise "Published · v{latestVersion}".
- **Publish:** `await saver.flush()`, then `repository.publish`. Success: toast "Published version {n}" and refetch the workflow query (the editor keeps its document; only header data changes). `InvalidGraphApiError`: toast "Can't publish" with up to five issue messages and "and N more". A failed flush: toast "Save the workflow before publishing" with the save error. Disabled while publishing or in `conflict`.
- **Run:** `await saver.flush()`, then `repository.startTestRun(id, { triggerPayload: {} })`, then a run toast. The toast renders `RunToast`, which polls `runQuery(id)` with TanStack Query every second until `succeeded` or `failed`, showing "Running…", "Run succeeded" or "Run failed: {error.message}". `InvalidGraphApiError`: the same issue toast as Publish, titled "Can't run". 503: "Couldn't start the run. Is the worker running?". Disabled while starting or in `conflict`.
- The `Toaster` must render inside `QueryClientProvider` so `RunToast` can use queries; the plan checks where it is mounted.

**List page** reads `WorkflowSummary` (`name`, `nodeCount`, `updatedAt`); the table and the create dialog keep their behaviour.

### 6. Error handling summary

| Situation                         | Result                                                                  |
| --------------------------------- | ----------------------------------------------------------------------- |
| Network or 5xx on save            | "Couldn't save"; next edit, Publish or Run retries                      |
| 409 on save                       | "Changed elsewhere" + Reload; saving stops; Publish and Run disabled     |
| 422 on publish or test run        | Toast listing graph issues                                              |
| 503 on test run                   | Toast pointing at the worker; run row is marked failed by the API       |
| Workflow 404 on open              | Existing not-found state                                                |
| Unsaved changes on leaving        | Browser `beforeunload` prompt                                           |

## Testing

- **Contracts:** `WorkflowLayout` parsing; the version union for both kinds; `SaveDraftInput` requires `baseRevision`.
- **Core:** `ConflictError` has `code: 'conflict'`.
- **Database integration (`*.int.test.ts`):** the migration applies on a fresh database; `saveDraft` with a stale revision updates nothing and with the current one increments it; `patchDraftLayout` merges, drops unknown ids and leaves revision and `updated_at` alone; `publishDraft` copies the layout; `freezeTestSnapshot` reuses the newest test snapshot when the graph is equal (also after a layout-only change, keeping the old layout) and creates a new one when the graph changed; `listVersions` excludes test snapshots; `hasUnpublishedChanges` is true before publishing, false right after, true after a graph change, false after a layout-only change; `nodeCount`.
- **API routes** (fake repos and launcher, `app.inject`): draft 200, 409, 404, and positions for unknown node ids dropped; layout 204, 404; test runs 202, 404, 422, 503; versions list shows published only; create with layout.
- **Draft saver** (most web coverage): a move sends a patch with only the changed positions; a move back to the confirmed position sends nothing; a structural change sends a PUT with the current base revision and the next PUT uses the returned revision; undoing a move patches and undoing an add PUTs; a failed PUT followed by a move sends a PUT; saves during a request collapse into one request with the newest document; 409 stops all requests; `flush` resolves when idle, retries after an error, rejects on conflict; `hasUnsavedChanges`; with a `confirmed` document missing positions, the first move patches the moved node and every fallback position.
- **API repository** (stubbed `fetch`): status mapping (404 → `null`, 409 → `DraftConflictError`, 422 → `InvalidGraphApiError`, others → `ApiError`); responses parsed with contract schemas.
- **Editor store:** an accepted command calls `deps.save` once with the new document; a rejected one does not; undo and redo call it.
- **Editor page:** a workflow with an empty layout opens with every node placed by the fallback layout and sends no request until the first edit.
- **Components** (in-memory repository): Publish success toast and badge change; Publish issue toast; Run toast ends with "Run succeeded"; "Changed elsewhere" after a conflict disables Publish and Run; list rows show the node count.
- **Manual check:** see "Done when", plus: drag nodes and confirm in the network panel that moves send `PATCH /layout` and adds send `PUT /draft`; stop the worker and confirm the 503 toast; create a workflow with `curl` and a graph only (or open one created in M1), confirm it opens laid out, move a node, reload, and confirm every position persisted.

## Docs

- `docs/adr/0016-test-runs-and-layout.md` (new) and its row in `docs/adr/README.md`.
- `apps/web/AGENTS.md`: workflows come from the API through `WorkflowRepository`; saves go through the draft saver, never directly from components; Publish and Run flush first.
- `apps/api/AGENTS.md`: test runs live in the runs module and freeze the draft first.
- `packages/db/AGENTS.md`: the queries that create version rows and increment counters (section 2).
- Notion roadmap, after merge: tick "Audit the existing graph code", "Move it into `apps/web`" (done by the first M2 spec) and "Serialise the graph to and from WIRA's workflow format; save drafts; publish versions".
