# apps/web

React + Vite SPA with TanStack Router (code-based routes in `src/router.tsx`) and TanStack Query.

- The dev server proxies `/api/*` to the API (address from the root `.env.local`), so the app calls relative `/api` paths and needs no CORS.
- Parse every API response with the matching schema from `@wira/contracts` (`src/api.ts`). Never define response types by hand.
- Run state comes from the API (our database), never from Hatchet (ADR-002).
- Styling: Tailwind 4 utilities mapped to theme tokens in `src/index.css`. Components never use raw colours; a client theme overrides the CSS variables in `:root`. UI primitives live in `src/components/ui/` (shadcn style on `radix-ui`) and are added only when used. Icons come from `@phosphor-icons/react` (ADR-0015).
- Workflows are stored behind `WorkflowRepository` (`features/workflows/repository/`); the implementation is the API (`createApiWorkflowRepository`); tests use `createFakeWorkflowRepository` (`src/test/fake-workflow-repository.ts`). Server data goes through TanStack Query; the open editor document lives in the editor store. Saves go through the draft autosaver (`DraftAutosaver`), never directly from components.
- Graph editor (`features/workflows/editor/`):
  - `model/` is pure TypeScript over `EditorDocument` (graph plus positions): node specs, connection rules, placement and `applyCommand`. No React, React Flow or Zustand imports. Put new graph rules here with unit tests.
  - `store/` holds one Zustand vanilla store per open workflow, provided through React context. Change the document only with `dispatch(command)`, `undo()` and `redo()`. React Flow is fully controlled by the store; never use `useNodesState` or `useEdgesState`.
  - Zustand selectors return stored values or primitives. A selector that builds a new object or array on every call re-renders forever.
  - React Flow's stylesheet is unlayered. Style the canvas in `canvas/canvas.css` through React Flow's `--xy-*` variables, and never pass `var()` to React Flow colour props, because they end up in SVG attributes.
  - Draggable palette items are not `<button>` elements: Firefox does not start a drag from a button.
- DOM tests use `// @vitest-environment happy-dom`. Call `mockReactFlow()` (`src/test/react-flow-mock.ts`) before rendering React Flow, and use `renderApp(path, repository)` (`src/test/render-app.tsx`) for page tests. Pointer drag and drop is checked by hand, not in happy-dom.
