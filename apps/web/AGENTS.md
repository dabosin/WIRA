# apps/web

React + Vite SPA with TanStack Router (code-based routes in `src/router.tsx`) and TanStack Query.

- The dev server proxies `/api/*` to the API (address from the root `.env.local`), so the app calls relative `/api` paths and needs no CORS.
- Parse every API response with the matching schema from `@wira/contracts` (`src/api.ts`). Never define response types by hand.
- Run state comes from the API (our database), never from Hatchet (ADR-002).
- Styling: Tailwind 4 utilities mapped to theme tokens in `src/index.css`. Components never use raw colours; a client theme overrides the CSS variables in `:root`. UI primitives live in `src/components/ui/` (shadcn style on `radix-ui`) and are added only when used. Icons come from `@phosphor-icons/react` (ADR-0015).
- Workflows come from the API through `WorkflowRepository` (`features/workflows/repository/`): `api-repository.ts` in the app, `src/test/fake-workflow-repository.ts` in tests. Server data goes through TanStack Query; the open editor document lives in the editor store.
- Saving: the store calls `deps.save(document)` after every accepted command, undo and redo; `DraftAutosaver` (`repository/draft-autosaver.ts`) debounces them (`debounceMs` 1000, `maxWaitMs` 5000 from the first unsaved change) and sends one request at a time: a layout PATCH when only positions changed (same `graph` object as the last confirmed document), a revision-checked draft PUT otherwise. `flush()` sends at once. Components never call the repository to save. Publish, Run and editor unmount call `saver.flush()`.
- Node positions live in the workflow layout, never in the graph. Nodes without a stored position get the fallback layout in the browser and are saved with the next edit.
- Graph editor (`features/workflows/editor/`):
  - `model/` is pure TypeScript over `EditorDocument` (graph plus positions): node specs, connection rules, placement and `applyCommand`. No React, React Flow or Zustand imports. Put new graph rules here with unit tests.
  - `store/` holds one Zustand vanilla store per open workflow, provided through React context. Change the document only with `dispatch(command)`, `undo()` and `redo()`. React Flow is fully controlled by the store; never use `useNodesState` or `useEdgesState`.
  - Zustand selectors return stored values or primitives. A selector that builds a new object or array on every call re-renders forever.
  - React Flow's stylesheet is unlayered. Style the canvas in `canvas/canvas.css` through React Flow's `--xy-*` variables, and never pass `var()` to React Flow colour props, because they end up in SVG attributes.
  - Draggable palette items are not `<button>` elements: Firefox does not start a drag from a button.
  - Node forms are generated, not written per node: `details/parameters/` renders the field model from `@wira/core` (`fieldsOf(definition)`). Change what a form looks like with `.meta()` hints on the Zod schema (ADR-0017); add a widget to the renderer only when a hint cannot express it. The panel keeps a local draft and Apply commits it with `renameNode` and `updateParameters`; widgets keep unparseable text locally and block Apply; `data-field-path` marks each field for focus requests.
  - Issues are derived by the store on every commit (`model/issues.ts`: severity, text, `issueTarget`). Show a problem through `issues`, never by calling `validateGraph` in a component.
- DOM tests use `// @vitest-environment happy-dom`. Call `mockReactFlow()` (`src/test/react-flow-mock.ts`) before rendering React Flow, and use `renderApp(path, repository, autosave = { debounceMs: 0 })` (`src/test/render-app.tsx`) for page tests; it wraps the app in `AutosaveTimingProvider` (`repository-context.tsx`) so tests do not wait for the autosave debounce. Pointer drag and drop is checked by hand, not in happy-dom.
