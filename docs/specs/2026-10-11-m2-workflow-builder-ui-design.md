# M2: Workflow builder UI — design

- **Date:** 2026-10-11
- **Milestone:** M2 Frontend graph migration (local, no auth)
- **Status:** Approved

## Goal

Port the workflow graph editor from the previous project (MIRA, `../MIRA/frontend`) into `apps/web`, rebuilt on WIRA's `WorkflowGraph` contract with a simpler state model. Users can list workflows, create one, and edit its graph on a React Flow canvas with drag and drop. Workflows are stored in the browser (localStorage) behind a repository interface; the API is not involved yet.

**Done when:** from `/workflows` I can create a workflow, open it, add Condition, Merge and Delay nodes by clicking and by dragging from the palette, attach nodes through "+" buttons, connect, reconnect and delete edges, delete nodes with confirmation, undo and redo, reload the page and see the same graph and viewport; the manual browser check (section 9) passes; `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.

## Scope

This spec covers the first part of M2: routing and pages, the canvas, and the editor state model. Later M2 work gets its own specs:

- Connecting the editor to the API: save drafts, publish versions, start runs.
- Node palette driven by node definitions from `packages/contracts`; parameter forms generated from parameter schemas.
- The server-sent events endpoint and the run viewer.
- Validation feedback in the editor.

## Non-goals

- Anything API-related: no calls to `apps/api`, no MIRA schemas, DTOs, YAML or mock API code.
- MIRA nodes other than Condition, Merge and Delay (and the trigger, which WIRA already has). No dental, AI, messaging, media, tag, webhook or job-source nodes.
- Node definitions and worker implementations for Condition, Merge and Delay. They are editor-only node types for now.
- Parameter forms and the template-variable editor. The details panel shows a placeholder.
- ELK auto-layout and the horizontal/vertical direction toggle. The canvas is left to right.
- Execution lists, run views and status overlays.
- Debounced autosave (section 5).

## Related ADRs

- **ADR-0005** (React + Vite SPA): unchanged; routes stay code-based in `src/router.tsx`.
- **ADR-0014** (local first; graph migration before the lead pipeline): this is the migration it describes. Data stays in the browser, so no new service is exposed.
- **ADR-0002** (database is source of truth): unaffected; the editor does not read run state.
- **New ADR-0015** (frontend stack and editor state): records Tailwind 4 with shadcn primitives and themeable tokens, Phosphor icons, Zustand stores scoped to each editor through React context, and the split between TanStack Query (server data) and the editor store (the open document).

The M1 Track A spec deferred "ports on edges" to M3. This spec adds optional handles to `WorkflowEdge` now (section 2), because the editor needs them to draw Condition branches. The interpreter does not read them until the Condition node is implemented.

## Design

### 1. Routes and pages

Code-based routes in `apps/web/src/router.tsx`:

| Path                     | Page                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| `/`                      | Redirects to `/workflows`.                                                                     |
| `/workflows`             | Table of workflows (name, node count, last updated) and a **Create workflow** button.          |
| `/workflows/$workflowId` | Editor: header (back link, name, save status), canvas, palette sidebar, node details panel.    |

- A root layout renders the app header and an `<Outlet />`. The existing API health check moves into the header as a small status badge, replacing `pages/home.tsx`.
- **Create workflow** opens a dialog with a name field. Submitting creates the workflow and navigates to its editor.
- The table shows an empty state with the same create button when there are no workflows. Rows link to the editor.
- An unknown `$workflowId` shows a not-found state with a link back to the list.

### 2. Contract and core changes

The only changes outside `apps/web`.

**`packages/contracts/src/workflow/graph.ts`:**

```typescript
export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().min(1).optional(),
  targetHandle: z.string().min(1).optional(),
});
```

The change is additive: `formatVersion` stays `1` and every stored graph remains valid.

**`packages/core/src/engine/validate.ts`:** the duplicate-edge key becomes `source:sourceHandle->target`, so a Condition's `true` and `false` edges may lead to the same node. A test covers it.

The worker's interpreter is unchanged and ignores handles. Known gap: a graph with a Condition node cannot run until the Condition node is implemented (later M2 or M3 work).

### 3. Folder structure (`apps/web/src`)

```
main.tsx, router.tsx, index.css
components/ui/              shadcn primitives, added only when used
lib/                        cn(), query client
features/workflows/
  repository/               WorkflowRepository interface, localStorage version, query options, mutations
  list/                     WorkflowsPage, CreateWorkflowDialog
  editor/
    catalog.ts              editor node presentation: label, description, icon
    dnd.ts                  drag-and-drop MIME type and drag preview ids
    document/               pure functions, no React: node specs (handles, rules), commands,
                            connection rules, placement, fallback layout
    store/                  buildView ("+" placeholders), createEditorStore, EditorStoreProvider,
                            useEditorStore, keyboard shortcuts
    canvas/                 WorkflowCanvas, WorkflowNode, WorkflowEdge, AddNodePlaceholder, controls
    palette/                NodePalette (click and drag source)
    details/                NodeDetailsPanel (placeholder)
    editor-page.tsx
```

`editor/document/` imports only `@wira/contracts` and its own files. It must not import React, React Flow or Zustand, so every rule is unit-testable on plain objects. If it later proves useful to the API (for example the connection rules), it moves to `packages/core` unchanged.

**New dependencies (`apps/web` only):** `@xyflow/react` 12, `zustand` 5, `tailwindcss` 4 with `@tailwindcss/vite`, `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `tw-animate-css`, `@phosphor-icons/react`, `sonner`. Not carried over from MIRA: `elkjs`, `js-yaml`, TanStack Form and Table, `date-fns`, `react-dropzone`, the Untitled UI icon shim.

**Styling:** MIRA's design tokens move to `index.css` as CSS variables with neutral names (`--surface-*`, `--label-*`, `--accent-*`, `--canvas-*`), mapped to Tailwind utilities through `@theme inline`. A client theme overrides the variables; components never use raw colours. The Roboto font import is dropped in favour of the system font stack.

### 4. Node catalog (`editor/catalog.ts`)

A web-only table keyed by WIRA node `type`. Every node is created with `typeVersion: 1` and `parameters: {}`.

| Type             | Label          | Inputs                 | Outputs            | Notes                                                    |
| ---------------- | -------------- | ---------------------- | ------------------ | -------------------------------------------------------- |
| `manual-trigger` | Manual trigger | none                   | one                | Created with the workflow; cannot be deleted; not in the palette. Label from `nodeDefinitions`. |
| `condition`      | Condition      | one                    | `true`, `false`    | Branch labels "True" and "False" on handles and edges.   |
| `merge`          | Merge          | one, many edges        | one                |                                                          |
| `delay`          | Delay          | one                    | one                |                                                          |

The table is split in two so that `document/` stays free of React:

- **Behaviour** (`document/node-specs.ts`): `inputs` (`0 | 1`), `acceptsManyIncoming` (boolean), `outputs` (list of handle ids; a single output uses no handle id, so its edges have no `sourceHandle`) and `deletable`. Unknown types get one input and one output.
- **Presentation** (`catalog.ts`): `label`, `description` and `icon` (Phosphor component), plus `PALETTE_NODE_TYPES`. The palette lists Condition, Merge and Delay in one "Flow" section.

These entries are replaced by node definitions from `packages/contracts` plus a web-side presentation map when the palette becomes definition-driven.

### 5. Repository and server state

```typescript
interface StoredWorkflow {
  id: string;
  name: string;
  graph: WorkflowGraph;
  positions: Record<string, { x: number; y: number }>;
  createdAt: string;
  updatedAt: string;
}

interface WorkflowRepository {
  list(): Promise<StoredWorkflow[]>;
  get(id: string): Promise<StoredWorkflow | null>;
  create(name: string): Promise<StoredWorkflow>;
  save(workflow: Pick<StoredWorkflow, 'id' | 'graph' | 'positions'>): Promise<StoredWorkflow>;
}
```

- **localStorage version:** one key, `wira.workflows.v1`, holding an array of stored workflows. Reads parse each entry with a web-local Zod schema that reuses `WorkflowGraph` from contracts; an entry that fails is skipped and logged with `console.warn`. `create` generates ids with `crypto.randomUUID()` and seeds a graph with one `manual-trigger` node at `{ x: 0, y: 0 }`. `save` updates `updatedAt`.
- The methods are async so the API version can replace this one without changing callers.
- **TanStack Query:** `workflowListQuery()` and `workflowQuery(id)` query options; a `useCreateWorkflow` mutation; and a plain `saveWorkflow(repository, queryClient, input)` function, which the editor store calls. A successful save writes the result into the detail query cache and invalidates the list.
- **Autosave:** after every accepted command, undo and redo, the editor calls `save` immediately. Commands are already discrete (a drag commits one `moveNode` on drop) and localStorage writes are synchronous, so there is nothing to debounce. When the API repository arrives, any debouncing or request ordering belongs inside it, not in the editor.
- **Save status:** `saved` or `error`, shown in the editor header. An error shows a toast and keeps the document in the store; the next command retries the save.

### 6. Editor store

One Zustand vanilla store per opened workflow, provided through React context.

- `editor-page.tsx` loads the workflow with `useQuery(workflowQuery(id))`, then renders `<EditorStoreProvider key={workflow.id} initial={workflow}>`.
- The provider creates the store once with `useState(() => createEditorStore(initial, deps))` and provides the store instance (never changing values) through context. `deps` is `{ save(document): Promise<void> }`; the editor page implements it with `saveWorkflow`, and tests pass a fake.
- Components read state with `useEditorStore(selector)`. Selectors return stored values or primitives; one that builds a new object on every call re-renders forever.
- Once open, the editor owns the document; refetches of the query do not reset it.

**State:**

```typescript
interface EditorDocument {
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];      // at most 50
  future: EditorDocument[];
  view: { nodes: Node[]; edges: Edge[] };   // React Flow objects
  ui: {
    selectedNodeId: string | null;
    palette: { open: boolean; target: AddTarget | null };
    pendingDeleteNodeId: string | null;
    focusNodeId: string | null;
  };
  saveStatus: 'saved' | 'error';
  // actions: dispatch, undo, redo, onNodesChange, onEdgesChange, selectNode,
  // openPalette, closePalette, addFromPalette, requestDelete, cancelDelete,
  // confirmDelete, clearFocus (the canvas dispatches connect and reconnect)
}

type AddTarget = { sourceId: string; sourceHandle?: string };
```

**Two layers:**

- **Document** (`document`): what is saved and undone. It changes only through `dispatch(command)`, `undo()` and `redo()`.
- **View** (`view`): React Flow's `nodes` and `edges`, rebuilt from the document by `buildView(document, previousView)` after every document change. `buildView` keeps React Flow's `measured` and `selected` fields by id, and adds "+" placeholder nodes and their dashed edges. `onNodesChange` and `onEdgesChange` apply changes (`applyNodeChanges`, `applyEdgeChanges`) to the view only: position changes during a drag, measured dimensions, selection. Remove changes are ignored; React Flow's delete key is disabled (`deleteKeyCode={null}`).

React Flow is fully controlled by the store: `<ReactFlow nodes={view.nodes} edges={view.edges} ...>`. There is no second copy of nodes in component state.

**Commands** (`document/commands.ts`):

```typescript
type EditorCommand =
  | { type: 'addNode'; nodeType: string; position?: XYPosition; attachTo?: AddTarget; autoConnect?: boolean }
  | { type: 'connect'; connection: ConnectionInput }
  | { type: 'reconnect'; edgeId: string; connection: ConnectionInput }
  | { type: 'deleteEdge'; edgeId: string }
  | { type: 'deleteNode'; nodeId: string }
  | { type: 'moveNode'; nodeId: string; position: XYPosition; attachTo?: AddTarget };

type ConnectionInput = { source: string; sourceHandle?: string | null; target: string };

function applyCommand(
  document: EditorDocument,
  command: EditorCommand,
  createId?: () => string, // defaults to crypto.randomUUID; tests pass a counter
): EditorDocument;
```

- `applyCommand` is pure and returns the same object when it rejects a command (unknown node or edge, a connection-rule violation) or when the command changes nothing (for example `moveNode` to the current position without `attachTo`). The store records history, rebuilds the view and saves only when the returned object differs.
- `addNode` creates a node with id `${nodeType}-${crypto.randomUUID()}`. Its position comes from `position`, or from placement (section 7) when attached. With `autoConnect`, it connects to the single unconnected output if exactly one exists.
- `deleteNode` removes the node, its edges and its position; the trigger cannot be deleted.
- `moveNode` with `attachTo` also connects the moved node to that output when the connection rules allow it.

**Connection rules** (`document/connection-rules.ts`): one function, `canConnect(document, connection)`, used by React Flow's `isValidConnection` (visual feedback while dragging) and inside `applyCommand` (the guard).

- No self-loops.
- No edge into a node with no inputs (the trigger).
- An output (node plus handle) has at most one outgoing edge. On reconnect, the edge being moved does not count against its own output.
- A node accepts one incoming edge unless its node spec has `acceptsManyIncoming` (Merge).
- No edge that would create a cycle.

**Undo and redo:** each accepted command pushes the previous document onto `past` (capped at 50) and clears `future`. `undo` and `redo` swap snapshots, rebuild the view, save, and clear `selectedNodeId` or `pendingDeleteNodeId` when that node no longer exists. Shortcuts: ⌘/Ctrl+Z (undo), ⇧⌘/Ctrl+Shift+Z and Ctrl+Y (redo), ignored when focus is in an input, textarea or contenteditable element.

**Fallback layout:** when the store is created, nodes without a position get one from `document/fallback-layout.ts`: column by breadth-first distance from the trigger, row by order within the column; unreachable nodes go in one extra column. This does not create history or trigger a save.

### 7. Canvas behaviour

**Nodes and edges.** One `WorkflowNode` component renders every type from its catalog entry: icon, label, input handle on the left, output handles on the right (Condition's labelled "True" and "False"). One `WorkflowEdge` component (MIRA's bezier edge with an arrow marker) shows the branch label for Condition edges and a hover toolbar with **Delete** (`deleteEdge`).

**Adding nodes.**

1. **Click a palette item.** With a palette target set, dispatch `addNode` with `attachTo: target`. Otherwise dispatch `addNode` with a free position (to the right of the rightmost node) and `autoConnect: true`. Then clear the target.
2. **Drag a palette item onto the canvas.** `dragstart` sets the node type under the MIME type `application/x-wira-node-type` and uses a hidden rendered node card as the drag image. On drop, the canvas converts the pointer to flow coordinates (`screenToFlowPosition`) and hit-tests "+" placeholders: on a placeholder, `addNode` with `attachTo`; elsewhere, `addNode` at the drop position, unconnected.
3. **Click a "+" placeholder.** Open the palette with that output as the target.
4. **Drag an unconnected node onto a "+" placeholder.** On drag stop, hit-test placeholders (excluding the dragged node's own) and dispatch `moveNode` with `attachTo`. Without a hit, `moveNode` with the new position only.

After an add, `ui.focusNodeId` is set; the canvas pans to the node with a short animation if it is outside the visible area, then clears it.

**"+" placeholders.** Built by `buildView`: one for each output with no outgoing edge, positioned to the right of its output handle (Condition's two are offset vertically), each joined by a dashed edge. While a node is dragged, its placeholders move with it in the view.

**Connecting.** Dragging from an output handle to an input handle dispatches `connect`; `isValidConnection` blocks invalid targets. Edges are reconnectable at the target end: dropping the end on another input dispatches `reconnect`.

**Selection and deletion.** Clicking a node selects it and opens the details panel (type, label, id, "Parameters arrive with node definitions"). The node toolbar shows **Delete** for deletable nodes; it sets `pendingDeleteNodeId` and opens a confirmation dialog; confirming dispatches `deleteNode`.

**Placement** (`document/placement.ts`, ported from MIRA's `resolve-appended-node-position` and `resolve-palette-orphan-position`): a node attached to an output goes one column (node width plus 96 px) to the right of its source, level with it for a single output and 60 px up or down for Condition's `true` and `false`; free nodes go to the next slot right of the rightmost node. Positions snap to a 12 px grid.

**Viewport.** On first open, fit the graph anchored left and centred vertically (MIRA's `ApplyInitialViewport`). On `onMoveEnd`, store the viewport in localStorage under `wira.viewport.<workflowId>`; later visits restore it. Controls overlay (zoom in, zoom out, fit view, undo, redo) ported from MIRA's `WorkflowCanvasControls`.

### 8. Ported from MIRA, and what changes

| MIRA                                                               | WIRA                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `WorkflowEditorContext` (640 lines, all state and actions)          | Editor store (section 6); context carries only the store instance.                          |
| `useWorkflowSidebarStore`, `useWorkflowValidationStore`, modal store | Fields in the editor store's `ui`; validation and modal width dropped.                     |
| `useNodesState` copy plus `isDraggingNodeRef` guard                 | Controlled React Flow from `view`.                                                          |
| `useWorkflowHistory` reducer with `stateRef`                        | `past` and `future` in the store.                                                           |
| Step pointers (`next`, `on_positive`, `on_negative`), merge `input1`/`input2` | Explicit edges with optional `sourceHandle`; Merge takes many incoming edges.      |
| `buildGraphFromDto`, `workflow-graph-mutations`, YAML serialisation | `applyCommand` and `buildView` on `WorkflowGraph`.                                          |
| ELK layout, direction toggle                                       | Placement rules and the fallback layout.                                                    |
| Module-level viewport memory                                       | localStorage per workflow.                                                                  |
| Node card, handles, edge, edge toolbar, add-node button, canvas controls, palette drag image | Ported, restyled with WIRA tokens.                                  |

### 9. Testing

Vitest `unit` project; component tests use `// @vitest-environment happy-dom` and Testing Library, as `home.test.tsx` does today.

- **Document logic** (most coverage): `applyCommand` for every command, including rejection returning the same object; every connection rule; placement; the fallback layout; `buildView` placeholders (none on connected outputs, two on an unconnected Condition, preserved `measured` and `selected`).
- **Store:** dispatch records history and saves once; a rejected command does neither; drag position changes touch only the view and `moveNode` adds one history entry; undo and redo restore snapshots and clear stale selection; save failure sets `saveStatus: 'error'`.
- **Repository:** localStorage round trip; `create` seeds the trigger; a corrupt entry is skipped.
- **Components:** the workflows table rows and empty state; the create dialog creates and navigates; clicking a palette item adds a node; confirming delete removes a node; the canvas renders with `ResizeObserver` and `DOMMatrixReadOnly` stubbed.
- **Contracts and core:** an edge with handles parses; `validateGraph` accepts `true` and `false` edges to the same target.
- **Manual browser check** (pointer drag and drop cannot be exercised reliably in happy-dom): drag from the palette to empty canvas and onto a "+"; drag an unconnected node onto a "+"; connect, reconnect and delete edges; delete a node; undo and redo with buttons and shortcuts; reload and confirm the graph and viewport persist.

### 10. Docs

- `docs/adr/0015-frontend-stack-and-editor-state.md` (new).
- `apps/web/AGENTS.md`: edits go through commands; `editor/document/` stays free of React, React Flow and Zustand; TanStack Query holds server data and the editor store holds the open document; shadcn components are added only when used; colours come from theme variables.
- Notion roadmap: tick the M2 items this delivers after merge.
