# M2: Editor on the API — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The editor autosaves drafts and node positions to the API, publishes versions and test-runs the current draft; localStorage is gone.

**Architecture:** Postgres gains `workflows.draft_layout` / `draft_revision` and version rows of `kind` `published` or `test`. The API adds a revision-checked draft PUT, a merging layout PATCH and `POST /workflows/:id/test-runs`. In the web app a `DraftSaver` sends one request at a time, choosing PATCH or PUT by comparing the document with the last one the server confirmed; the editor store only calls `deps.save(document)`.

**Tech Stack:** Drizzle ORM 0.45 and drizzle-kit 0.31 on Postgres, Fastify 5 with `@fastify/type-provider-zod`, Zod 4, React 19, TanStack Query 5, Zustand 5, sonner 2, Vitest with happy-dom and Testing Library.

**Spec:** `docs/specs/2026-10-12-m2-editor-api-design.md`. Read it before starting.

## Global Constraints

- **Before every commit, stop and ask the user to review the changes.** Commit only after they approve.
- Schemas come from `packages/contracts`; never define a Zod schema inline in a route or hand-write a type that a schema already gives.
- Every query takes `workspaceId`; routes use `request.principal.workspaceId`.
- `packages/core` imports no framework code and no `node:*`.
- `apps/web` imports only `@wira/contracts` and `@wira/core` from the workspace; use relative imports.
- `apps/web/src/features/workflows/editor/model/` imports only `@wira/contracts` and files in that folder.
- Every document change in the editor still goes through `dispatch`, `undo` or `redo`; components never call the repository to save.
- Never edit an existing migration. Generate the new one with `pnpm --filter @wira/db db:generate`, then read the SQL.
- Colours come from theme tokens; no hex values in components.
- DOM tests start with `// @vitest-environment happy-dom`. Run one test file with `pnpm test <path>`; integration tests with `pnpm test:integration <path>` (needs `docker compose up -d`).
- Error copy, exactly: "Couldn't save", "Changed elsewhere", "Saving…", "Saved", "Not published", "Unpublished changes", "Published · v{n}", "Published version {n}", "Can't publish", "Can't run", "Running…", "Run succeeded", "Run failed: {message}", "Couldn't start the run. Is the worker running?", "Save the workflow before publishing", "Save the workflow before running", "Reload".

## File structure

Created:

- `packages/contracts/src/workflow/layout.ts` (+ test), `packages/contracts/src/api/no-content.ts`
- `packages/core/src/workflow/layout.ts` (+ test)
- `packages/db/drizzle/0002_*.sql` (generated), `packages/db/src/queries/workflows.int.test.ts`
- `docs/adr/0016-test-runs-and-layout.md`
- `apps/web/src/features/workflows/repository/`: `workflow-repository.ts`, `api-repository.ts` (+ test), `draft-saver.ts` (+ test)
- `apps/web/src/features/workflows/editor/model/new-workflow.ts` (+ test)
- `apps/web/src/features/workflows/editor/store/draft-saver-context.tsx`
- `apps/web/src/features/workflows/editor/`: `save-status.tsx`, `publish-badge.tsx`, `header-actions.tsx` (+ test), `run-toast.tsx`, `action-errors.tsx` (+ test)
- `apps/web/src/test/in-memory-repository.ts`

Modified: contracts `index.ts`, `api/workflows.ts`; core `errors.ts`, `index.ts`; db schema `workflows.ts`, `workflow-versions.ts`, `queries/workflows.ts`, `queries/engine.int.test.ts`; api `errors.ts`, `modules/workflows/*`, `modules/runs/*`, `app.test.ts`; web `api.ts`, `api.test.ts`, `repository/queries.ts`, `repository/queries.test.ts`, `repository/repository-context.tsx`, `list/workflows-table.tsx`, `list/workflows-page.test.tsx`, `editor/editor-page.tsx`, `editor/editor-page.test.tsx`, `editor/editor-header.tsx`, `editor/store/editor-store.ts`, `editor/store/editor-store.test.ts`, `test/render-app.tsx`; `AGENTS.md` files of web, api and db; `docs/adr/README.md`.

Deleted: `apps/web/src/features/workflows/repository/local-storage-repository.ts` (+ test), `stored-workflow.ts`. (`src/test/memory-storage.ts` stays: the viewport test uses it.)

---

### Task 1: Layout schema, conflict error and position filter

**Files:**

- Create: `packages/contracts/src/workflow/layout.ts`, `packages/contracts/src/workflow/layout.test.ts`, `packages/contracts/src/api/no-content.ts`
- Create: `packages/core/src/workflow/layout.ts`, `packages/core/src/workflow/layout.test.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/contracts/src/api/workflows.ts`, `packages/core/src/errors.ts`, `packages/core/src/errors.test.ts`, `packages/core/src/index.ts`

**Interfaces:**

- Produces: `XYPosition`, `WorkflowLayout`, `emptyLayout`, `PatchLayoutInput`, `NoContent` (contracts); `ConflictError`, `keepKnownPositions(graph, layout): WorkflowLayout` (core).

- [ ] **Step 1: Write the failing contract test**

`packages/contracts/src/workflow/layout.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { PatchLayoutInput } from '../api/workflows';
import { WorkflowLayout, emptyLayout } from './layout';

describe('WorkflowLayout', () => {
  it('parses positions keyed by node id', () => {
    const layout = { positions: { trigger: { x: 0, y: 12 } } };
    expect(WorkflowLayout.parse(layout)).toEqual(layout);
  });

  it('accepts the empty layout', () => {
    expect(WorkflowLayout.parse(emptyLayout)).toEqual({ positions: {} });
  });

  it('rejects a position without y', () => {
    expect(WorkflowLayout.safeParse({ positions: { trigger: { x: 1 } } }).success).toBe(false);
  });
});

describe('PatchLayoutInput', () => {
  it('takes a positions map', () => {
    const input = { positions: { delay: { x: 24, y: 0 } } };
    expect(PatchLayoutInput.parse(input)).toEqual(input);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test packages/contracts/src/workflow/layout.test.ts`
Expected: FAIL, cannot resolve `./layout`.

- [ ] **Step 3: Add the schemas**

`packages/contracts/src/workflow/layout.ts`:

```typescript
import { z } from 'zod';

export const XYPosition = z.object({ x: z.number(), y: z.number() });
export type XYPosition = z.infer<typeof XYPosition>;

export const WorkflowLayout = z.object({
  positions: z.record(z.string().min(1), XYPosition),
});
export type WorkflowLayout = z.infer<typeof WorkflowLayout>;

export const emptyLayout: WorkflowLayout = { positions: {} };
```

`packages/contracts/src/api/no-content.ts`:

```typescript
import { z } from 'zod';

/** Response schema for 204 replies, which have no body. */
export const NoContent = z.undefined();
```

In `packages/contracts/src/api/workflows.ts`, add the import and the schema at the end:

```typescript
import { WorkflowLayout } from '../workflow/layout';

export const PatchLayoutInput = z.object({ positions: WorkflowLayout.shape.positions });
export type PatchLayoutInput = z.infer<typeof PatchLayoutInput>;
```

In `packages/contracts/src/index.ts`, after `export * from './workflow/graph';` add `export * from './workflow/layout';`, and after `export * from './api/error';` add `export * from './api/no-content';`.

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm test packages/contracts/src/workflow/layout.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Write the failing core tests**

`packages/core/src/workflow/layout.test.ts`:

```typescript
import type { WorkflowGraph } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { keepKnownPositions } from './layout';

const graph: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

describe('keepKnownPositions', () => {
  it('drops positions of nodes that are not in the graph', () => {
    const layout = { positions: { trigger: { x: 0, y: 0 }, ghost: { x: 12, y: 12 } } };
    expect(keepKnownPositions(graph, layout)).toEqual({ positions: { trigger: { x: 0, y: 0 } } });
  });

  it('allows nodes without a position', () => {
    expect(keepKnownPositions(graph, { positions: {} })).toEqual({ positions: {} });
  });
});
```

Append to `packages/core/src/errors.test.ts` (and add `ConflictError` to its import list):

```typescript
describe('ConflictError', () => {
  it('is a DomainError with the conflict code', () => {
    const error = new ConflictError('Workflow abc was changed by another save');
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Workflow abc was changed by another save');
  });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `pnpm test packages/core/src/workflow/layout.test.ts packages/core/src/errors.test.ts`
Expected: FAIL, `./layout` missing and `ConflictError` not exported.

- [ ] **Step 7: Implement**

`packages/core/src/workflow/layout.ts`:

```typescript
import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';

export function keepKnownPositions(graph: WorkflowGraph, layout: WorkflowLayout): WorkflowLayout {
  const ids = new Set(graph.nodes.map((node) => node.id));
  return {
    ...layout,
    positions: Object.fromEntries(Object.entries(layout.positions).filter(([id]) => ids.has(id))),
  };
}
```

Append to `packages/core/src/errors.ts`:

```typescript
export class ConflictError extends DomainError {
  override readonly code = 'conflict';

  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
```

In `packages/core/src/index.ts` add `export * from './workflow/layout';`.

- [ ] **Step 8: Run tests, typecheck and lint**

Run: `pnpm test packages/contracts packages/core && pnpm typecheck && pnpm lint`
Expected: all pass.

- [ ] **Step 9: Ask the user to review, then commit**

```bash
git add packages/contracts packages/core
git commit -m "feat: add workflow layout schema and conflict error"
```

---

### Task 2: Draft layout, revisions and version kinds (database and workflow API)

**Files:**

- Modify: `packages/db/src/schema/workflows.ts`, `packages/db/src/schema/workflow-versions.ts`, `packages/db/src/queries/workflows.ts`, `packages/db/src/queries/engine.int.test.ts`
- Create: `packages/db/drizzle/0002_*.sql` (generated), `packages/db/src/queries/workflows.int.test.ts`
- Modify: `packages/contracts/src/api/workflows.ts`
- Modify: `apps/api/src/errors.ts`, `apps/api/src/modules/workflows/repo.ts`, `service.ts`, `routes.ts`, `apps/api/src/app.test.ts`
- Create: `docs/adr/0016-test-runs-and-layout.md`; modify `docs/adr/README.md`

**Interfaces:**

- Consumes: Task 1 (`WorkflowLayout`, `emptyLayout`, `PatchLayoutInput`, `NoContent`, `ConflictError`, `keepKnownPositions`).
- Produces (db): `WorkflowWithState = WorkflowRow & { hasUnpublishedChanges: boolean; nodeCount: number }`; `insertWorkflow(db, ws, { name, draftGraph, draftLayout })`; `findWorkflow`/`listWorkflows` return `WorkflowWithState`; `saveDraft(db, ws, id, { graph, layout, baseRevision }): Promise<WorkflowWithState | undefined>`; `patchDraftLayout(db, ws, id, positions): Promise<boolean>`; `publishDraft(db, ws, id, { graph, layout })`; `WorkflowVersionRow` gains `kind: 'published' | 'test'`, `layout`, nullable `version` and `publishedAt`.
- Produces (contracts): `WorkflowSummary.nodeCount`; `WorkflowDetail.{draftLayout, draftRevision, hasUnpublishedChanges}`; `SaveDraftInput { graph, layout, baseRevision }`; `PublishedVersionSummary`, `TestSnapshotSummary`, `WorkflowVersionSummary`, `PublishedVersionDetail`, `TestSnapshotDetail`, `WorkflowVersionDetail`; `WorkflowVersionList = PublishedVersionSummary[]`.
- Produces (api): `PUT /workflows/:id/draft` (200/404/409), `PATCH /workflows/:id/layout` (204/404); `app.test.ts` exports nothing but its `fakeWorkflowRepo` now returns `FakeWorkflowRepo = WorkflowRepo & { workflowRows: WorkflowRow[]; versionRows: WorkflowVersionRow[] }` (Task 3 uses it).

- [ ] **Step 1: Change the schema**

`packages/db/src/schema/workflows.ts`, full file:

```typescript
import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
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
    draftLayout: jsonb('draft_layout').$type<WorkflowLayout>().notNull().default({ positions: {} }),
    draftRevision: integer('draft_revision').notNull().default(0),
    latestVersion: integer('latest_version').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('workflows_workspace_id_idx').on(table.workspaceId)],
);

export type WorkflowRow = typeof workflows.$inferSelect;
```

`packages/db/src/schema/workflow-versions.ts`, full file:

```typescript
import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';
import { workflows } from './workflows';

export type WorkflowVersionKind = 'published' | 'test';

export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id),
    kind: text('kind').$type<WorkflowVersionKind>().notNull().default('published'),
    version: integer('version'),
    graph: jsonb('graph').$type<WorkflowGraph>().notNull(),
    layout: jsonb('layout').$type<WorkflowLayout>().notNull().default({ positions: {} }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('workflow_versions_workspace_id_idx').on(table.workspaceId),
    uniqueIndex('workflow_versions_workflow_id_version_idx').on(table.workflowId, table.version),
    check(
      'workflow_versions_kind_check',
      sql`(kind = 'published' and version is not null and published_at is not null) or (kind = 'test' and version is null and published_at is null)`,
    ),
  ],
);

export type WorkflowVersionRow = typeof workflowVersions.$inferSelect;
```

- [ ] **Step 2: Generate and read the migration**

Run: `pnpm --filter @wira/db db:generate`
Expected: a new `packages/db/drizzle/0002_<name>.sql` plus snapshot and journal updates. Open the SQL. It must contain only these statements (order may differ, but the check constraint must come after `kind` is added):

```sql
ALTER TABLE "workflow_versions" ALTER COLUMN "version" DROP NOT NULL;
ALTER TABLE "workflow_versions" ALTER COLUMN "published_at" DROP NOT NULL;
ALTER TABLE "workflow_versions" ADD COLUMN "kind" text DEFAULT 'published' NOT NULL;
ALTER TABLE "workflow_versions" ADD COLUMN "layout" jsonb DEFAULT '{"positions":{}}'::jsonb NOT NULL;
ALTER TABLE "workflows" ADD COLUMN "draft_layout" jsonb DEFAULT '{"positions":{}}'::jsonb NOT NULL;
ALTER TABLE "workflows" ADD COLUMN "draft_revision" integer DEFAULT 0 NOT NULL;
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_kind_check" CHECK (...);
```

Constant defaults and `DROP NOT NULL` do not rewrite tables; the check scans `workflow_versions` once; nothing is dropped. If drizzle-kit emits anything else (a table rewrite, a dropped column), stop and report it.

Apply it: `pnpm db:migrate`. Expected: exits 0.

- [ ] **Step 3: Write the failing query tests**

`packages/db/src/queries/workflows.int.test.ts`:

```typescript
import { randomUUID } from 'node:crypto';
import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { runs, workflowVersions, workflows, workspaces } from '../schema/index';
import {
  findWorkflow,
  insertWorkflow,
  listVersions,
  listWorkflows,
  patchDraftLayout,
  publishDraft,
  saveDraft,
} from './workflows';
import { ensureWorkspace } from './workspaces';

const triggerOnly: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

const withTransform: WorkflowGraph = {
  formatVersion: 1,
  nodes: [
    ...triggerOnly.nodes,
    { id: 'shape', type: 'transform', typeVersion: 1, parameters: { fields: { a: '/trigger/a' } } },
  ],
  edges: [{ id: 'e1', source: 'trigger', target: 'shape' }],
};

const layout: WorkflowLayout = { positions: { trigger: { x: 0, y: 0 } } };

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required; copy the variables from .env.example into .env.local');
}

const { db, close } = createDb(url);
const createdIds: string[] = [];

async function workflow(graph: WorkflowGraph = triggerOnly) {
  const workspaceId = randomUUID();
  createdIds.push(workspaceId);
  await ensureWorkspace(db, { id: workspaceId, name: 'Test workspace' });
  const row = await insertWorkflow(db, workspaceId, {
    name: 'Test',
    draftGraph: graph,
    draftLayout: layout,
  });
  return { workspaceId, row };
}

beforeAll(async () => {
  await runMigrations(db);
});

afterAll(async () => {
  if (createdIds.length > 0) {
    await db.delete(runs).where(inArray(runs.workspaceId, createdIds));
    await db.delete(workflowVersions).where(inArray(workflowVersions.workspaceId, createdIds));
    await db.delete(workflows).where(inArray(workflows.workspaceId, createdIds));
    await db.delete(workspaces).where(inArray(workspaces.id, createdIds));
  }
  await close();
});

describe('workflow drafts', () => {
  it('creates a workflow at revision 0 with unpublished changes and a node count', async () => {
    const { row } = await workflow(withTransform);
    expect(row).toMatchObject({
      draftRevision: 0,
      draftLayout: layout,
      hasUnpublishedChanges: true,
      nodeCount: 2,
    });
  });

  it('saves with the current revision and increments it', async () => {
    const { workspaceId, row } = await workflow();
    const saved = await saveDraft(db, workspaceId, row.id, {
      graph: withTransform,
      layout,
      baseRevision: 0,
    });
    expect(saved).toMatchObject({ draftRevision: 1, draftGraph: withTransform, nodeCount: 2 });
  });

  it('ignores a save against a stale revision', async () => {
    const { workspaceId, row } = await workflow();
    await saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 });

    const stale = await saveDraft(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout,
      baseRevision: 0,
    });

    expect(stale).toBeUndefined();
    expect((await findWorkflow(db, workspaceId, row.id))?.draftGraph).toEqual(withTransform);
  });

  it('merges layout patches, drops unknown ids and leaves revision and updatedAt alone', async () => {
    const { workspaceId, row } = await workflow(withTransform);

    const matched = await patchDraftLayout(db, workspaceId, row.id, {
      shape: { x: 324, y: 0 },
      ghost: { x: 1, y: 1 },
    });

    expect(matched).toBe(true);
    const found = await findWorkflow(db, workspaceId, row.id);
    expect(found?.draftLayout).toEqual({
      positions: { trigger: { x: 0, y: 0 }, shape: { x: 324, y: 0 } },
    });
    expect(found?.draftRevision).toBe(0);
    expect(found?.updatedAt).toEqual(row.updatedAt);
  });

  it('reports a layout patch for a missing workflow', async () => {
    const { workspaceId } = await workflow();
    expect(await patchDraftLayout(db, workspaceId, randomUUID(), {})).toBe(false);
  });

  it('tracks unpublished changes against the latest published graph only', async () => {
    const { workspaceId, row } = await workflow();
    const state = async () => (await findWorkflow(db, workspaceId, row.id))?.hasUnpublishedChanges;

    await publishDraft(db, workspaceId, row.id, { graph: triggerOnly, layout });
    expect(await state()).toBe(false);

    await patchDraftLayout(db, workspaceId, row.id, { trigger: { x: 48, y: 0 } });
    expect(await state()).toBe(false);

    await saveDraft(db, workspaceId, row.id, { graph: withTransform, layout, baseRevision: 0 });
    expect(await state()).toBe(true);

    await publishDraft(db, workspaceId, row.id, { graph: withTransform, layout });
    expect(await state()).toBe(false);
    const [listed] = await listWorkflows(db, workspaceId);
    expect(listed).toMatchObject({ hasUnpublishedChanges: false, nodeCount: 2 });
  });

  it('copies the layout into a published version', async () => {
    const { workspaceId, row } = await workflow();
    const version = await publishDraft(db, workspaceId, row.id, { graph: triggerOnly, layout });
    expect(version).toMatchObject({ kind: 'published', version: 1, layout });
    expect((await listVersions(db, workspaceId, row.id)).map((item) => item.version)).toEqual([1]);
  });
});
```

Also update `packages/db/src/queries/engine.int.test.ts` to the new signatures:

- every `insertWorkflow(db, …, { name: …, draftGraph: fanOutJoin })` gains `draftLayout: { positions: {} }`;
- every `publishDraft(db, workspaceId, workflow.id, fanOutJoin)` becomes `publishDraft(db, workspaceId, workflow.id, { graph: fanOutJoin, layout: { positions: {} } })`;
- `saveDraft(db, workspaceId, workflow.id, emptyGraph)` becomes `saveDraft(db, workspaceId, workflow.id, { graph: emptyGraph, layout: { positions: {} }, baseRevision: 0 })`, and the same for the call with `firstWorkspaceId`.

- [ ] **Step 4: Run them to verify they fail**

Run: `pnpm test:integration packages/db/src/queries/workflows.int.test.ts`
Expected: FAIL (TypeScript errors on the new arguments, or missing `patchDraftLayout`).

- [ ] **Step 5: Implement the queries**

`packages/db/src/queries/workflows.ts`, full file:

```typescript
import type { WorkflowGraph, WorkflowLayout, XYPosition } from '@wira/contracts';
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  workflowVersions,
  workflows,
  type WorkflowRow,
  type WorkflowVersionRow,
} from '../schema/index';

export type WorkflowWithState = WorkflowRow & {
  hasUnpublishedChanges: boolean;
  nodeCount: number;
};

const latestPublishedGraph = sql`(
  select ${workflowVersions.graph} from ${workflowVersions}
  where ${workflowVersions.workflowId} = ${workflows.id}
    and ${workflowVersions.kind} = 'published'
  order by ${workflowVersions.version} desc
  limit 1
)`;

// jsonb equality ignores key order; layout is deliberately not compared.
const withState = {
  ...getTableColumns(workflows),
  hasUnpublishedChanges: sql<boolean>`${workflows.draftGraph} is distinct from ${latestPublishedGraph}`,
  nodeCount: sql<number>`jsonb_array_length(${workflows.draftGraph} -> 'nodes')::int`,
};

export async function insertWorkflow(
  db: Database,
  workspaceId: string,
  input: { name: string; draftGraph: WorkflowGraph; draftLayout: WorkflowLayout },
): Promise<WorkflowWithState> {
  const [row] = await db
    .insert(workflows)
    .values({
      workspaceId,
      name: input.name,
      draftGraph: input.draftGraph,
      draftLayout: input.draftLayout,
    })
    .returning(withState);
  return row!;
}

export async function listWorkflows(
  db: Database,
  workspaceId: string,
): Promise<WorkflowWithState[]> {
  return db
    .select(withState)
    .from(workflows)
    .where(eq(workflows.workspaceId, workspaceId))
    .orderBy(asc(workflows.createdAt), asc(workflows.id));
}

export async function findWorkflow(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowWithState | undefined> {
  const rows = await db
    .select(withState)
    .from(workflows)
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}

/** Returns undefined when the workflow is missing or `baseRevision` is stale. */
export async function saveDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout; baseRevision: number },
): Promise<WorkflowWithState | undefined> {
  const [row] = await db
    .update(workflows)
    .set({
      draftGraph: input.graph,
      draftLayout: input.layout,
      draftRevision: sql`${workflows.draftRevision} + 1`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(workflows.id, workflowId),
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.draftRevision, input.baseRevision),
      ),
    )
    .returning(withState);
  return row;
}

/** Merges positions of nodes that exist in the draft graph. Does not touch the revision. */
export async function patchDraftLayout(
  db: Database,
  workspaceId: string,
  workflowId: string,
  positions: Record<string, XYPosition>,
): Promise<boolean> {
  const rows = await db
    .update(workflows)
    .set({
      draftLayout: sql`jsonb_set(
        ${workflows.draftLayout},
        '{positions}',
        coalesce(${workflows.draftLayout} -> 'positions', '{}'::jsonb) || coalesce((
          select jsonb_object_agg(patch.key, patch.value)
          from jsonb_each(${JSON.stringify(positions)}::jsonb) as patch
          where exists (
            select 1 from jsonb_array_elements(${workflows.draftGraph} -> 'nodes') as node
            where node ->> 'id' = patch.key
          )
        ), '{}'::jsonb)
      )`,
    })
    .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
    .returning({ id: workflows.id });
  return rows.length > 0;
}

export async function publishDraft(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout },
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
        kind: 'published',
        version: workflow.latestVersion,
        graph: input.graph,
        layout: input.layout,
        publishedAt: new Date(),
      })
      .returning();
    return version;
  });
}

export async function listVersions(
  db: Database,
  workspaceId: string,
  workflowId: string,
): Promise<WorkflowVersionRow[]> {
  return db
    .select()
    .from(workflowVersions)
    .where(
      and(
        eq(workflowVersions.workflowId, workflowId),
        eq(workflowVersions.workspaceId, workspaceId),
        eq(workflowVersions.kind, 'published'),
      ),
    )
    .orderBy(asc(workflowVersions.version));
}

export async function findVersion(
  db: Database,
  workspaceId: string,
  versionId: string,
): Promise<WorkflowVersionRow | undefined> {
  const rows = await db
    .select()
    .from(workflowVersions)
    .where(and(eq(workflowVersions.id, versionId), eq(workflowVersions.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}
```

- [ ] **Step 6: Run the integration tests**

Run: `pnpm test:integration packages/db`
Expected: PASS, including `engine.int.test.ts`.

- [ ] **Step 7: Change the workflow API contracts**

`packages/contracts/src/api/workflows.ts`, full file:

```typescript
import { z } from 'zod';
import { ErrorResponse } from './error';
import { GraphIssue, WorkflowGraph } from '../workflow/graph';
import { WorkflowLayout } from '../workflow/layout';

const timestamps = { createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const CreateWorkflowInput = z.object({
  name: z.string().min(1),
  graph: WorkflowGraph.optional(),
  layout: WorkflowLayout.optional(),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInput>;

export const WorkflowSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  latestVersion: z.number().int().nonnegative(),
  nodeCount: z.number().int().nonnegative(),
  ...timestamps,
});
export type WorkflowSummary = z.infer<typeof WorkflowSummary>;

export const WorkflowDetail = WorkflowSummary.extend({
  draftGraph: WorkflowGraph,
  draftLayout: WorkflowLayout,
  draftRevision: z.number().int().nonnegative(),
  hasUnpublishedChanges: z.boolean(),
});
export type WorkflowDetail = z.infer<typeof WorkflowDetail>;

export const SaveDraftInput = z.object({
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  baseRevision: z.number().int().nonnegative(),
});
export type SaveDraftInput = z.infer<typeof SaveDraftInput>;

export const PatchLayoutInput = z.object({ positions: WorkflowLayout.shape.positions });
export type PatchLayoutInput = z.infer<typeof PatchLayoutInput>;

const versionBase = { id: z.uuid(), workflowId: z.uuid(), createdAt: z.iso.datetime() };

export const PublishedVersionSummary = z.object({
  kind: z.literal('published'),
  ...versionBase,
  version: z.number().int().positive(),
  publishedAt: z.iso.datetime(),
});
export type PublishedVersionSummary = z.infer<typeof PublishedVersionSummary>;

export const TestSnapshotSummary = z.object({ kind: z.literal('test'), ...versionBase });
export type TestSnapshotSummary = z.infer<typeof TestSnapshotSummary>;

export const WorkflowVersionSummary = z.discriminatedUnion('kind', [
  PublishedVersionSummary,
  TestSnapshotSummary,
]);
export type WorkflowVersionSummary = z.infer<typeof WorkflowVersionSummary>;

const versionContent = { graph: WorkflowGraph, layout: WorkflowLayout };

export const PublishedVersionDetail = PublishedVersionSummary.extend(versionContent);
export type PublishedVersionDetail = z.infer<typeof PublishedVersionDetail>;

export const TestSnapshotDetail = TestSnapshotSummary.extend(versionContent);
export type TestSnapshotDetail = z.infer<typeof TestSnapshotDetail>;

export const WorkflowVersionDetail = z.discriminatedUnion('kind', [
  PublishedVersionDetail,
  TestSnapshotDetail,
]);
export type WorkflowVersionDetail = z.infer<typeof WorkflowVersionDetail>;

export const InvalidGraphResponse = ErrorResponse.extend({ issues: z.array(GraphIssue) });
export type InvalidGraphResponse = z.infer<typeof InvalidGraphResponse>;

export const WorkflowList = z.array(WorkflowSummary);
export const WorkflowVersionList = z.array(PublishedVersionSummary);
```

- [ ] **Step 8: Write the failing API tests**

In `apps/api/src/app.test.ts`:

1. Change the imports at the top to:

```typescript
import type { InterpreterInput, WorkflowDetail, WorkflowGraph } from '@wira/contracts';
import { createLocalPrincipal, fanOutJoin } from '@wira/core';
import type {
  RunEventRow,
  RunRow,
  WorkflowRow,
  WorkflowVersionRow,
  WorkflowWithState,
  WorkspaceRow,
} from '@wira/db';
```

2. Replace `fakeWorkflowRepo` and `emptyWorkflowRepo` with:

```typescript
type FakeWorkflowRepo = WorkflowRepo & {
  workflowRows: WorkflowRow[];
  versionRows: WorkflowVersionRow[];
};

function fakeWorkflowRepo(
  workflows: WorkflowRow[],
  versions: WorkflowVersionRow[] = [],
): FakeWorkflowRepo {
  const workflowRows = [...workflows];
  const versionRows = [...versions];

  function withState(row: WorkflowRow): WorkflowWithState {
    const latest = versionRows
      .filter((version) => version.workflowId === row.id && version.kind === 'published')
      .sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
    return {
      ...row,
      nodeCount: row.draftGraph.nodes.length,
      hasUnpublishedChanges:
        !latest || JSON.stringify(latest.graph) !== JSON.stringify(row.draftGraph),
    };
  }

  function findRow(wsId: string, workflowId: string) {
    return workflowRows.find((row) => row.workspaceId === wsId && row.id === workflowId);
  }

  return {
    workflowRows,
    versionRows,
    create: async (wsId, input) => {
      const row: WorkflowRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        name: input.name,
        draftGraph: input.draftGraph,
        draftLayout: input.draftLayout,
        draftRevision: 0,
        latestVersion: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workflowRows.push(row);
      return withState(row);
    },
    list: async (wsId) =>
      workflowRows
        .filter((row) => row.workspaceId === wsId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(withState),
    find: async (wsId, workflowId) => {
      const row = findRow(wsId, workflowId);
      return row && withState(row);
    },
    saveDraft: async (wsId, workflowId, input) => {
      const row = findRow(wsId, workflowId);
      if (!row || row.draftRevision !== input.baseRevision) return undefined;
      row.draftGraph = input.graph;
      row.draftLayout = input.layout;
      row.draftRevision += 1;
      row.updatedAt = timestamp;
      return withState(row);
    },
    patchLayout: async (wsId, workflowId, positions) => {
      const row = findRow(wsId, workflowId);
      if (!row) return false;
      const known = new Set(row.draftGraph.nodes.map((node) => node.id));
      const kept = Object.entries(positions).filter(([id]) => known.has(id));
      row.draftLayout = {
        positions: { ...row.draftLayout.positions, ...Object.fromEntries(kept) },
      };
      return true;
    },
    publish: async (wsId, workflowId, input) => {
      const row = findRow(wsId, workflowId);
      if (!row) return undefined;
      row.latestVersion += 1;
      row.updatedAt = timestamp;
      const version: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        kind: 'published',
        version: row.latestVersion,
        graph: structuredClone(input.graph),
        layout: structuredClone(input.layout),
        publishedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      versionRows.push(version);
      return version;
    },
    listVersions: async (wsId, workflowId) =>
      versionRows
        .filter(
          (row) =>
            row.workspaceId === wsId && row.workflowId === workflowId && row.kind === 'published',
        )
        .sort((a, b) => (a.version ?? 0) - (b.version ?? 0)),
    findVersion: async (wsId, versionId) =>
      versionRows.find((row) => row.workspaceId === wsId && row.id === versionId),
  };
}

function emptyWorkflowRepo(): FakeWorkflowRepo {
  return fakeWorkflowRepo([]);
}
```

3. In `appWith`, type the parameter as `workflowRepo: FakeWorkflowRepo = emptyWorkflowRepo()`.

4. In `workflowRepoWithPublishedVersion`, add `draftLayout: { positions: {} }, draftRevision: 0,` to the workflow row and `kind: 'published', layout: { positions: {} },` to the version row.

5. Replace the whole `describe('workflows API', …)` block with:

```typescript
describe('workflows API', () => {
  const layout = { positions: { trigger: { x: 0, y: 0 } } };

  async function createWorkflow(payload: object = { name: 'Leads' }): Promise<WorkflowDetail> {
    const created = await app!.inject({ method: 'POST', url: '/workflows', payload });
    expect(created.statusCode).toBe(201);
    return created.json() as WorkflowDetail;
  }

  function saveDraft(id: string, payload: object) {
    return app!.inject({ method: 'PUT', url: `/workflows/${id}/draft`, payload });
  }

  it('creates a workflow with an empty draft graph and layout', async () => {
    app = appWith([localWorkspace]);

    expect(await createWorkflow()).toMatchObject({
      name: 'Leads',
      latestVersion: 0,
      nodeCount: 0,
      draftGraph: { formatVersion: 1, nodes: [], edges: [] },
      draftLayout: { positions: {} },
      draftRevision: 0,
      hasUnpublishedChanges: true,
    });
  });

  it('creates a workflow with a layout, keeping only positions of its nodes', async () => {
    app = appWith([localWorkspace]);

    const created = await createWorkflow({
      name: 'Leads',
      graph: fanOutJoin,
      layout: { positions: { ...layout.positions, ghost: { x: 1, y: 1 } } },
    });

    expect(created.draftLayout).toEqual(layout);
    expect(created.nodeCount).toBe(4);
  });

  it('saves a draft against the current revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();
    const graph = fanOutJoin satisfies WorkflowGraph;

    const saved = await saveDraft(id, { graph, layout, baseRevision: 0 });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ draftGraph: graph, draftLayout: layout, draftRevision: 1 });
    const fetched = await app.inject({ method: 'GET', url: `/workflows/${id}` });
    expect(fetched.json()).toMatchObject({ id, draftGraph: graph, draftRevision: 1 });
  });

  it('drops positions of nodes that are not in the saved graph', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();

    const saved = await saveDraft(id, {
      graph: fanOutJoin,
      layout: { positions: { ...layout.positions, ghost: { x: 1, y: 1 } } },
      baseRevision: 0,
    });

    expect((saved.json() as WorkflowDetail).draftLayout).toEqual(layout);
  });

  it('rejects a draft saved against an old revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow();
    await saveDraft(id, { graph: fanOutJoin, layout, baseRevision: 0 });

    const stale = await saveDraft(id, { graph: fanOutJoin, layout, baseRevision: 0 });

    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: `Workflow ${id} was changed by another save`,
    });
  });

  it('returns 404 when saving the draft of an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await saveDraft(missingId, { graph: fanOutJoin, layout, baseRevision: 0 });

    expect(response.statusCode).toBe(404);
  });

  it('patches layout positions without changing the revision', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Leads', graph: fanOutJoin, layout });

    const patched = await app.inject({
      method: 'PATCH',
      url: `/workflows/${id}/layout`,
      payload: { positions: { name: { x: 324, y: 0 }, ghost: { x: 1, y: 1 } } },
    });

    expect(patched.statusCode).toBe(204);
    expect(patched.body).toBe('');
    const fetched = (await app.inject({ method: 'GET', url: `/workflows/${id}` })).json();
    expect(fetched).toMatchObject({
      draftRevision: 0,
      draftLayout: { positions: { trigger: { x: 0, y: 0 }, name: { x: 324, y: 0 } } },
    });
  });

  it('returns 404 when patching the layout of an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({
      method: 'PATCH',
      url: `/workflows/${missingId}/layout`,
      payload: { positions: {} },
    });

    expect(response.statusCode).toBe(404);
  });

  it('publishes a valid draft as version 1 with its layout', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Fan-out', graph: fanOutJoin, layout });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      kind: 'published',
      workflowId: id,
      version: 1,
      graph: fanOutJoin,
      layout,
    });
    const fetched = (await app.inject({ method: 'GET', url: `/workflows/${id}` })).json();
    expect(fetched).toMatchObject({ latestVersion: 1, hasUnpublishedChanges: false });
  });

  it('rejects publishing an empty draft', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Empty' });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string }> };
    expect(body.issues.some((issue) => issue.code === 'trigger_count')).toBe(true);
  });

  it('returns 404 for an unknown workflow', async () => {
    app = appWith([localWorkspace]);
    const missingId = '00000000-0000-4000-8000-000000000099';

    const response = await app.inject({ method: 'GET', url: `/workflows/${missingId}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ message: `Workflow ${missingId} not found` });
  });

  it('increments the published version and lists published versions', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({ name: 'Versioned', graph: fanOutJoin });
    await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ version: 2 });
    const listed = await app.inject({ method: 'GET', url: `/workflows/${id}/versions` });
    expect((listed.json() as Array<{ version: number }>).map((item) => item.version)).toEqual([
      1, 2,
    ]);
  });
});
```

- [ ] **Step 9: Run them to verify they fail**

Run: `pnpm test apps/api/src/app.test.ts`
Expected: FAIL (type errors in the repo and service, missing PATCH route, no 409 handling).

- [ ] **Step 10: Implement the API changes**

`apps/api/src/modules/workflows/repo.ts`, full file:

```typescript
import type { WorkflowGraph, WorkflowLayout, XYPosition } from '@wira/contracts';
import {
  findVersion,
  findWorkflow,
  insertWorkflow,
  listVersions,
  listWorkflows,
  patchDraftLayout,
  publishDraft,
  saveDraft,
  type Database,
  type WorkflowVersionRow,
  type WorkflowWithState,
} from '@wira/db';

export interface WorkflowRepo {
  create(
    workspaceId: string,
    input: { name: string; draftGraph: WorkflowGraph; draftLayout: WorkflowLayout },
  ): Promise<WorkflowWithState>;
  list(workspaceId: string): Promise<WorkflowWithState[]>;
  find(workspaceId: string, workflowId: string): Promise<WorkflowWithState | undefined>;
  saveDraft(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout; baseRevision: number },
  ): Promise<WorkflowWithState | undefined>;
  patchLayout(
    workspaceId: string,
    workflowId: string,
    positions: Record<string, XYPosition>,
  ): Promise<boolean>;
  publish(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout },
  ): Promise<WorkflowVersionRow | undefined>;
  listVersions(workspaceId: string, workflowId: string): Promise<WorkflowVersionRow[]>;
  findVersion(workspaceId: string, versionId: string): Promise<WorkflowVersionRow | undefined>;
}

export function createWorkflowRepo(db: Database): WorkflowRepo {
  return {
    create: (workspaceId, input) => insertWorkflow(db, workspaceId, input),
    list: (workspaceId) => listWorkflows(db, workspaceId),
    find: (workspaceId, workflowId) => findWorkflow(db, workspaceId, workflowId),
    saveDraft: (workspaceId, workflowId, input) => saveDraft(db, workspaceId, workflowId, input),
    patchLayout: (workspaceId, workflowId, positions) =>
      patchDraftLayout(db, workspaceId, workflowId, positions),
    publish: (workspaceId, workflowId, input) =>
      publishDraft(db, workspaceId, workflowId, input),
    listVersions: (workspaceId, workflowId) => listVersions(db, workspaceId, workflowId),
    findVersion: (workspaceId, versionId) => findVersion(db, workspaceId, versionId),
  };
}
```

`apps/api/src/modules/workflows/service.ts`, full file:

```typescript
import type {
  CreateWorkflowInput,
  PatchLayoutInput,
  Principal,
  PublishedVersionDetail,
  PublishedVersionSummary,
  SaveDraftInput,
  WorkflowDetail,
  WorkflowSummary,
  WorkflowVersionDetail,
  WorkflowVersionSummary,
} from '@wira/contracts';
import { emptyGraph, emptyLayout, nodeDefinitions } from '@wira/contracts';
import {
  ConflictError,
  InvalidGraphError,
  NotFoundError,
  keepKnownPositions,
  validateGraph,
} from '@wira/core';
import type { WorkflowVersionRow, WorkflowWithState } from '@wira/db';
import type { WorkflowRepo } from './repo';

export interface WorkflowService {
  create(principal: Principal, input: CreateWorkflowInput): Promise<WorkflowDetail>;
  list(principal: Principal): Promise<WorkflowSummary[]>;
  get(principal: Principal, workflowId: string): Promise<WorkflowDetail>;
  saveDraft(
    principal: Principal,
    workflowId: string,
    input: SaveDraftInput,
  ): Promise<WorkflowDetail>;
  patchLayout(principal: Principal, workflowId: string, input: PatchLayoutInput): Promise<void>;
  publish(principal: Principal, workflowId: string): Promise<PublishedVersionDetail>;
  listVersions(principal: Principal, workflowId: string): Promise<PublishedVersionSummary[]>;
  getVersion(principal: Principal, versionId: string): Promise<WorkflowVersionDetail>;
}

function toWorkflowSummary(row: WorkflowWithState): WorkflowSummary {
  return {
    id: row.id,
    name: row.name,
    latestVersion: row.latestVersion,
    nodeCount: row.nodeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toWorkflowDetail(row: WorkflowWithState): WorkflowDetail {
  return {
    ...toWorkflowSummary(row),
    draftGraph: row.draftGraph,
    draftLayout: row.draftLayout,
    draftRevision: row.draftRevision,
    hasUnpublishedChanges: row.hasUnpublishedChanges,
  };
}

function toPublishedSummary(row: WorkflowVersionRow): PublishedVersionSummary {
  if (row.kind !== 'published' || row.version === null || row.publishedAt === null) {
    throw new Error(`Version ${row.id} is not a published version`);
  }
  return {
    kind: 'published',
    id: row.id,
    workflowId: row.workflowId,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
    publishedAt: row.publishedAt.toISOString(),
  };
}

function toVersionSummary(row: WorkflowVersionRow): WorkflowVersionSummary {
  if (row.kind === 'test') {
    return {
      kind: 'test',
      id: row.id,
      workflowId: row.workflowId,
      createdAt: row.createdAt.toISOString(),
    };
  }
  return toPublishedSummary(row);
}

function toVersionDetail(row: WorkflowVersionRow): WorkflowVersionDetail {
  return { ...toVersionSummary(row), graph: row.graph, layout: row.layout };
}

export function createWorkflowService(repo: WorkflowRepo): WorkflowService {
  return {
    async create(principal, input) {
      const graph = input.graph ?? emptyGraph;
      const row = await repo.create(principal.workspaceId, {
        name: input.name,
        draftGraph: graph,
        draftLayout: keepKnownPositions(graph, input.layout ?? emptyLayout),
      });
      return toWorkflowDetail(row);
    },

    async list(principal) {
      const rows = await repo.list(principal.workspaceId);
      return rows.map(toWorkflowSummary);
    },

    async get(principal, workflowId) {
      const row = await repo.find(principal.workspaceId, workflowId);
      if (!row) throw new NotFoundError('Workflow', workflowId);
      return toWorkflowDetail(row);
    },

    async saveDraft(principal, workflowId, input) {
      const row = await repo.saveDraft(principal.workspaceId, workflowId, {
        graph: input.graph,
        layout: keepKnownPositions(input.graph, input.layout),
        baseRevision: input.baseRevision,
      });
      if (row) return toWorkflowDetail(row);
      const existing = await repo.find(principal.workspaceId, workflowId);
      if (!existing) throw new NotFoundError('Workflow', workflowId);
      throw new ConflictError(`Workflow ${workflowId} was changed by another save`);
    },

    async patchLayout(principal, workflowId, input) {
      const matched = await repo.patchLayout(principal.workspaceId, workflowId, input.positions);
      if (!matched) throw new NotFoundError('Workflow', workflowId);
    },

    async publish(principal, workflowId) {
      const workflow = await repo.find(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
      if (issues.length > 0) throw new InvalidGraphError(issues);
      const version = await repo.publish(principal.workspaceId, workflowId, {
        graph: workflow.draftGraph,
        layout: workflow.draftLayout,
      });
      if (!version) throw new NotFoundError('Workflow', workflowId);
      return { ...toPublishedSummary(version), graph: version.graph, layout: version.layout };
    },

    async listVersions(principal, workflowId) {
      const rows = await repo.listVersions(principal.workspaceId, workflowId);
      return rows.map(toPublishedSummary);
    },

    async getVersion(principal, versionId) {
      const row = await repo.findVersion(principal.workspaceId, versionId);
      if (!row) throw new NotFoundError('WorkflowVersion', versionId);
      return toVersionDetail(row);
    },
  };
}
```

`apps/api/src/modules/workflows/routes.ts`, full file:

```typescript
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  CreateWorkflowInput,
  ErrorResponse,
  IdParams,
  InvalidGraphResponse,
  NoContent,
  PatchLayoutInput,
  PublishedVersionDetail,
  SaveDraftInput,
  WorkflowDetail,
  WorkflowList,
  WorkflowVersionDetail,
  WorkflowVersionList,
} from '@wira/contracts';
import type { WorkflowService } from './service';

export function workflowRoutes(service: WorkflowService): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/workflows',
      {
        schema: {
          body: CreateWorkflowInput,
          response: { 201: WorkflowDetail, 400: ErrorResponse },
        },
      },
      async (request, reply) => {
        const workflow = await service.create(request.principal, request.body);
        return reply.code(201).send(workflow);
      },
    );

    app.get('/workflows', { schema: { response: { 200: WorkflowList } } }, async (request) =>
      service.list(request.principal),
    );

    app.get(
      '/workflows/:id',
      { schema: { params: IdParams, response: { 200: WorkflowDetail, 404: ErrorResponse } } },
      async (request) => service.get(request.principal, request.params.id),
    );

    app.put(
      '/workflows/:id/draft',
      {
        schema: {
          params: IdParams,
          body: SaveDraftInput,
          response: {
            200: WorkflowDetail,
            400: ErrorResponse,
            404: ErrorResponse,
            409: ErrorResponse,
          },
        },
      },
      async (request) => service.saveDraft(request.principal, request.params.id, request.body),
    );

    app.patch(
      '/workflows/:id/layout',
      {
        schema: {
          params: IdParams,
          body: PatchLayoutInput,
          response: { 204: NoContent, 400: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request, reply) => {
        await service.patchLayout(request.principal, request.params.id, request.body);
        return reply.code(204).send();
      },
    );

    app.post(
      '/workflows/:id/versions',
      {
        schema: {
          params: IdParams,
          response: {
            201: PublishedVersionDetail,
            404: ErrorResponse,
            422: InvalidGraphResponse,
          },
        },
      },
      async (request, reply) => {
        const version = await service.publish(request.principal, request.params.id);
        return reply.code(201).send(version);
      },
    );

    app.get(
      '/workflows/:id/versions',
      { schema: { params: IdParams, response: { 200: WorkflowVersionList } } },
      async (request) => service.listVersions(request.principal, request.params.id),
    );

    app.get(
      '/workflow-versions/:id',
      {
        schema: { params: IdParams, response: { 200: WorkflowVersionDetail, 404: ErrorResponse } },
      },
      async (request) => service.getVersion(request.principal, request.params.id),
    );
  };
}
```

In `apps/api/src/errors.ts`, add `ConflictError` to the `@wira/core` import and add this branch right after the `NotFoundError` branch:

```typescript
    if (error instanceof ConflictError) {
      const body: ErrorResponse = { statusCode: 409, error: 'Conflict', message: error.message };
      return reply.code(409).send(body);
    }
```

- [ ] **Step 11: Run the API tests**

Run: `pnpm test apps/api`
Expected: PASS (the runs tests still pass; their version rows now carry `kind` and `layout`).

- [ ] **Step 12: Record the decision**

`docs/adr/0016-test-runs-and-layout.md`:

```markdown
# ADR-0016: Test runs of drafts; layout stored beside the graph

- **Status:** Accepted
- **Date:** 2026-10-12

## Context

The editor autosaves every change to the draft. Users need to run what they are editing before they publish it, but the interpreter (ADR-0003) runs an immutable version snapshot, and every run references a version row. The editor also needs node positions on the server. Positions do not affect execution, and the graph is the versioned format the interpreter receives.

## Decision

- A test run freezes the current draft into a `workflow_versions` row with `kind = 'test'`. Test rows have no version number and no `published_at`, and never move `workflows.latest_version`. The newest test row is reused while its graph equals the draft graph. Runs keep referencing a version row. Production triggers (from M3) only run `kind = 'published'` versions.
- Node positions are a `WorkflowLayout` stored next to the graph: `workflows.draft_layout` and `workflow_versions.layout`. `WorkflowGraph`, its `formatVersion` and the interpreter input do not carry positions. Changes that only move nodes are saved with a layout patch that merges positions; structural changes replace the draft with a revision check.

## Alternatives considered

- **Graph stored on the run row:** two places a run's graph can come from; every reader handles both.
- **A version row on every autosave (n8n 2.0):** many rows that are never run.
- **Positions on each node:** moving a node would count as an unpublished change and would be sent to Hatchet with every run.
- **Per-node save endpoints:** commands that touch several objects (delete a node and its edges) cannot be saved atomically.

## Consequences

- Queries over `workflow_versions` must say which `kind` they want; `version` and `published_at` are nullable, guarded by a check constraint.
- Test snapshots accumulate; the M3 retention work must prune them with their runs.
- Layout can grow (viewport, notes) without touching the engine format.
- Graphs without positions (imports, API clients, rows from before this change) are valid; the editor lays them out.
```

Append to the table in `docs/adr/README.md`:

```markdown
| [016](0016-test-runs-and-layout.md) | Test runs freeze the draft as a `test` version; layout stored beside the graph | Accepted | 2026-10-12 |
```

- [ ] **Step 13: Run all checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration packages/db`
Expected: all pass.

- [ ] **Step 14: Ask the user to review, then commit**

Show the migration SQL in the review request and explain it (tables and columns touched, no rewrite, no data loss).

```bash
git add packages/db packages/contracts apps/api docs/adr
git commit -m "feat: store draft layout and revisions, add version kinds"
```

---

### Task 3: Test runs of the draft

**Files:**

- Modify: `packages/db/src/queries/workflows.ts`, `packages/db/src/queries/workflows.int.test.ts`
- Modify: `apps/api/src/modules/runs/repo.ts`, `service.ts`, `routes.ts`, `apps/api/src/app.test.ts`

**Interfaces:**

- Consumes: Task 2 (`WorkflowWithState`, version `kind`, `FakeWorkflowRepo` in `app.test.ts`).
- Produces: `freezeTestSnapshot(db, ws, workflowId, { graph, layout }): Promise<WorkflowVersionRow | undefined>`; `RunService.startTest(principal, workflowId, input: StartRunRequest): Promise<RunView>`; `POST /workflows/:id/test-runs` (202/404/413/422/503).

- [ ] **Step 1: Write the failing query tests**

Add `freezeTestSnapshot` to the import from `./workflows` in `packages/db/src/queries/workflows.int.test.ts`, and append:

```typescript
describe('test snapshots', () => {
  const moved: WorkflowLayout = { positions: { trigger: { x: 96, y: 48 } } };

  it('freezes the draft without a version number', async () => {
    const { workspaceId, row } = await workflow();

    const snapshot = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout,
    });

    expect(snapshot).toMatchObject({
      kind: 'test',
      version: null,
      publishedAt: null,
      graph: triggerOnly,
      layout,
    });
  });

  it('reuses the newest snapshot while the graph is unchanged, keeping its layout', async () => {
    const { workspaceId, row } = await workflow();
    const first = await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    const second = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: triggerOnly,
      layout: moved,
    });

    expect(second?.id).toBe(first?.id);
    expect(second?.layout).toEqual(layout);
  });

  it('creates a new snapshot when the graph changed', async () => {
    const { workspaceId, row } = await workflow();
    const first = await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    const second = await freezeTestSnapshot(db, workspaceId, row.id, {
      graph: withTransform,
      layout,
    });

    expect(second?.id).not.toBe(first?.id);
    expect(second?.graph).toEqual(withTransform);
  });

  it('keeps snapshots out of published versions and the version counter', async () => {
    const { workspaceId, row } = await workflow();
    await freezeTestSnapshot(db, workspaceId, row.id, { graph: triggerOnly, layout });

    expect(await listVersions(db, workspaceId, row.id)).toEqual([]);
    expect(await findWorkflow(db, workspaceId, row.id)).toMatchObject({
      latestVersion: 0,
      hasUnpublishedChanges: true,
    });
  });

  it('returns undefined for a missing workflow', async () => {
    const { workspaceId } = await workflow();
    const snapshot = await freezeTestSnapshot(db, workspaceId, randomUUID(), {
      graph: triggerOnly,
      layout,
    });
    expect(snapshot).toBeUndefined();
  });

  it('rejects a test row with a version number', async () => {
    const { workspaceId, row } = await workflow();
    await expect(
      db.insert(workflowVersions).values({
        workspaceId,
        workflowId: row.id,
        kind: 'test',
        version: 1,
        graph: triggerOnly,
      }),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test:integration packages/db/src/queries/workflows.int.test.ts`
Expected: FAIL, `freezeTestSnapshot` is not exported.

- [ ] **Step 3: Implement the query**

In `packages/db/src/queries/workflows.ts`, add `desc` to the `drizzle-orm` import and append:

```typescript
/**
 * Freezes the given (already validated) graph as a test snapshot, or returns the newest
 * test snapshot when its graph is equal. Layout is not compared.
 */
export async function freezeTestSnapshot(
  db: Database,
  workspaceId: string,
  workflowId: string,
  input: { graph: WorkflowGraph; layout: WorkflowLayout },
): Promise<WorkflowVersionRow | undefined> {
  return db.transaction(async (tx) => {
    const [workflow] = await tx
      .select({ id: workflows.id })
      .from(workflows)
      .where(and(eq(workflows.id, workflowId), eq(workflows.workspaceId, workspaceId)))
      .for('update');
    if (!workflow) return undefined;

    const [newest] = await tx
      .select({
        ...getTableColumns(workflowVersions),
        sameGraph: sql<boolean>`${workflowVersions.graph} = ${JSON.stringify(input.graph)}::jsonb`,
      })
      .from(workflowVersions)
      .where(
        and(
          eq(workflowVersions.workflowId, workflowId),
          eq(workflowVersions.workspaceId, workspaceId),
          eq(workflowVersions.kind, 'test'),
        ),
      )
      .orderBy(desc(workflowVersions.createdAt), desc(workflowVersions.id))
      .limit(1);
    if (newest?.sameGraph) {
      const { sameGraph, ...version } = newest;
      return version;
    }

    const [version] = await tx
      .insert(workflowVersions)
      .values({ workspaceId, workflowId, kind: 'test', graph: input.graph, layout: input.layout })
      .returning();
    return version;
  });
}
```

- [ ] **Step 4: Run the query tests**

Run: `pnpm test:integration packages/db`
Expected: PASS.

- [ ] **Step 5: Write the failing API tests**

In `apps/api/src/app.test.ts`:

1. Type `fakeRunRepo`'s parameter as `workflowRepo: FakeWorkflowRepo` and add two methods to the returned object:

```typescript
    findWorkflow: (wsId, workflowId) => workflowRepo.find(wsId, workflowId),
    freezeTestSnapshot: async (wsId, workflowId, input) => {
      const workflow = workflowRepo.workflowRows.find(
        (row) => row.workspaceId === wsId && row.id === workflowId,
      );
      if (!workflow) return undefined;
      const newest = workflowRepo.versionRows
        .filter((row) => row.workflowId === workflowId && row.kind === 'test')
        .at(-1);
      if (newest && JSON.stringify(newest.graph) === JSON.stringify(input.graph)) return newest;
      const row: WorkflowVersionRow = {
        id: crypto.randomUUID(),
        workspaceId: wsId,
        workflowId,
        kind: 'test',
        version: null,
        graph: structuredClone(input.graph),
        layout: structuredClone(input.layout),
        publishedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      workflowRepo.versionRows.push(row);
      return row;
    },
```

2. Append a new block:

```typescript
describe('test runs API', () => {
  async function createWorkflow(payload: object): Promise<string> {
    const created = await app!.inject({ method: 'POST', url: '/workflows', payload });
    return (created.json() as { id: string }).id;
  }

  function testRun(id: string, triggerPayload: object = {}) {
    return app!.inject({
      method: 'POST',
      url: `/workflows/${id}/test-runs`,
      payload: { triggerPayload },
    });
  }

  it('runs the draft as a frozen test snapshot', async () => {
    const launcher = fakeLauncher();
    app = appWith([localWorkspace], emptyWorkflowRepo(), { runLauncher: launcher });
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id, { email: 'ada@example.com' });

    expect(response.statusCode).toBe(202);
    const run = response.json() as { workflowVersionId: string; status: string };
    expect(run.status).toBe('queued');
    expect(launcher.launches[0]?.graph).toEqual(fanOutJoin);
    const version = await app.inject({
      method: 'GET',
      url: `/workflow-versions/${run.workflowVersionId}`,
    });
    expect(version.json()).toMatchObject({ kind: 'test', workflowId: id, graph: fanOutJoin });
  });

  it('reuses the snapshot while the draft graph is unchanged', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const first = (await testRun(id)).json() as { workflowVersionId: string };
    const second = (await testRun(id)).json() as { workflowVersionId: string };

    expect(second.workflowVersionId).toBe(first.workflowVersionId);
  });

  it('keeps test snapshots out of the versions list', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });
    await testRun(id);

    const listed = await app.inject({ method: 'GET', url: `/workflows/${id}/versions` });

    expect(listed.json()).toEqual([]);
  });

  it('rejects an invalid draft with its issues', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Empty' });

    const response = await testRun(id);

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string }> };
    expect(body.issues.some((issue) => issue.code === 'trigger_count')).toBe(true);
  });

  it('returns 404 for an unknown workflow', async () => {
    app = appWith([localWorkspace]);

    const response = await testRun('00000000-0000-4000-8000-000000000099');

    expect(response.statusCode).toBe(404);
  });

  it('returns 503 when launching fails', async () => {
    const launcher = fakeLauncher({
      launch: async () => {
        throw new Error('hatchet unavailable');
      },
    });
    app = appWith([localWorkspace], emptyWorkflowRepo(), { runLauncher: launcher });
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id);

    expect(response.statusCode).toBe(503);
  });

  it('rejects trigger payloads above 256 KB', async () => {
    app = appWith([localWorkspace]);
    const id = await createWorkflow({ name: 'Draft', graph: fanOutJoin });

    const response = await testRun(id, { blob: 'x'.repeat(300_000) });

    expect(response.statusCode).toBe(413);
  });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `pnpm test apps/api/src/app.test.ts`
Expected: FAIL (type errors in `fakeRunRepo`; route missing).

- [ ] **Step 7: Implement the runs changes**

`apps/api/src/modules/runs/repo.ts`: add `findWorkflow`, `freezeTestSnapshot`, `type WorkflowWithState` to the `@wira/db` import and `WorkflowGraph, WorkflowLayout` to the `@wira/contracts` type import; add to the interface:

```typescript
  findWorkflow(workspaceId: string, workflowId: string): Promise<WorkflowWithState | undefined>;
  freezeTestSnapshot(
    workspaceId: string,
    workflowId: string,
    input: { graph: WorkflowGraph; layout: WorkflowLayout },
  ): Promise<WorkflowVersionRow | undefined>;
```

and to `createRunRepo`:

```typescript
    findWorkflow: (workspaceId, workflowId) => findWorkflow(db, workspaceId, workflowId),
    freezeTestSnapshot: (workspaceId, workflowId, input) =>
      freezeTestSnapshot(db, workspaceId, workflowId, input),
```

`apps/api/src/modules/runs/service.ts`: change the imports to

```typescript
import type { Principal, RunEventView, RunView, StartRunRequest, StepView } from '@wira/contracts';
import { RunStatus, StepStatus, nodeDefinitions } from '@wira/contracts';
import { InvalidGraphError, LaunchError, NotFoundError, validateGraph } from '@wira/core';
import type { RunEventRow, RunRow, StepRow, WorkflowVersionRow } from '@wira/db';
```

add `startTest(principal: Principal, workflowId: string, input: StartRunRequest): Promise<RunView>;` to `RunService`, and replace `createRunService` with:

```typescript
export function createRunService(repo: RunRepo, launcher: RunLauncher): RunService {
  async function launch(
    principal: Principal,
    version: WorkflowVersionRow,
    input: StartRunRequest,
  ): Promise<RunView> {
    const run = await repo.insertQueued(principal.workspaceId, {
      workflowVersionId: version.id,
      triggerPayload: input.triggerPayload,
    });
    let launched: { hatchetRunId: string };
    try {
      launched = await launcher.launch({
        workspaceId: principal.workspaceId,
        runId: run.id,
        graph: version.graph,
        triggerPayload: input.triggerPayload,
      });
    } catch {
      await repo.markLaunchFailed(principal.workspaceId, run.id);
      throw new LaunchError();
    }
    const updated = await repo.setHatchetRunId(
      principal.workspaceId,
      run.id,
      launched.hatchetRunId,
    );
    if (!updated) throw new NotFoundError('Run', run.id);
    return toRunView(updated, []);
  }

  return {
    async start(principal, versionId, input) {
      const version = await repo.findVersion(principal.workspaceId, versionId);
      if (!version) throw new NotFoundError('WorkflowVersion', versionId);
      return launch(principal, version, input);
    },

    async startTest(principal, workflowId, input) {
      const workflow = await repo.findWorkflow(principal.workspaceId, workflowId);
      if (!workflow) throw new NotFoundError('Workflow', workflowId);
      const issues = validateGraph(workflow.draftGraph, nodeDefinitions);
      if (issues.length > 0) throw new InvalidGraphError(issues);
      const version = await repo.freezeTestSnapshot(principal.workspaceId, workflowId, {
        graph: workflow.draftGraph,
        layout: workflow.draftLayout,
      });
      if (!version) throw new NotFoundError('Workflow', workflowId);
      return launch(principal, version, input);
    },

    async get(principal, runId) {
      const row = await repo.findRun(principal.workspaceId, runId);
      if (!row) throw new NotFoundError('Run', runId);
      const steps = await repo.listSteps(principal.workspaceId, runId);
      return toRunView(row, steps);
    },

    async listEvents(principal, runId, after) {
      const row = await repo.findRun(principal.workspaceId, runId);
      if (!row) throw new NotFoundError('Run', runId);
      const events = await repo.listRunEvents(principal.workspaceId, runId, after ?? 0);
      return events.map(toRunEventView);
    },
  };
}
```

`apps/api/src/modules/runs/routes.ts`: add `InvalidGraphResponse` to the contracts import and register, before `app.get('/runs/:id', …)`:

```typescript
    app.post(
      '/workflows/:id/test-runs',
      {
        bodyLimit: MAX_TRIGGER_PAYLOAD_BYTES,
        schema: {
          params: IdParams,
          body: StartRunRequest,
          response: {
            202: RunView,
            404: ErrorResponse,
            413: ErrorResponse,
            422: InvalidGraphResponse,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const run = await service.startTest(request.principal, request.params.id, request.body);
        return reply.code(202).send(run);
      },
    );
```

- [ ] **Step 8: Run all checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration packages/db`
Expected: all pass.

- [ ] **Step 9: Ask the user to review, then commit**

```bash
git add packages/db apps/api
git commit -m "feat: test-run the draft as a frozen snapshot"
```

---

### Task 4: Web API client and workflow repository

**Files:**

- Modify: `apps/web/src/api.ts`, `apps/web/src/api.test.ts`
- Create: `apps/web/src/features/workflows/repository/workflow-repository.ts`, `api-repository.ts`, `api-repository.test.ts`

**Interfaces:**

- Consumes: Task 2 and 3 contracts.
- Produces: `ApiError { status, body }`, `requestJson(method, path, schema, body?)`, `requestVoid(method, path, body?)`, `fetchJson(path, schema)` (unchanged behaviour); `WorkflowRepository` (spec section 4), `DraftConflictError`, `InvalidGraphApiError { issues }`, `createApiWorkflowRepository()`.

The old `stored-workflow.ts` stays until Task 6, so the app keeps compiling.

- [ ] **Step 1: Write the failing client tests**

Append to `apps/web/src/api.test.ts` (and change its import to `import { ApiError, fetchJson, requestJson, requestVoid } from './api';`):

```typescript
describe('requestJson', () => {
  it('sends a JSON body with its content type', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);

    await requestJson('PUT', '/things', schema, { a: 1 });

    expect(fetchMock).toHaveBeenCalledWith('/api/things', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"a":1}',
    });
  });

  it('sends no content type without a body', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);

    await requestJson('POST', '/things', schema);

    expect(fetchMock).toHaveBeenCalledWith('/api/things', {
      method: 'POST',
      headers: undefined,
      body: undefined,
    });
  });

  it('throws an ApiError carrying the status and the parsed body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ message: 'gone' }, { status: 404 })),
    );

    const error = await requestJson('GET', '/things', schema).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, body: { message: 'gone' } });
  });
});

describe('requestVoid', () => {
  it('resolves on 204', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );

    await expect(requestVoid('PATCH', '/things', {})).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test apps/web/src/api.test.ts`
Expected: FAIL, `ApiError` is not exported.

- [ ] **Step 3: Implement the client**

`apps/web/src/api.ts`, full file:

```typescript
import type { z } from 'zod';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function send(method: HttpMethod, path: string, body: unknown): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // keeps the raw text
    }
    throw new ApiError(
      response.status,
      parsed,
      `${method} ${path} failed with status ${response.status}`,
    );
  }
  return response;
}

export async function requestJson<T extends z.ZodType>(
  method: HttpMethod,
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.infer<T>> {
  const response = await send(method, path, body);
  return schema.parse(await response.json());
}

export async function requestVoid(method: HttpMethod, path: string, body?: unknown): Promise<void> {
  await send(method, path, body);
}

export function fetchJson<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  return requestJson('GET', path, schema);
}
```

- [ ] **Step 4: Run the client tests**

Run: `pnpm test apps/web/src/api.test.ts`
Expected: PASS (the two existing tests too).

- [ ] **Step 5: Write the failing repository tests**

`apps/web/src/features/workflows/repository/api-repository.test.ts`:

```typescript
import { emptyGraph, emptyLayout, type WorkflowDetail } from '@wira/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../../../api';
import { createApiWorkflowRepository } from './api-repository';
import { DraftConflictError, InvalidGraphApiError } from './workflow-repository';

const id = '00000000-0000-4000-8000-000000000001';
const detail: WorkflowDetail = {
  id,
  name: 'Leads',
  latestVersion: 0,
  nodeCount: 0,
  createdAt: '2026-10-12T00:00:00.000Z',
  updatedAt: '2026-10-12T00:00:00.000Z',
  draftGraph: emptyGraph,
  draftLayout: emptyLayout,
  draftRevision: 0,
  hasUnpublishedChanges: true,
};

function stubFetch(response: () => Response) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createApiWorkflowRepository', () => {
  const repository = createApiWorkflowRepository();

  it('reads a workflow', async () => {
    stubFetch(() => Response.json(detail));
    expect(await repository.get(id)).toEqual(detail);
  });

  it('returns null for an unknown or malformed workflow id', async () => {
    stubFetch(() => Response.json({ message: 'not found' }, { status: 404 }));
    expect(await repository.get(id)).toBeNull();
    stubFetch(() => Response.json({ message: 'bad id' }, { status: 400 }));
    expect(await repository.get('missing')).toBeNull();
  });

  it('rejects a response that does not match the contract', async () => {
    stubFetch(() => Response.json({ id: 'nope' }));
    await expect(repository.get(id)).rejects.toThrow(z.ZodError);
  });

  it('turns a 409 on saveDraft into DraftConflictError', async () => {
    stubFetch(() => Response.json({ message: 'conflict' }, { status: 409 }));
    await expect(
      repository.saveDraft(id, { graph: emptyGraph, layout: emptyLayout, baseRevision: 0 }),
    ).rejects.toBeInstanceOf(DraftConflictError);
  });

  it('turns a 422 on publish and test runs into InvalidGraphApiError with issues', async () => {
    const issues = [{ code: 'trigger_count', message: 'expected exactly one trigger, found 0' }];
    const invalid = () =>
      Response.json(
        { statusCode: 422, error: 'Unprocessable Entity', message: 'invalid', issues },
        { status: 422 },
      );
    stubFetch(invalid);
    await expect(repository.publish(id)).rejects.toMatchObject({ issues });
    stubFetch(invalid);
    await expect(repository.startTestRun(id, { triggerPayload: {} })).rejects.toBeInstanceOf(
      InvalidGraphApiError,
    );
  });

  it('keeps other failures as ApiError', async () => {
    stubFetch(() => new Response('boom', { status: 500 }));
    await expect(repository.list()).rejects.toBeInstanceOf(ApiError);
  });

  it('patches the layout', async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));
    await repository.patchLayout(id, { positions: { trigger: { x: 12, y: 0 } } });
    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${id}/layout`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: '{"positions":{"trigger":{"x":12,"y":0}}}',
    });
  });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/repository/api-repository.test.ts`
Expected: FAIL, modules missing.

- [ ] **Step 7: Implement the repository**

`apps/web/src/features/workflows/repository/workflow-repository.ts`:

```typescript
import type {
  CreateWorkflowInput,
  GraphIssue,
  PatchLayoutInput,
  PublishedVersionDetail,
  RunView,
  SaveDraftInput,
  StartRunRequest,
  WorkflowDetail,
  WorkflowSummary,
} from '@wira/contracts';

export interface WorkflowRepository {
  list(): Promise<WorkflowSummary[]>;
  get(id: string): Promise<WorkflowDetail | null>;
  create(input: CreateWorkflowInput): Promise<WorkflowDetail>;
  saveDraft(id: string, input: SaveDraftInput): Promise<WorkflowDetail>;
  patchLayout(id: string, input: PatchLayoutInput): Promise<void>;
  publish(id: string): Promise<PublishedVersionDetail>;
  startTestRun(id: string, input: StartRunRequest): Promise<RunView>;
  getRun(id: string): Promise<RunView>;
}

export class DraftConflictError extends Error {
  constructor() {
    super('The workflow was changed elsewhere');
    this.name = 'DraftConflictError';
  }
}

export class InvalidGraphApiError extends Error {
  constructor(readonly issues: GraphIssue[]) {
    super('The workflow graph is invalid');
    this.name = 'InvalidGraphApiError';
  }
}
```

`apps/web/src/features/workflows/repository/api-repository.ts`:

```typescript
import {
  InvalidGraphResponse,
  PublishedVersionDetail,
  RunView,
  WorkflowDetail,
  WorkflowList,
} from '@wira/contracts';
import { ApiError, requestJson, requestVoid } from '../../../api';
import {
  DraftConflictError,
  InvalidGraphApiError,
  type WorkflowRepository,
} from './workflow-repository';

async function withGraphIssues<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const parsed = InvalidGraphResponse.safeParse(error.body);
      if (parsed.success) throw new InvalidGraphApiError(parsed.data.issues);
    }
    throw error;
  }
}

export function createApiWorkflowRepository(): WorkflowRepository {
  return {
    list: () => requestJson('GET', '/workflows', WorkflowList),

    async get(id) {
      try {
        return await requestJson('GET', `/workflows/${id}`, WorkflowDetail);
      } catch (error) {
        // 400 is an id that is not a UUID.
        if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
          return null;
        }
        throw error;
      }
    },

    create: (input) => requestJson('POST', '/workflows', WorkflowDetail, input),

    async saveDraft(id, input) {
      try {
        return await requestJson('PUT', `/workflows/${id}/draft`, WorkflowDetail, input);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) throw new DraftConflictError();
        throw error;
      }
    },

    patchLayout: (id, input) => requestVoid('PATCH', `/workflows/${id}/layout`, input),

    publish: (id) =>
      withGraphIssues(() =>
        requestJson('POST', `/workflows/${id}/versions`, PublishedVersionDetail),
      ),

    startTestRun: (id, input) =>
      withGraphIssues(() => requestJson('POST', `/workflows/${id}/test-runs`, RunView, input)),

    getRun: (id) => requestJson('GET', `/runs/${id}`, RunView),
  };
}
```

- [ ] **Step 8: Run tests, typecheck and lint**

Run: `pnpm test apps/web && pnpm --filter @wira/web typecheck && pnpm lint`
Expected: all pass.

- [ ] **Step 9: Ask the user to review, then commit**

```bash
git add apps/web/src/api.ts apps/web/src/api.test.ts apps/web/src/features/workflows/repository
git commit -m "feat(web): add the API workflow repository"
```

---

### Task 5: New-workflow document, in-memory repository and draft saver

**Files:**

- Create: `apps/web/src/features/workflows/editor/model/new-workflow.ts`, `new-workflow.test.ts`
- Create: `apps/web/src/test/in-memory-repository.ts`
- Create: `apps/web/src/features/workflows/repository/draft-saver.ts`, `draft-saver.test.ts`

**Interfaces:**

- Consumes: Task 4 (`WorkflowRepository`, `DraftConflictError`, `InvalidGraphApiError`, `ApiError`).
- Produces: `newWorkflowDocument(createId?): EditorDocument`; `createInMemoryWorkflowRepository(now?): InMemoryWorkflowRepository` with `saveFromElsewhere(id, graph, layout?)`; `seedWorkflow(repository, name): Promise<WorkflowDetail>`; `SaveStatus`, `DraftSaver`, `DraftSaveError`, `createDraftSaver(options)`.

- [ ] **Step 1: Write the failing new-workflow test**

`apps/web/src/features/workflows/editor/model/new-workflow.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { newWorkflowDocument } from './new-workflow';

describe('newWorkflowDocument', () => {
  it('holds one manual trigger at the origin', () => {
    expect(newWorkflowDocument(() => 'abc')).toEqual({
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'manual-trigger-abc', type: 'manual-trigger', typeVersion: 1, parameters: {} },
        ],
        edges: [],
      },
      positions: { 'manual-trigger-abc': { x: 0, y: 0 } },
    });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test apps/web/src/features/workflows/editor/model/new-workflow.test.ts`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement it**

`apps/web/src/features/workflows/editor/model/new-workflow.ts`:

```typescript
import { TRIGGER_TYPE } from './node-specs';
import type { EditorDocument } from './types';

export function newWorkflowDocument(
  createId: () => string = () => crypto.randomUUID(),
): EditorDocument {
  const triggerId = `${TRIGGER_TYPE}-${createId()}`;
  return {
    graph: {
      formatVersion: 1,
      nodes: [{ id: triggerId, type: TRIGGER_TYPE, typeVersion: 1, parameters: {} }],
      edges: [],
    },
    positions: { [triggerId]: { x: 0, y: 0 } },
  };
}
```

Run: `pnpm test apps/web/src/features/workflows/editor/model/new-workflow.test.ts`
Expected: PASS.

- [ ] **Step 4: Add the in-memory repository**

`apps/web/src/test/in-memory-repository.ts`:

```typescript
import {
  emptyGraph,
  emptyLayout,
  nodeDefinitions,
  type PublishedVersionDetail,
  type RunView,
  type WorkflowDetail,
  type WorkflowGraph,
  type WorkflowLayout,
  type WorkflowSummary,
} from '@wira/contracts';
import { validateGraph } from '@wira/core';
import { ApiError } from '../api';
import { newWorkflowDocument } from '../features/workflows/editor/model/new-workflow';
import {
  DraftConflictError,
  InvalidGraphApiError,
  type WorkflowRepository,
} from '../features/workflows/repository/workflow-repository';

export interface InMemoryWorkflowRepository extends WorkflowRepository {
  /** Replaces a draft as another tab would, bumping its revision. */
  saveFromElsewhere(id: string, graph: WorkflowGraph, layout?: WorkflowLayout): void;
}

interface Entry {
  detail: WorkflowDetail;
  publishedGraph: WorkflowGraph | null;
}

function toSummary(detail: WorkflowDetail): WorkflowSummary {
  return {
    id: detail.id,
    name: detail.name,
    latestVersion: detail.latestVersion,
    nodeCount: detail.nodeCount,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

/** Behaves like the API: revisions, conflicts, layout merges, validation; runs succeed on the first read. */
export function createInMemoryWorkflowRepository(
  now: () => Date = () => new Date(),
): InMemoryWorkflowRepository {
  const entries = new Map<string, Entry>();
  const runs = new Map<string, RunView>();

  function entryFor(id: string): Entry {
    const entry = entries.get(id);
    if (!entry) throw new ApiError(404, { message: `Workflow ${id} not found` }, 'not found');
    return entry;
  }

  function current(entry: Entry): WorkflowDetail {
    const { draftGraph } = entry.detail;
    return structuredClone({
      ...entry.detail,
      nodeCount: draftGraph.nodes.length,
      hasUnpublishedChanges:
        entry.publishedGraph === null ||
        JSON.stringify(entry.publishedGraph) !== JSON.stringify(draftGraph),
    });
  }

  function assertValid(entry: Entry): void {
    const issues = validateGraph(entry.detail.draftGraph, nodeDefinitions);
    if (issues.length > 0) throw new InvalidGraphApiError(issues);
  }

  return {
    async list() {
      return [...entries.values()].map((entry) => toSummary(current(entry)));
    },

    async get(id) {
      const entry = entries.get(id);
      return entry ? current(entry) : null;
    },

    async create(input) {
      const timestamp = now().toISOString();
      const entry: Entry = {
        publishedGraph: null,
        detail: {
          id: crypto.randomUUID(),
          name: input.name,
          latestVersion: 0,
          nodeCount: 0,
          createdAt: timestamp,
          updatedAt: timestamp,
          draftGraph: structuredClone(input.graph ?? emptyGraph),
          draftLayout: structuredClone(input.layout ?? emptyLayout),
          draftRevision: 0,
          hasUnpublishedChanges: true,
        },
      };
      entries.set(entry.detail.id, entry);
      return current(entry);
    },

    async saveDraft(id, input) {
      const entry = entryFor(id);
      if (input.baseRevision !== entry.detail.draftRevision) throw new DraftConflictError();
      entry.detail = {
        ...entry.detail,
        draftGraph: structuredClone(input.graph),
        draftLayout: structuredClone(input.layout),
        draftRevision: entry.detail.draftRevision + 1,
        updatedAt: now().toISOString(),
      };
      return current(entry);
    },

    async patchLayout(id, input) {
      const entry = entryFor(id);
      const known = new Set(entry.detail.draftGraph.nodes.map((node) => node.id));
      const kept = Object.entries(input.positions).filter(([nodeId]) => known.has(nodeId));
      entry.detail = {
        ...entry.detail,
        draftLayout: {
          positions: { ...entry.detail.draftLayout.positions, ...Object.fromEntries(kept) },
        },
      };
    },

    async publish(id): Promise<PublishedVersionDetail> {
      const entry = entryFor(id);
      assertValid(entry);
      const timestamp = now().toISOString();
      const version = entry.detail.latestVersion + 1;
      entry.publishedGraph = structuredClone(entry.detail.draftGraph);
      entry.detail = { ...entry.detail, latestVersion: version, updatedAt: timestamp };
      return {
        kind: 'published',
        id: crypto.randomUUID(),
        workflowId: id,
        version,
        publishedAt: timestamp,
        createdAt: timestamp,
        graph: structuredClone(entry.detail.draftGraph),
        layout: structuredClone(entry.detail.draftLayout),
      };
    },

    async startTestRun(id, input) {
      assertValid(entryFor(id));
      const run: RunView = {
        id: crypto.randomUUID(),
        workflowVersionId: crypto.randomUUID(),
        status: 'queued',
        triggerPayload: structuredClone(input.triggerPayload),
        error: null,
        hatchetRunId: null,
        startedAt: null,
        finishedAt: null,
        createdAt: now().toISOString(),
        steps: [],
      };
      runs.set(run.id, run);
      return structuredClone(run);
    },

    async getRun(id) {
      const run = runs.get(id);
      if (!run) throw new ApiError(404, { message: `Run ${id} not found` }, 'not found');
      const finished: RunView = {
        ...run,
        status: 'succeeded',
        startedAt: run.createdAt,
        finishedAt: now().toISOString(),
      };
      runs.set(id, finished);
      return structuredClone(finished);
    },

    saveFromElsewhere(id, graph, layout) {
      const entry = entryFor(id);
      entry.detail = {
        ...entry.detail,
        draftGraph: structuredClone(graph),
        draftLayout: structuredClone(layout ?? entry.detail.draftLayout),
        draftRevision: entry.detail.draftRevision + 1,
        updatedAt: now().toISOString(),
      };
    },
  };
}

export async function seedWorkflow(
  repository: WorkflowRepository,
  name: string,
): Promise<WorkflowDetail> {
  const document = newWorkflowDocument();
  return repository.create({ name, graph: document.graph, layout: { positions: document.positions } });
}
```

- [ ] **Step 5: Write the failing draft saver tests**

`apps/web/src/features/workflows/repository/draft-saver.test.ts`:

```typescript
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryWorkflowRepository } from '../../../test/in-memory-repository';
import { applyCommand } from '../editor/model/commands';
import { withFallbackPositions } from '../editor/model/fallback-layout';
import { doc, edge, node } from '../editor/model/test-fixtures';
import type { EditorDocument } from '../editor/model/types';
import { DraftSaveError, createDraftSaver } from './draft-saver';
import { DraftConflictError } from './workflow-repository';

// trigger at {0, 0}, delay at {300, 0}
const base = doc([node('trigger', 'manual-trigger'), node('delay', 'delay')], [edge('trigger', 'delay')]);

function move(document: EditorDocument, nodeId: string, x: number, y: number): EditorDocument {
  return applyCommand(document, { type: 'moveNode', nodeId, position: { x, y } });
}

function addMerge(document: EditorDocument): EditorDocument {
  return applyCommand(
    document,
    { type: 'addNode', nodeType: 'merge', position: { x: 600, y: 120 } },
    () => 'm1',
  );
}

async function setup(confirmed: EditorDocument = base) {
  const repository = createInMemoryWorkflowRepository();
  const created = await repository.create({
    name: 'Test',
    graph: confirmed.graph,
    layout: { positions: confirmed.positions },
  });
  const realSaveDraft = repository.saveDraft.bind(repository);
  const saveDraft = vi.spyOn(repository, 'saveDraft');
  const patchLayout = vi.spyOn(repository, 'patchLayout');
  const onSaved = vi.fn();
  const saver = createDraftSaver({
    repository,
    workflowId: created.id,
    confirmed,
    revision: created.draftRevision,
    onSaved,
  });
  return { repository, workflowId: created.id, saver, saveDraft, patchLayout, realSaveDraft, onSaved };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createDraftSaver', () => {
  it('patches only the positions a move changed', async () => {
    const { repository, workflowId, saver, saveDraft, patchLayout } = await setup();

    saver.save(move(base, 'delay', 600, 0));
    await saver.flush();

    expect(patchLayout).toHaveBeenCalledWith(workflowId, { positions: { delay: { x: 600, y: 0 } } });
    expect(saveDraft).not.toHaveBeenCalled();
    expect((await repository.get(workflowId))?.draftLayout.positions.delay).toEqual({ x: 600, y: 0 });
  });

  it('sends nothing when the document equals the confirmed one', async () => {
    const { saver, saveDraft, patchLayout } = await setup();

    saver.save({ graph: base.graph, positions: { ...base.positions } });
    await saver.flush();

    expect(saveDraft).not.toHaveBeenCalled();
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('puts structural changes with the current revision and then the returned one', async () => {
    const { workflowId, saver, saveDraft, onSaved } = await setup();
    const added = addMerge(base);

    saver.save(added);
    await saver.flush();
    saver.save(applyCommand(added, { type: 'deleteNode', nodeId: 'merge-m1' }));
    await saver.flush();

    expect(saveDraft).toHaveBeenNthCalledWith(1, workflowId, {
      graph: added.graph,
      layout: { positions: added.positions },
      baseRevision: 0,
    });
    expect(saveDraft).toHaveBeenNthCalledWith(2, workflowId, expect.objectContaining({ baseRevision: 1 }));
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('patches when a move is undone and puts when an add is undone', async () => {
    const { workflowId, saver, saveDraft, patchLayout } = await setup();

    saver.save(move(base, 'delay', 600, 0));
    await saver.flush();
    saver.save(base);
    await saver.flush();
    expect(patchLayout).toHaveBeenLastCalledWith(workflowId, {
      positions: { delay: { x: 300, y: 0 } },
    });
    expect(saveDraft).not.toHaveBeenCalled();

    saver.save(addMerge(base));
    await saver.flush();
    saver.save(base);
    await saver.flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('puts the next change after a failed put, even when it is only a move', async () => {
    const { workflowId, saver, saveDraft, patchLayout } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline'));
    const added = addMerge(base);

    saver.save(added);
    await vi.waitFor(() => expect(saver.getStatus()).toBe('error'));
    const moved = move(added, 'merge-m1', 624, 120);
    saver.save(moved);
    await saver.flush();

    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft).toHaveBeenLastCalledWith(workflowId, expect.objectContaining({ graph: moved.graph }));
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('collapses changes made during a request into one request with the newest document', async () => {
    const { workflowId, saver, saveDraft, patchLayout, realSaveDraft } = await setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    saveDraft.mockImplementationOnce(async (...args) => {
      await gate;
      return realSaveDraft(...args);
    });

    const first = addMerge(base);
    saver.save(first);
    const second = move(first, 'merge-m1', 624, 120);
    saver.save(second);
    saver.save(move(second, 'merge-m1', 648, 120));
    expect(saver.hasUnsavedChanges()).toBe(true);
    release();
    await saver.flush();

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(patchLayout).toHaveBeenCalledTimes(1);
    expect(patchLayout).toHaveBeenCalledWith(workflowId, {
      positions: { 'merge-m1': { x: 648, y: 120 } },
    });
    expect(saver.hasUnsavedChanges()).toBe(false);
  });

  it('stops saving after a conflict', async () => {
    const { repository, workflowId, saver, saveDraft, patchLayout } = await setup();
    repository.saveFromElsewhere(workflowId, base.graph);
    const added = addMerge(base);

    saver.save(added);
    await vi.waitFor(() => expect(saver.getStatus()).toBe('conflict'));
    saver.save(move(added, 'merge-m1', 624, 120));

    await expect(saver.flush()).rejects.toBeInstanceOf(DraftConflictError);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('retries a failed save when flushed', async () => {
    const { saver, saveDraft } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline'));

    saver.save(addMerge(base));
    await vi.waitFor(() => expect(saver.getStatus()).toBe('error'));
    await saver.flush();

    expect(saver.getStatus()).toBe('saved');
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('rejects a flush whose retry fails', async () => {
    const { saver, saveDraft } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));

    saver.save(addMerge(base));
    await vi.waitFor(() => expect(saver.getStatus()).toBe('error'));

    await expect(saver.flush()).rejects.toBeInstanceOf(DraftSaveError);
  });

  it('notifies subscribers of status changes', async () => {
    const { saver } = await setup();
    const statuses: string[] = [];
    const unsubscribe = saver.subscribe(() => statuses.push(saver.getStatus()));

    saver.save(addMerge(base));
    await saver.flush();
    unsubscribe();

    expect(statuses).toEqual(['saving', 'saved']);
  });

  it('sends fallback positions with the first move when the server had none', async () => {
    const stored: EditorDocument = { graph: base.graph, positions: {} };
    const { workflowId, saver, patchLayout } = await setup(stored);
    const opened = withFallbackPositions(stored);

    saver.save(move(opened, 'delay', 648, 0));
    await saver.flush();

    expect(patchLayout).toHaveBeenCalledWith(workflowId, {
      positions: { trigger: opened.positions.trigger, delay: { x: 648, y: 0 } },
    });
  });
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/repository/draft-saver.test.ts`
Expected: FAIL, `./draft-saver` missing.

- [ ] **Step 7: Implement the saver**

`apps/web/src/features/workflows/repository/draft-saver.ts`:

```typescript
import type { WorkflowDetail } from '@wira/contracts';
import type { EditorDocument, XYPosition } from '../editor/model/types';
import { DraftConflictError, type WorkflowRepository } from './workflow-repository';

export type SaveStatus = 'saved' | 'saving' | 'error' | 'conflict';

export interface DraftSaver {
  save(document: EditorDocument): void;
  /** Resolves once everything is saved; retries a failed save first. */
  flush(): Promise<void>;
  getStatus(): SaveStatus;
  subscribe(listener: () => void): () => void;
  hasUnsavedChanges(): boolean;
}

export interface DraftSaverOptions {
  repository: WorkflowRepository;
  workflowId: string;
  /** The document as the server stored it when the editor opened. */
  confirmed: EditorDocument;
  revision: number;
  onSaved?: (detail: WorkflowDetail) => void;
}

export class DraftSaveError extends Error {
  constructor() {
    super('The latest changes could not be saved');
    this.name = 'DraftSaveError';
  }
}

function changedPositions(
  from: Record<string, XYPosition>,
  to: Record<string, XYPosition>,
): Record<string, XYPosition> {
  const changed: Record<string, XYPosition> = {};
  for (const [id, position] of Object.entries(to)) {
    const previous = Object.hasOwn(from, id) ? from[id] : undefined;
    if (!previous || previous.x !== position.x || previous.y !== position.y) {
      changed[id] = position;
    }
  }
  return changed;
}

/**
 * Sends one request at a time. A document whose graph is the same object as the confirmed
 * one only moved nodes and is sent as a layout patch; anything else is a full draft save.
 */
export function createDraftSaver(options: DraftSaverOptions): DraftSaver {
  const { repository, workflowId, onSaved } = options;
  let confirmed = options.confirmed;
  let revision = options.revision;
  let pending: EditorDocument | null = null;
  let inFlight = false;
  let status: SaveStatus = 'saved';
  const listeners = new Set<() => void>();
  let waiters: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

  function setStatus(next: SaveStatus): void {
    if (next === status) return;
    status = next;
    for (const listener of listeners) listener();
  }

  function settleWaiters(): void {
    const settled = waiters;
    waiters = [];
    for (const waiter of settled) {
      if (status === 'saved') waiter.resolve();
      else waiter.reject(status === 'conflict' ? new DraftConflictError() : new DraftSaveError());
    }
  }

  async function send(document: EditorDocument): Promise<void> {
    if (document.graph === confirmed.graph) {
      const positions = changedPositions(confirmed.positions, document.positions);
      if (Object.keys(positions).length > 0) {
        await repository.patchLayout(workflowId, { positions });
      }
    } else {
      const detail = await repository.saveDraft(workflowId, {
        graph: document.graph,
        layout: { positions: document.positions },
        baseRevision: revision,
      });
      revision = detail.draftRevision;
      onSaved?.(detail);
    }
    confirmed = document;
  }

  function pump(): void {
    if (inFlight || status === 'conflict') return;
    const document = pending;
    if (!document) {
      setStatus('saved');
      settleWaiters();
      return;
    }
    pending = null;
    inFlight = true;
    setStatus('saving');
    send(document).then(
      () => {
        inFlight = false;
        pump();
      },
      (error: unknown) => {
        inFlight = false;
        pending ??= document;
        setStatus(error instanceof DraftConflictError ? 'conflict' : 'error');
        settleWaiters();
      },
    );
  }

  return {
    save(document) {
      pending = document;
      pump();
    },

    flush() {
      if (status === 'conflict') return Promise.reject(new DraftConflictError());
      if (!inFlight && pending === null && status === 'saved') return Promise.resolve();
      const settled = new Promise<void>((resolve, reject) => waiters.push({ resolve, reject }));
      if (!inFlight) pump();
      return settled;
    },

    getStatus: () => status,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    hasUnsavedChanges: () => inFlight || pending !== null,
  };
}
```

- [ ] **Step 8: Run tests, typecheck and lint**

Run: `pnpm test apps/web && pnpm --filter @wira/web typecheck && pnpm lint`
Expected: all pass.

- [ ] **Step 9: Ask the user to review, then commit**

```bash
git add apps/web/src/test/in-memory-repository.ts apps/web/src/features/workflows
git commit -m "feat(web): add the draft saver"
```

---

### Task 6: Switch the app to the API

**Files:**

- Modify: `apps/web/src/features/workflows/editor/store/editor-store.ts`, `editor-store.test.ts`
- Create: `apps/web/src/features/workflows/editor/store/draft-saver-context.tsx`, `apps/web/src/features/workflows/editor/save-status.tsx`
- Modify: `apps/web/src/features/workflows/editor/editor-page.tsx`, `editor-header.tsx`, `editor-page.test.tsx`
- Modify: `apps/web/src/features/workflows/repository/queries.ts`, `queries.test.ts`, `repository-context.tsx`
- Modify: `apps/web/src/features/workflows/list/workflows-table.tsx`, `workflows-page.test.tsx`, `apps/web/src/test/render-app.tsx`
- Delete: `apps/web/src/features/workflows/repository/local-storage-repository.ts`, `local-storage-repository.test.ts`, `stored-workflow.ts`

**Interfaces:**

- Consumes: Task 4 (`WorkflowRepository`, `createApiWorkflowRepository`), Task 5 (`createDraftSaver`, `newWorkflowDocument`, in-memory repository, `seedWorkflow`).
- Produces: `EditorDeps = { save(document: EditorDocument): void; createId? }`; `DraftSaverProvider`, `useDraftSaver()`, `useSaveStatus()`; `onDraftSaved(queryClient, detail)`; `EditorHeader({ workflow })`; `renderApp(path, repository: WorkflowRepository)`.

- [ ] **Step 1: Update the store tests**

In `apps/web/src/features/workflows/editor/store/editor-store.test.ts`:

1. Change `setup` to:

```typescript
function setup(document: EditorDocument = triggerOnly, save = vi.fn<EditorDeps['save']>()) {
  let next = 0;
  const store = createEditorStore(
    { id: 'workflow-1', graph: document.graph, positions: document.positions },
    { save, createId: () => `id-${++next}` },
  );
  return { store, save };
}
```

2. Delete `deferred`, `flushPromises` and the tests "reports a failed save and recovers on the next one", "keeps the newest save result when an older save fails afterwards" and "keeps the newest save result when an older save succeeds afterwards" (the saver owns save status now).
3. In "applies a command, records history, focuses the new node and saves once", replace the `toHaveBeenCalledWith({ id, graph, positions })` assertion with `expect(save).toHaveBeenCalledWith(state.document);`.
4. In "saves after each command, in order, with the document as of that call", replace the two assertions with `expect(save).toHaveBeenNthCalledWith(1, afterFirst);` and `expect(save).toHaveBeenNthCalledWith(2, afterSecond);`.
5. Add to the `dispatch` describe:

```typescript
  it('saves on undo and redo with the restored document', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });

    store.getState().undo();
    expect(save).toHaveBeenLastCalledWith(triggerOnly);
    expect(save.mock.lastCall?.[0]).toBe(store.getState().document);

    store.getState().redo();
    expect(save).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenLastCalledWith(store.getState().document);
  });
```

Other uses of `save` in the file (`not.toHaveBeenCalled`, call counts) stay as they are. Search the file for `saveStatus` afterwards; nothing may remain.

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/store/editor-store.test.ts`
Expected: FAIL, `save` is called with an `{ id, graph, positions }` snapshot.

- [ ] **Step 3: Change the store**

In `apps/web/src/features/workflows/editor/store/editor-store.ts`:

1. Replace `EditorDeps` with:

```typescript
export interface EditorDeps {
  /** Called after every accepted change, undo and redo; must not throw. */
  save: (document: EditorDocument) => void;
  createId?: () => string;
}
```

2. Remove `saveStatus` from `EditorState` and from the initial state.
3. Delete `latestSave` and `persist()`, and in `commit` replace `void persist();` with `deps.save(next.document);`.

Run: `pnpm test apps/web/src/features/workflows/editor/store`
Expected: PASS. (`pnpm --filter @wira/web typecheck` still fails in `editor-page.tsx` and `editor-header.tsx`; the next steps fix them.)

- [ ] **Step 4: Add the saver context and the save status**

`apps/web/src/features/workflows/editor/store/draft-saver-context.tsx`:

```tsx
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { DraftSaver, SaveStatus } from '../../repository/draft-saver';

const DraftSaverContext = createContext<DraftSaver | null>(null);

export function DraftSaverProvider({ saver, children }: { saver: DraftSaver; children: ReactNode }) {
  return <DraftSaverContext.Provider value={saver}>{children}</DraftSaverContext.Provider>;
}

export function useDraftSaver(): DraftSaver {
  const saver = useContext(DraftSaverContext);
  if (!saver) throw new Error('useDraftSaver must be used inside DraftSaverProvider');
  return saver;
}

export function useSaveStatus(): SaveStatus {
  const saver = useDraftSaver();
  return useSyncExternalStore(saver.subscribe, saver.getStatus);
}
```

`apps/web/src/features/workflows/editor/save-status.tsx`:

```tsx
import { CheckCircle, CircleNotch, WarningCircle } from '@phosphor-icons/react';
import { Button } from '../../../components/ui/button';
import { useSaveStatus } from './store/draft-saver-context';

export function SaveStatusIndicator() {
  const status = useSaveStatus();

  if (status === 'conflict') {
    return (
      <span role="alert" className="flex items-center gap-2 text-xs text-danger">
        <WarningCircle className="size-4" aria-hidden="true" />
        Changed elsewhere
        <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span role="alert" className="flex items-center gap-1 text-xs text-danger">
        <WarningCircle className="size-4" aria-hidden="true" />
        Couldn't save
      </span>
    );
  }
  if (status === 'saving') {
    return (
      <span className="flex items-center gap-1 text-xs text-label-secondary">
        <CircleNotch className="size-4 animate-spin" aria-hidden="true" />
        Saving…
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs text-label-secondary">
      <CheckCircle className="size-4 text-success" aria-hidden="true" />
      Saved
    </span>
  );
}
```

- [ ] **Step 5: Switch queries, the repository context and the test helper**

`apps/web/src/features/workflows/repository/queries.ts`, full file:

```typescript
import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { WorkflowDetail } from '@wira/contracts';
import { newWorkflowDocument } from '../editor/model/new-workflow';
import { useWorkflowRepository } from './repository-context';
import type { WorkflowRepository } from './workflow-repository';

export const workflowKeys = {
  all: ['workflows'] as const,
  detail: (id: string) => ['workflows', id] as const,
};

export function workflowListQuery(repository: WorkflowRepository) {
  return queryOptions({ queryKey: workflowKeys.all, queryFn: () => repository.list() });
}

export function workflowQuery(repository: WorkflowRepository, id: string) {
  return queryOptions({ queryKey: workflowKeys.detail(id), queryFn: () => repository.get(id) });
}

export function useCreateWorkflow() {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => {
      const document = newWorkflowDocument();
      return repository.create({
        name,
        graph: document.graph,
        layout: { positions: document.positions },
      });
    },
    onSuccess: (workflow) => {
      queryClient.setQueryData(workflowKeys.detail(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

/** Called by the draft saver after a full save; the saver sends one request at a time, so details arrive in order. */
export function onDraftSaved(queryClient: QueryClient, detail: WorkflowDetail): void {
  queryClient.setQueryData(workflowKeys.detail(detail.id), detail);
  void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
}
```

`apps/web/src/features/workflows/repository/queries.test.ts`, full file:

```typescript
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createInMemoryWorkflowRepository, seedWorkflow } from '../../../test/in-memory-repository';
import { onDraftSaved, workflowKeys } from './queries';

describe('onDraftSaved', () => {
  it('writes the detail into the cache and invalidates the list', async () => {
    const created = await seedWorkflow(createInMemoryWorkflowRepository(), 'Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.all, [created]);
    const saved = { ...created, draftRevision: 1 };

    onDraftSaved(queryClient, saved);

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toBe(saved);
    expect(queryClient.getQueryState(workflowKeys.all)?.isInvalidated).toBe(true);
  });
});
```

`apps/web/src/features/workflows/repository/repository-context.tsx`: replace the two imports with

```typescript
import { createApiWorkflowRepository } from './api-repository';
import type { WorkflowRepository } from './workflow-repository';
```

and the body of `getDefaultRepository` with `defaultRepository ??= createApiWorkflowRepository();`.

`apps/web/src/test/render-app.tsx`: change the type import to `import type { WorkflowRepository } from '../features/workflows/repository/workflow-repository';`.

`apps/web/src/features/workflows/list/workflows-table.tsx`: import `type WorkflowSummary` from `@wira/contracts` instead of `StoredWorkflow`, type the prop as `workflows: WorkflowSummary[]` and render `{workflow.nodeCount}` instead of `{workflow.graph.nodes.length}`.

- [ ] **Step 6: Wire the editor page and header**

`apps/web/src/features/workflows/editor/editor-page.tsx`: replace the imports of `saveWorkflow`, `StoredWorkflow` and `EditorDeps` with

```typescript
import type { WorkflowDetail } from '@wira/contracts';
import { useEffect, useState } from 'react';
import { createDraftSaver } from '../repository/draft-saver';
import { onDraftSaved, workflowQuery } from '../repository/queries';
import type { EditorDeps } from './store/editor-store';
import { DraftSaverProvider } from './store/draft-saver-context';
```

(drop the old `useState` import from `react`), keep `EditorPage` as it is, and replace `WorkflowEditor` and `EditorWorkspace` with:

```tsx
function WorkflowEditor({ workflow }: { workflow: WorkflowDetail }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  // Built once per opened workflow, like the store. Later query updates only refresh header data.
  const [initial] = useState(() => ({
    id: workflow.id,
    graph: workflow.draftGraph,
    positions: workflow.draftLayout.positions,
  }));
  const [saver] = useState(() =>
    createDraftSaver({
      repository,
      workflowId: workflow.id,
      confirmed: { graph: initial.graph, positions: initial.positions },
      revision: workflow.draftRevision,
      onSaved: (detail) => onDraftSaved(queryClient, detail),
    }),
  );
  const [deps] = useState<EditorDeps>(() => ({ save: (document) => saver.save(document) }));

  useEffect(() => {
    function warnAboutUnsavedChanges(event: BeforeUnloadEvent) {
      if (saver.hasUnsavedChanges()) event.preventDefault();
    }
    window.addEventListener('beforeunload', warnAboutUnsavedChanges);
    return () => window.removeEventListener('beforeunload', warnAboutUnsavedChanges);
  }, [saver]);

  return (
    <DraftSaverProvider saver={saver}>
      <EditorStoreProvider initial={initial} deps={deps}>
        <EditorWorkspace workflow={workflow} />
      </EditorStoreProvider>
    </DraftSaverProvider>
  );
}

function EditorWorkspace({ workflow }: { workflow: WorkflowDetail }) {
  useEditorShortcuts();
  const hasSelection = useEditorStore((state) => state.ui.selectedNodeId !== null);
  const paletteVisible = usePaletteVisible();

  return (
    <div className="flex h-full flex-col">
      <EditorHeader workflow={workflow} />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <WorkflowCanvas />
        </div>
        {hasSelection ? <NodeDetailsPanel /> : paletteVisible ? <NodePalette /> : null}
      </div>
      <DeleteNodeDialog />
    </div>
  );
}
```

Update the comment above the `useQuery` call in `EditorPage` to: `// The open editor owns the document; the query only feeds header data (name, publish state).` and the `gcTime` comment to `// Drop the cache on leaving, so the next visit reads the server instead of a stale copy.`

`apps/web/src/features/workflows/editor/editor-header.tsx`, full file:

```tsx
import { ArrowLeft, Plus } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import type { WorkflowDetail } from '@wira/contracts';
import { Button } from '../../../components/ui/button';
import { SaveStatusIndicator } from './save-status';
import { useEditorStore } from './store/editor-store-context';
import { usePaletteVisible } from './store/use-palette-visible';

export function EditorHeader({ workflow }: { workflow: WorkflowDetail }) {
  const paletteVisible = usePaletteVisible();
  const openPalette = useEditorStore((state) => state.openPalette);
  const closePalette = useEditorStore((state) => state.closePalette);

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-stroke bg-surface-raised px-4">
      <Link
        to="/workflows"
        className="flex items-center gap-1 text-sm text-label-secondary hover:text-label-primary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Workflows
      </Link>
      <span className="text-label-tertiary" aria-hidden="true">
        /
      </span>
      <h1 className="min-w-0 truncate text-sm font-semibold">{workflow.name}</h1>
      <div className="ml-auto flex items-center gap-3">
        <SaveStatusIndicator />
        <Button
          size="sm"
          variant={paletteVisible ? 'secondary' : 'default'}
          aria-pressed={paletteVisible}
          // openPalette() also deselects, so one click swaps the details panel for the palette.
          onClick={() => (paletteVisible ? closePalette() : openPalette())}
        >
          <Plus className="size-4" aria-hidden="true" />
          Nodes
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Delete the localStorage repository**

```bash
git rm apps/web/src/features/workflows/repository/local-storage-repository.ts \
  apps/web/src/features/workflows/repository/local-storage-repository.test.ts \
  apps/web/src/features/workflows/repository/stored-workflow.ts
```

- [ ] **Step 8: Rewrite the page tests**

`apps/web/src/features/workflows/list/workflows-page.test.tsx`:

1. Replace the three repository imports with

```typescript
import type { WorkflowDetail } from '@wira/contracts';
import { createInMemoryWorkflowRepository, seedWorkflow } from '../../../test/in-memory-repository';
import type { WorkflowRepository } from '../repository/workflow-repository';
```

(the `@wira/contracts` import goes with the package imports at the top)

2. Replace every `createLocalStorageWorkflowRepository(memoryStorage())` with `createInMemoryWorkflowRepository()`.
3. In "lists workflows with their node count", replace `await repository.create('Lead pipeline');` with `await seedWorkflow(repository, 'Lead pipeline');`.
4. In "creates a workflow and opens it", add after the name assertion:

```typescript
    const detail = await repository.get(created?.id ?? '');
    expect(detail?.draftGraph.nodes.map((item) => item.type)).toEqual(['manual-trigger']);
    expect(Object.keys(detail?.draftLayout.positions ?? {})).toEqual([
      detail?.draftGraph.nodes[0]?.id,
    ]);
```

5. In `pendingRepository`, type the promise as `Promise<WorkflowDetail>` and change `create: (name) =>` / `inner.create(name)` to `create: (input) =>` / `inner.create(input)`.

`apps/web/src/features/workflows/editor/editor-page.test.tsx`, full file:

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryWorkflowRepository, seedWorkflow } from '../../../test/in-memory-repository';
import { renderApp } from '../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const repository = createInMemoryWorkflowRepository();
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

async function savedNodeTypes(
  repository: ReturnType<typeof createInMemoryWorkflowRepository>,
  id: string,
) {
  return (await repository.get(id))?.draftGraph.nodes.map((item) => item.type);
}

describe('EditorPage', () => {
  it('adds a node from the palette and saves it', async () => {
    const { repository, created } = await openEditor();

    fireEvent.click(paletteItem(/^Delay/));

    await waitFor(async () => {
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger', 'delay']);
      expect((await repository.get(created.id))?.draftGraph.edges).toHaveLength(1);
    });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('deletes a node after confirmation', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Merge?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Merge' })).toBeNull());
    await waitFor(async () =>
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger']),
    );
  });

  it('keeps the node when the delete dialog is cancelled', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Delete Merge' })).toBeTruthy();
  });

  it('undoes with the keyboard shortcut and saves the result', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Delay' })).toBeNull());
    await waitFor(async () =>
      expect(await savedNodeTypes(repository, created.id)).toEqual(['manual-trigger']),
    );
  });

  it('shows the loading state first', async () => {
    const repository = createInMemoryWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    renderApp(`/workflows/${created.id}`, repository);

    expect(await screen.findByText('Loading workflow…')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Lead pipeline' })).toBeTruthy();
  });

  it('shows the details panel for a selected node and brings the palette back on close', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    const card = (await screen.findByRole('button', { name: 'Delete Delay' })).closest(
      '.react-flow__node',
    );
    if (!card) throw new Error('the Delay node is not rendered');

    fireEvent.click(card);

    const details = await screen.findByRole('complementary', { name: 'Node details' });
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
    fireEvent.click(within(details).getByRole('button', { name: 'Close details' }));
    expect(await screen.findByRole('complementary', { name: 'Node palette' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
  });

  it('shows the palette in one click on "Nodes" while a node is selected', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    const card = (await screen.findByRole('button', { name: 'Delete Delay' })).closest(
      '.react-flow__node',
    );
    if (!card) throw new Error('the Delay node is not rendered');
    fireEvent.click(card);
    await screen.findByRole('complementary', { name: 'Node details' });
    const toggle = screen.getByRole('button', { name: 'Nodes' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);

    expect(await screen.findByRole('complementary', { name: 'Node palette' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('closes and reopens the palette from the header toggle', async () => {
    await openEditor();
    const toggle = screen.getByRole('button', { name: 'Nodes' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);
    expect(screen.queryByRole('complementary', { name: 'Node palette' })).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(screen.getByRole('complementary', { name: 'Node palette' })).toBeTruthy();
  });

  it('reports a failed save in the header until the next save succeeds', async () => {
    const repository = createInMemoryWorkflowRepository();
    const created = await seedWorkflow(repository, 'Lead pipeline');
    vi.spyOn(repository, 'saveDraft').mockRejectedValueOnce(new Error('offline'));
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Lead pipeline' });

    fireEvent.click(paletteItem(/^Delay/));
    expect((await screen.findByRole('alert')).textContent).toContain("Couldn't save");

    fireEvent.click(paletteItem(/^Merge/));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(await savedNodeTypes(repository, created.id)).toEqual([
      'manual-trigger',
      'delay',
      'merge',
    ]);
  });

  it('stops saving and offers a reload when the draft changed elsewhere', async () => {
    const { repository, created } = await openEditor();
    repository.saveFromElsewhere(created.id, created.draftGraph);
    const saveDraft = vi.spyOn(repository, 'saveDraft');

    fireEvent.click(paletteItem(/^Delay/));

    expect((await screen.findByRole('alert')).textContent).toContain('Changed elsewhere');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    fireEvent.click(paletteItem(/^Merge/));
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it('opens a workflow without positions laid out and saves nothing until the first edit', async () => {
    const repository = createInMemoryWorkflowRepository();
    const created = await repository.create({
      name: 'Imported',
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
          { id: 'wait', type: 'delay', typeVersion: 1, parameters: {} },
        ],
        edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
      },
    });
    const saveDraft = vi.spyOn(repository, 'saveDraft');
    const patchLayout = vi.spyOn(repository, 'patchLayout');

    renderApp(`/workflows/${created.id}`, repository);

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(patchLayout).not.toHaveBeenCalled();

    fireEvent.click(paletteItem(/^Merge/));
    await waitFor(async () =>
      expect(Object.keys((await repository.get(created.id))?.draftLayout.positions ?? {})).toHaveLength(3),
    );
  });

  it('shows the saved graph when the editor is entered again', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });
    await screen.findByText('Saved');

    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('re-reads the server when the editor is entered again', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(screen.getByRole('link', { name: 'Workflows' }));
    await screen.findByRole('link', { name: 'Lead pipeline' });
    // Another tab saved a node in the meantime.
    repository.saveFromElsewhere(created.id, {
      ...created.draftGraph,
      nodes: [
        ...created.draftGraph.nodes,
        { id: 'delay-external', type: 'delay', typeVersion: 1, parameters: {} },
      ],
    });

    fireEvent.click(screen.getByRole('link', { name: 'Lead pipeline' }));

    expect(await screen.findByRole('button', { name: 'Delete Delay' })).toBeTruthy();
  });

  it('shows a not-found state for an unknown id', async () => {
    renderApp('/workflows/missing', createInMemoryWorkflowRepository());
    expect(await screen.findByRole('heading', { name: 'Workflow not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to workflows' })).toBeTruthy();
  });
});
```

- [ ] **Step 9: Run all checks**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all pass; `rg -n "stored-workflow|local-storage-repository|saveStatus|saveWorkflow" apps/web/src` prints nothing.

- [ ] **Step 10: Ask the user to review, then commit**

```bash
git add -A apps/web
git commit -m "feat(web): save workflows to the API"
```

---

### Task 7: Publish, Run and the publish badge

**Files:**

- Create: `apps/web/src/features/workflows/editor/action-errors.tsx`, `action-errors.test.ts`
- Create: `apps/web/src/features/workflows/editor/publish-badge.tsx`, `run-toast.tsx`, `header-actions.tsx`, `header-actions.test.tsx`
- Modify: `apps/web/src/features/workflows/repository/queries.ts`, `apps/web/src/features/workflows/editor/editor-header.tsx`

**Interfaces:**

- Consumes: Task 4 errors and repository, Task 5 `DraftSaveError`, Task 6 `useDraftSaver`, `useSaveStatus`, `EditorHeader({ workflow })`.
- Produces: `describeActionError(action: 'publish' | 'run', error): { title: string; description?: string }`, `showActionError(action, error)`; `runQuery(repository, id)`; `PublishBadge({ workflow })`; `RunToast`, `showRunToast(runId)`; `HeaderActions({ workflowId })`.

Until the next M2 spec adds definitions for Condition, Merge and Delay, only trigger-only drafts publish and run; the tests use trigger-only and empty graphs.

- [ ] **Step 1: Write the failing error-copy tests**

`apps/web/src/features/workflows/editor/action-errors.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api';
import { DraftSaveError } from '../repository/draft-saver';
import { DraftConflictError, InvalidGraphApiError } from '../repository/workflow-repository';
import { describeActionError } from './action-errors';

function issues(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    code: 'unknown_node',
    message: `issue ${index + 1}`,
  }));
}

describe('describeActionError', () => {
  it('lists graph issues under the action title', () => {
    expect(describeActionError('publish', new InvalidGraphApiError(issues(2)))).toEqual({
      title: "Can't publish",
      description: 'issue 1\nissue 2',
    });
  });

  it('shows at most five issues and counts the rest', () => {
    expect(describeActionError('run', new InvalidGraphApiError(issues(7)))).toEqual({
      title: "Can't run",
      description: 'issue 1\nissue 2\nissue 3\nissue 4\nissue 5\nand 2 more',
    });
  });

  it('asks to save first when the flush failed', () => {
    const error = new DraftSaveError();
    expect(describeActionError('publish', error)).toEqual({
      title: 'Save the workflow before publishing',
      description: error.message,
    });
    expect(describeActionError('run', error).title).toBe('Save the workflow before running');
  });

  it('reports a conflict as changed elsewhere', () => {
    expect(describeActionError('publish', new DraftConflictError()).title).toBe(
      'Changed elsewhere',
    );
  });

  it('points at the worker when a run cannot start', () => {
    const error = new ApiError(503, { message: 'unavailable' }, 'POST failed with status 503');
    expect(describeActionError('run', error)).toEqual({
      title: "Couldn't start the run. Is the worker running?",
    });
  });

  it('falls back to the error message', () => {
    expect(describeActionError('publish', new Error('offline'))).toEqual({
      title: "Can't publish",
      description: 'offline',
    });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/action-errors.test.ts`
Expected: FAIL, `./action-errors` missing.

- [ ] **Step 3: Implement the error copy**

`apps/web/src/features/workflows/editor/action-errors.tsx`:

```tsx
import { toast } from 'sonner';
import { ApiError } from '../../../api';
import { DraftSaveError } from '../repository/draft-saver';
import { DraftConflictError, InvalidGraphApiError } from '../repository/workflow-repository';

export type HeaderAction = 'publish' | 'run';

const MAX_LISTED_ISSUES = 5;

export function describeActionError(
  action: HeaderAction,
  error: unknown,
): { title: string; description?: string } {
  const title = action === 'publish' ? "Can't publish" : "Can't run";
  if (error instanceof InvalidGraphApiError) {
    const listed = error.issues.slice(0, MAX_LISTED_ISSUES).map((issue) => issue.message);
    const rest = error.issues.length - listed.length;
    return { title, description: [...listed, ...(rest > 0 ? [`and ${rest} more`] : [])].join('\n') };
  }
  if (error instanceof DraftSaveError) {
    return {
      title: `Save the workflow before ${action === 'publish' ? 'publishing' : 'running'}`,
      description: error.message,
    };
  }
  if (error instanceof DraftConflictError) return { title: 'Changed elsewhere' };
  if (action === 'run' && error instanceof ApiError && error.status === 503) {
    return { title: "Couldn't start the run. Is the worker running?" };
  }
  return { title, description: error instanceof Error ? error.message : String(error) };
}

export function showActionError(action: HeaderAction, error: unknown): void {
  const { title, description } = describeActionError(action, error);
  toast.error(title, {
    description: description && <span className="whitespace-pre-line">{description}</span>,
  });
}
```

Run: `pnpm test apps/web/src/features/workflows/editor/action-errors.test.ts`
Expected: PASS.

- [ ] **Step 4: Write the failing header tests**

`apps/web/src/features/workflows/editor/header-actions.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../api';
import { createInMemoryWorkflowRepository, seedWorkflow } from '../../../test/in-memory-repository';
import { renderApp } from '../../../test/render-app';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openEditor(repository = createInMemoryWorkflowRepository()) {
  const created = await seedWorkflow(repository, 'Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

function button(name: string) {
  return screen.getByRole('button', { name }) as HTMLButtonElement;
}

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

describe('header actions', () => {
  it('publishes the draft and updates the badge', async () => {
    await openEditor();
    expect(screen.getByText('Not published')).toBeTruthy();

    fireEvent.click(button('Publish'));

    expect(await screen.findByText('Published version 1')).toBeTruthy();
    expect(await screen.findByText('Published · v1')).toBeTruthy();
  });

  it('shows unpublished changes after an edit to a published draft', async () => {
    await openEditor();
    fireEvent.click(button('Publish'));
    await screen.findByText('Published · v1');

    fireEvent.click(paletteItem(/^Delay/));

    expect(await screen.findByText('Unpublished changes')).toBeTruthy();
  });

  it('lists graph issues when publishing fails validation', async () => {
    const repository = createInMemoryWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });

    fireEvent.click(button('Publish'));

    expect(await screen.findByText("Can't publish")).toBeTruthy();
    expect(screen.getByText(/expected exactly one trigger, found 0/)).toBeTruthy();
    expect(screen.getByText('Not published')).toBeTruthy();
  });

  it('saves pending edits before publishing', async () => {
    const { repository } = await openEditor();
    const saveDraft = vi.spyOn(repository, 'saveDraft');
    const publish = vi.spyOn(repository, 'publish');
    fireEvent.click(paletteItem(/^Delay/));

    fireEvent.click(button('Publish'));

    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(saveDraft.mock.invocationCallOrder[0]).toBeLessThan(
      publish.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('test-runs the draft with an empty payload and reports the result', async () => {
    const { repository, created } = await openEditor();
    const startTestRun = vi.spyOn(repository, 'startTestRun');

    fireEvent.click(button('Run'));

    expect(await screen.findByText('Run succeeded')).toBeTruthy();
    expect(startTestRun).toHaveBeenCalledWith(created.id, { triggerPayload: {} });
  });

  it('shows the failure message of a failed run', async () => {
    const { repository } = await openEditor();
    const getRun = repository.getRun.bind(repository);
    vi.spyOn(repository, 'getRun').mockImplementation(async (id) => ({
      ...(await getRun(id)),
      status: 'failed',
      error: { message: 'transform blew up' },
    }));

    fireEvent.click(button('Run'));

    expect(await screen.findByText('Run failed: transform blew up')).toBeTruthy();
  });

  it('points at the worker when the run cannot start', async () => {
    const { repository } = await openEditor();
    vi.spyOn(repository, 'startTestRun').mockRejectedValue(
      new ApiError(503, { message: 'unavailable' }, 'POST failed with status 503'),
    );

    fireEvent.click(button('Run'));

    expect(await screen.findByText("Couldn't start the run. Is the worker running?")).toBeTruthy();
  });

  it('disables Publish and Run after a conflict', async () => {
    const { repository, created } = await openEditor();
    repository.saveFromElsewhere(created.id, created.draftGraph);

    fireEvent.click(paletteItem(/^Delay/));

    await screen.findByText('Changed elsewhere');
    expect(button('Publish').disabled).toBe(true);
    expect(button('Run').disabled).toBe(true);
  });
});
```

The `Run failed` test overrides the in-memory run, whose `error` is `null` by default; `RunView.error` is `{ message } | null`.

- [ ] **Step 5: Run them to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/header-actions.test.tsx`
Expected: FAIL, no "Publish" button.

- [ ] **Step 6: Implement the badge, the run toast and the actions**

Append to `apps/web/src/features/workflows/repository/queries.ts`:

```typescript
const RUN_POLL_MS = 1000;

export function runQuery(repository: WorkflowRepository, id: string) {
  return queryOptions({
    queryKey: ['runs', id] as const,
    queryFn: () => repository.getRun(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'succeeded' || status === 'failed' ? false : RUN_POLL_MS;
    },
  });
}
```

`apps/web/src/features/workflows/editor/publish-badge.tsx`:

```tsx
import type { WorkflowDetail } from '@wira/contracts';
import { cn } from '../../../lib/cn';

export function PublishBadge({ workflow }: { workflow: WorkflowDetail }) {
  const label =
    workflow.latestVersion === 0
      ? 'Not published'
      : workflow.hasUnpublishedChanges
        ? 'Unpublished changes'
        : `Published · v${workflow.latestVersion}`;
  const published = workflow.latestVersion > 0 && !workflow.hasUnpublishedChanges;

  return (
    <span
      className={cn(
        'rounded-control border px-2 py-0.5 text-xs',
        published
          ? 'border-success text-success'
          : 'border-stroke-strong text-label-secondary',
      )}
    >
      {label}
    </span>
  );
}
```

`apps/web/src/features/workflows/editor/run-toast.tsx`:

```tsx
import { CheckCircle, CircleNotch, XCircle } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { runQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';

const FINISHED_TOAST_MS = 5000;

export function RunToast({ runId, toastId }: { runId: string; toastId: string }) {
  const repository = useWorkflowRepository();
  const run = useQuery(runQuery(repository, runId));
  const status = run.data?.status;
  const finished = status === 'succeeded' || status === 'failed';

  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => toast.dismiss(toastId), FINISHED_TOAST_MS);
    return () => clearTimeout(timer);
  }, [finished, toastId]);

  if (status === 'succeeded') {
    return (
      <span className="flex items-center gap-2 text-sm">
        <CheckCircle className="size-4 text-success" aria-hidden="true" />
        Run succeeded
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="flex items-center gap-2 text-sm text-danger">
        <XCircle className="size-4" aria-hidden="true" />
        Run failed: {run.data?.error?.message ?? 'unknown error'}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      <CircleNotch className="size-4 animate-spin" aria-hidden="true" />
      Running…
    </span>
  );
}

export function showRunToast(runId: string): void {
  const toastId = `run-${runId}`;
  toast(<RunToast runId={runId} toastId={toastId} />, { id: toastId, duration: Infinity });
}
```

`Toaster` is mounted in `src/app-layout.tsx`, inside the router and therefore inside `QueryClientProvider` and `WorkflowRepositoryProvider`; sonner renders toasts in the `Toaster`'s React tree, so `RunToast` can use both. If a test shows the toast cannot see the providers, stop and report instead of moving providers around.

`apps/web/src/features/workflows/editor/header-actions.tsx`:

```tsx
import { Play, UploadSimple } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/button';
import { workflowKeys } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { showActionError } from './action-errors';
import { showRunToast } from './run-toast';
import { useDraftSaver, useSaveStatus } from './store/draft-saver-context';

export function HeaderActions({ workflowId }: { workflowId: string }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  const saver = useDraftSaver();
  const conflict = useSaveStatus() === 'conflict';

  const publish = useMutation({
    mutationFn: async () => {
      await saver.flush();
      return repository.publish(workflowId);
    },
    onSuccess: (version) => {
      toast.success(`Published version ${version.version}`);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.detail(workflowId) });
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
    onError: (error) => showActionError('publish', error),
  });

  const run = useMutation({
    mutationFn: async () => {
      await saver.flush();
      return repository.startTestRun(workflowId, { triggerPayload: {} });
    },
    onSuccess: (started) => showRunToast(started.id),
    onError: (error) => showActionError('run', error),
  });

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={conflict || publish.isPending}
        onClick={() => publish.mutate()}
      >
        <UploadSimple className="size-4" aria-hidden="true" />
        Publish
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={conflict || run.isPending}
        onClick={() => run.mutate()}
      >
        <Play className="size-4" aria-hidden="true" />
        Run
      </Button>
    </>
  );
}
```

In `apps/web/src/features/workflows/editor/editor-header.tsx`, import `HeaderActions` and `PublishBadge`, and render them between `<SaveStatusIndicator />` and the Nodes button:

```tsx
        <SaveStatusIndicator />
        <PublishBadge workflow={workflow} />
        <HeaderActions workflowId={workflow.id} />
```

- [ ] **Step 7: Run the tests**

Run: `pnpm test apps/web`
Expected: PASS. If sonner fails in happy-dom because `window.matchMedia` is missing, stub it in `renderApp` with `vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))` and mention it in the review.

- [ ] **Step 8: Run all checks**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all pass.

- [ ] **Step 9: Ask the user to review, then commit**

```bash
git add apps/web
git commit -m "feat(web): publish and test-run workflows from the editor"
```

---

### Task 8: Docs, full checks and the manual check

**Files:**

- Modify: `apps/web/AGENTS.md`, `apps/api/AGENTS.md`, `packages/db/AGENTS.md`

- [ ] **Step 1: Update `apps/web/AGENTS.md`**

Replace the bullet that starts with "Workflows are stored behind `WorkflowRepository`" with:

```markdown
- Workflows come from the API through `WorkflowRepository` (`features/workflows/repository/`): `api-repository.ts` in the app, `src/test/in-memory-repository.ts` in tests. Server data goes through TanStack Query; the open editor document lives in the editor store.
- Saving: the store calls `deps.save(document)` after every change, undo and redo; the draft saver (`repository/draft-saver.ts`) sends a layout PATCH when only positions changed (same `graph` object as the last confirmed document) and a revision-checked draft PUT otherwise, one request at a time. Components never call the repository to save. Publish and Run call `saver.flush()` first.
- Node positions live in the workflow layout, never in the graph. Nodes without a stored position get the fallback layout in the browser and are saved with the next edit.
```

- [ ] **Step 2: Update `apps/api/AGENTS.md` and `packages/db/AGENTS.md`**

Read both files first, then add, next to the existing module and query conventions:

- `apps/api/AGENTS.md`: `- Test runs live in the runs module (`POST /workflows/:id/test-runs`): validate the draft, freeze it with `freezeTestSnapshot` (a `workflow_versions` row with `kind = 'test'`), then launch it like a published version. Production triggers only run published versions.`
- `packages/db/AGENTS.md`: `- Version rows are created only by `publishDraft` (locks the workflow row, increments `latest_version`) and `freezeTestSnapshot` (locks the workflow row, reuses the newest test row with an equal graph). `saveDraft` increments `draft_revision` only when `baseRevision` matches; `patchDraftLayout` changes neither the revision nor `updated_at`.`

- [ ] **Step 3: Run every check**

Run: `docker compose up -d && pnpm db:migrate && pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration`
Expected: all pass. `pnpm db:migrate` runs only against the local database from `.env.local`; never point it elsewhere.

- [ ] **Step 4: Manual check (with the user)**

With `pnpm dev` running, go through the spec's "Done when" and manual check list:

1. Create a workflow, add nodes and move them, reload: the same graph and positions appear.
2. In the browser's network panel, moving a node sends `PATCH /api/workflows/:id/layout`; adding one sends `PUT /api/workflows/:id/draft`.
3. Open the workflow in a second tab, edit in the first, then edit in the second: the second shows "Changed elsewhere" and stops saving.
4. A trigger-only workflow: Publish shows "Published version 1" and the badge "Published · v1"; Run ends with "Run succeeded".
5. Add a Condition node and publish: the toast lists `unknown node condition@1`.
6. Stop the worker and Run: the toast says "Couldn't start the run. Is the worker running?".
7. Create a workflow without a layout. The API listens on `API_PORT` (3001 in `.env.example`); if the user changed it, ask for the value rather than reading `.env.local`:

   ```bash
   curl -X POST "http://localhost:$API_PORT/workflows" -H 'content-type: application/json' -d '{
     "name": "Curl",
     "graph": {
       "formatVersion": 1,
       "nodes": [
         { "id": "trigger", "type": "manual-trigger", "typeVersion": 1, "parameters": {} },
         { "id": "shape", "type": "transform", "typeVersion": 1, "parameters": { "fields": { "a": "/trigger/a" } } }
       ],
       "edges": [{ "id": "e1", "source": "trigger", "target": "shape" }]
     }
   }'
   ```

   Open it: both nodes are laid out. Move one, reload: every position persisted.

Report each result to the user; anything that fails goes through `systematic-debugging` before a fix.

- [ ] **Step 5: Ask the user to review, then commit**

```bash
git add apps/web/AGENTS.md apps/api/AGENTS.md packages/db/AGENTS.md
git commit -m "docs: document saving, layout and test runs"
```
