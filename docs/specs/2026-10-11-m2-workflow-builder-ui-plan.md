# M2: Workflow builder UI — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A workflows list and a React Flow graph editor in `apps/web`, editing WIRA's `WorkflowGraph` with Condition, Merge and Delay nodes, stored in localStorage.

**Architecture:** `editor/document/` holds pure functions over an `EditorDocument` (`WorkflowGraph` plus positions): node specs, connection rules, placement and an `applyCommand` reducer. A Zustand vanilla store per open workflow (provided through React context) holds the document, undo history, the React Flow view and UI state; React Flow is fully controlled by it. TanStack Query holds server data behind a `WorkflowRepository` whose only implementation for now is localStorage.

**Tech Stack:** React 19, Vite 8, TanStack Router 1.170 (code-based routes) and Query 5, `@xyflow/react` 12.12, Zustand 5.0, Tailwind 4.3 with shadcn-style components on `radix-ui` 1.7, Phosphor icons 2.1, sonner 2, Zod 4, Vitest 5 with happy-dom and Testing Library.

**Spec:** `docs/specs/2026-10-11-m2-workflow-builder-ui-design.md`. Read it before starting.

## Global Constraints

- `apps/web` imports only `@wira/contracts` and `@wira/core` from the workspace. Use relative imports; there is no path alias.
- `apps/web/src/features/workflows/editor/document/` imports only `@wira/contracts` and files in that folder. No React, React Flow, Zustand or Phosphor.
- React Flow is controlled by the editor store. Never use `useNodesState` or `useEdgesState`.
- Every document change goes through `dispatch(command)`, `undo()` or `redo()`. Components never write `document` directly.
- Colours come from theme tokens (Tailwind classes defined in `@theme` or CSS variables). No hex values in components.
- New nodes: id `${type}-${uuid}`, `typeVersion: 1`, `parameters: {}`. New edges: id `edge-${uuid}`.
- Node types and handles are arbitrary strings from stored data. Look them up in plain-object tables with `Object.hasOwn(table, key)` first, so a type such as `constructor` falls back instead of resolving to an `Object.prototype` member.
- Node size is fixed: `NODE_WIDTH = 228`, `NODE_HEIGHT = 60`; positions snap to a 12 px grid.
- No calls to `apps/api` from the list or the editor. Only the header's health badge calls `/api/health`.
- `eslint-plugin-react-hooks` 7 runs React Compiler rules: do not read `ref.current` during render, do not call `useState` setters synchronously in an effect, do not assign module variables during render.
- DOM tests start with `// @vitest-environment happy-dom`; pure tests run in the default node environment.
- Run a single test file from the repo root with `pnpm test <path>`.
- Do not change `apps/api`, `apps/worker` or `packages/db`.

## File structure

All web paths are under `apps/web/src/`.

Created:

- `index.css`, `lib/cn.ts`, `components/ui/button.tsx`, `components/ui/dialog.tsx`, `components/ui/input.tsx`
- `app-layout.tsx`, `api-status-badge.tsx`, `app-shell.test.tsx`
- `test/memory-storage.ts`, `test/react-flow-mock.ts`, `test/render-app.tsx`
- `features/workflows/repository/`: `stored-workflow.ts`, `local-storage-repository.ts`, `repository-context.tsx`, `queries.ts` and tests
- `features/workflows/list/`: `workflows-page.tsx`, `workflows-table.tsx`, `create-workflow-dialog.tsx` and tests
- `features/workflows/editor/document/`: `types.ts`, `node-specs.ts`, `geometry.ts`, `outputs.ts`, `connection-rules.ts`, `placement.ts`, `fallback-layout.ts`, `commands.ts`, `test-fixtures.ts` and tests
- `features/workflows/editor/store/`: `build-view.ts`, `editor-store.ts`, `editor-store-context.tsx`, `editor-shortcuts.ts` and tests
- `features/workflows/editor/`: `catalog.ts`, `dnd.ts`, `editor-page.tsx`, `editor-header.tsx`, `delete-node-dialog.tsx`, `editor-page.test.tsx`
- `features/workflows/editor/canvas/`: `canvas.css`, `node-card.tsx`, `workflow-node.tsx`, `add-node-placeholder.tsx`, `add-node-edge.tsx`, `workflow-edge.tsx`, `canvas-controls.tsx`, `viewport.ts`, `workflow-canvas.tsx` and tests
- `features/workflows/editor/palette/node-palette.tsx`, `features/workflows/editor/details/node-details-panel.tsx`
- `docs/adr/0015-frontend-stack-and-editor-state.md`

Modified:

- `packages/contracts/src/workflow/graph.ts` and its test
- `packages/core/src/engine/validate.ts` and its test
- `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/src/main.tsx`, `apps/web/src/router.tsx`, `apps/web/AGENTS.md`
- `docs/adr/README.md`

Deleted:

- `apps/web/src/pages/home.tsx`, `apps/web/src/pages/home.test.tsx`

---

### Task 1: Handles on workflow edges

**Files:**

- Modify: `packages/contracts/src/workflow/graph.ts`
- Modify: `packages/contracts/src/workflow/graph.test.ts`
- Modify: `packages/core/src/engine/validate.ts`
- Modify: `packages/core/src/engine/validate.test.ts`

**Interfaces:**

- Consumes: nothing new.
- Produces: `WorkflowEdge` with optional `sourceHandle?: string` and `targetHandle?: string`. `validateGraph` keys duplicate edges by `source:sourceHandle->target`.

- [ ] **Step 1: Write the failing contract tests**

Add to the `describe('WorkflowGraph')` block in `packages/contracts/src/workflow/graph.test.ts`:

```typescript
  it('parses edges with and without handles', () => {
    const branching = {
      ...graph,
      edges: [{ id: 'e1', source: 'trigger', target: 'name', sourceHandle: 'true' }],
    };
    expect(WorkflowGraph.parse(branching)).toEqual(branching);
    expect(WorkflowGraph.parse(graph).edges[0]).not.toHaveProperty('sourceHandle');
  });

  it('rejects an empty handle', () => {
    const edges = [{ id: 'e1', source: 'trigger', target: 'name', sourceHandle: '' }];
    expect(WorkflowGraph.safeParse({ ...graph, edges }).success).toBe(false);
  });
```

- [ ] **Step 2: Write the failing core tests**

Add to the `describe('validateGraph')` block in `packages/core/src/engine/validate.test.ts`:

```typescript
  it('accepts edges from two handles of one node to the same target', () => {
    expect(
      codes({
        edges: [
          { id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' },
          { id: 'e2', source: 'trigger', sourceHandle: 'false', target: 'name' },
        ],
      }),
    ).not.toContain('duplicate_edge');
  });

  it('rejects a duplicate edge from the same handle', () => {
    expect(
      codes({
        edges: [
          { id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' },
          { id: 'e2', source: 'trigger', sourceHandle: 'true', target: 'name' },
        ],
      }),
    ).toContain('duplicate_edge');
  });
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test packages/contracts/src/workflow/graph.test.ts packages/core/src/engine/validate.test.ts`
Expected: FAIL. `parses edges with and without handles` fails because Zod strips `sourceHandle`; `rejects an empty handle` fails because the stripped field passes; `accepts edges from two handles` fails with `duplicate_edge`.

- [ ] **Step 4: Add the handles to the contract**

In `packages/contracts/src/workflow/graph.ts`, replace the `WorkflowEdge` schema:

```typescript
export const WorkflowEdge = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().min(1).optional(),
  targetHandle: z.string().min(1).optional(),
});
```

- [ ] **Step 5: Key duplicate edges by handle**

In `packages/core/src/engine/validate.ts`, replace the line that builds `key`:

```typescript
    const key = `${edge.source}:${edge.sourceHandle ?? ''}->${edge.target}`;
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test packages/contracts packages/core`
Expected: PASS, all tests.

- [ ] **Step 7: Typecheck everything that depends on contracts**

Run: `pnpm typecheck`
Expected: exit code 0.

- [ ] **Step 8: Commit**

```bash
git add packages/contracts/src/workflow packages/core/src/engine
git commit -m "feat: add optional handles to workflow edges"
```

---

### Task 2: App shell, styling and routes

**Files:**

- Modify: `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/src/main.tsx`, `apps/web/src/router.tsx`
- Create: `apps/web/src/index.css`, `apps/web/src/lib/cn.ts`
- Create: `apps/web/src/components/ui/button.tsx`, `dialog.tsx`, `input.tsx`
- Create: `apps/web/src/app-layout.tsx`, `apps/web/src/api-status-badge.tsx`
- Create: `apps/web/src/features/workflows/list/workflows-page.tsx` (stub, replaced in Task 4)
- Create: `apps/web/src/features/workflows/editor/editor-page.tsx` (stub, replaced in Task 11)
- Test: `apps/web/src/app-shell.test.tsx`
- Delete: `apps/web/src/pages/home.tsx`, `apps/web/src/pages/home.test.tsx`
- Create: `docs/adr/0015-frontend-stack-and-editor-state.md`; modify `docs/adr/README.md`

**Interfaces:**

- Consumes: `fetchJson` from `apps/web/src/api.ts`, `HealthResponse` from `@wira/contracts`.
- Produces:
  - `cn(...inputs: ClassValue[]): string` from `lib/cn.ts`
  - `Button` (props: `variant?: 'default' | 'secondary' | 'ghost' | 'destructive'`, `size?: 'default' | 'sm' | 'icon'`, plus button props; `type` defaults to `'button'`)
  - `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` from `components/ui/dialog.tsx`
  - `Input` from `components/ui/input.tsx`
  - `createAppRouter(history?: RouterHistory)` and `router` from `router.tsx`; routes `/` (redirects to `/workflows`), `/workflows`, `/workflows/$workflowId`
  - Tailwind tokens: `surface-app`, `surface-raised`, `surface-muted`, `label-primary`, `label-secondary`, `label-tertiary`, `label-inverse`, `accent`, `accent-hover`, `accent-muted`, `stroke`, `stroke-strong`, `danger`, `success`, `canvas-background`; shadows `shadow-node`, `shadow-overlay`; radii `rounded-control`, `rounded-card`. CSS variables of the same names (`--accent`, `--canvas-edge`, `--canvas-dot`, `--node-border`, `--node-surface`, `--node-shadow`) are used by the canvas CSS.

- [ ] **Step 1: Add the dependencies**

Run from the repo root:

```bash
pnpm --filter @wira/web add @xyflow/react@^12.12.0 zustand@^5.0.15 radix-ui@^1.7.0 class-variance-authority@^0.7.1 clsx@^2.1.1 tailwind-merge@^3.7.0 @phosphor-icons/react@^2.1.10 sonner@^2.0.8
pnpm --filter @wira/web add -D tailwindcss@^4.3.3 @tailwindcss/vite@^4.3.3 tw-animate-css@^1.4.0
```

Expected: `apps/web/package.json` lists them; `pnpm-lock.yaml` updated.

- [ ] **Step 2: Enable Tailwind in Vite**

Replace `apps/web/vite.config.ts`:

```typescript
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '');
  const apiTarget = `http://${env.API_HOST || '127.0.0.1'}:${env.API_PORT || '3001'}`;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
```

- [ ] **Step 3: Add the theme**

Create `apps/web/src/index.css`. Every colour lives in `:root`; a client theme overrides these variables and nothing else.

```css
@import 'tailwindcss';
@import 'tw-animate-css';

@theme inline {
  --font-sans:
    ui-sans-serif, system-ui, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol';

  --color-surface-app: var(--surface-app);
  --color-surface-raised: var(--surface-raised);
  --color-surface-muted: var(--surface-muted);
  --color-label-primary: var(--label-primary);
  --color-label-secondary: var(--label-secondary);
  --color-label-tertiary: var(--label-tertiary);
  --color-label-inverse: var(--label-inverse);
  --color-accent: var(--accent);
  --color-accent-hover: var(--accent-hover);
  --color-accent-muted: var(--accent-muted);
  --color-stroke: var(--stroke);
  --color-stroke-strong: var(--stroke-strong);
  --color-danger: var(--danger);
  --color-success: var(--success);
  --color-canvas-background: var(--canvas-background);

  --shadow-node: var(--node-shadow);
  --shadow-overlay: var(--overlay-shadow);

  --radius-control: 6px;
  --radius-card: 10px;
}

:root {
  --surface-app: #f8fafc;
  --surface-raised: #ffffff;
  --surface-muted: #f1f5f9;
  --label-primary: #0f172a;
  --label-secondary: #64748b;
  --label-tertiary: #94a3b8;
  --label-inverse: #ffffff;
  --accent: #003566;
  --accent-hover: #002847;
  --accent-muted: #e6eef5;
  --stroke: #e2e8f0;
  --stroke-strong: #cbd5e1;
  --danger: #ef4444;
  --success: #10b981;

  --canvas-background: #eceef2;
  --canvas-dot: #cbd5e1;
  --canvas-edge: #94a3b8;
  --node-border: color-mix(in srgb, var(--accent) 14%, var(--stroke-strong));
  --node-surface: linear-gradient(
    165deg,
    #ffffff 0%,
    color-mix(in srgb, var(--accent-muted) 70%, #ffffff) 52%,
    color-mix(in srgb, var(--stroke) 55%, #ffffff) 100%
  );
  --node-shadow:
    0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent),
    0 2px 10px color-mix(in srgb, var(--accent) 14%, transparent);
  --overlay-shadow: 0 8px 24px rgb(15 23 42 / 0.12);
}

@layer base {
  html,
  body,
  #root {
    height: 100%;
  }

  body {
    @apply bg-surface-app font-sans text-label-primary antialiased;
  }
}
```

- [ ] **Step 4: Add `cn` and the UI primitives**

`apps/web/src/lib/cn.ts`:

```typescript
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

`apps/web/src/components/ui/button.tsx`:

```tsx
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-control text-sm font-semibold',
    'whitespace-nowrap transition-colors outline-none select-none',
    'focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
    'disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        default: 'bg-accent text-label-inverse hover:bg-accent-hover',
        secondary: 'bg-surface-muted text-label-primary hover:bg-stroke',
        ghost: 'text-label-primary hover:bg-surface-muted',
        destructive: 'bg-danger text-label-inverse hover:bg-danger/85',
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-8 px-3 text-xs',
        icon: 'size-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type, ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      type={type ?? 'button'}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
```

`apps/web/src/components/ui/dialog.tsx`:

```tsx
import { X } from '@phosphor-icons/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export const Dialog = DialogPrimitive.Root;

export function DialogContent({
  className,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-label-primary/30 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4',
          'rounded-card border border-stroke bg-surface-raised p-5 text-label-primary shadow-overlay',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label="Close"
          className="absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-control text-label-secondary hover:bg-surface-muted"
        >
          <X className="size-4" aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title className={cn('pr-8 text-base font-semibold', className)} {...props} />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-sm text-label-secondary', className)}
      {...props}
    />
  );
}
```

`apps/web/src/components/ui/input.tsx`:

```tsx
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'h-9 w-full rounded-control border border-stroke-strong bg-surface-raised px-3 text-sm text-label-primary',
        'outline-none placeholder:text-label-tertiary focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20',
        className,
      )}
      {...props}
    />
  );
}
```

- [ ] **Step 5: Write the failing shell test**

`apps/web/src/app-shell.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppRouter } from './router';

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('app shell', () => {
  it('redirects / to the workflows page', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const router = renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Workflows' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/workflows');
  });

  it('shows the API status while checking', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    renderAt('/workflows');
    expect(await screen.findByText('Checking API…')).toBeTruthy();
  });

  it('shows the API as ok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'ok' })));
    renderAt('/workflows');
    expect(await screen.findByText('API ok')).toBeTruthy();
  });

  it('shows an alert when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    renderAt('/workflows');
    expect((await screen.findByRole('alert')).textContent).toBe('API unreachable');
  });
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `pnpm test apps/web/src/app-shell.test.tsx`
Expected: FAIL with `createAppRouter` not exported from `./router`.

- [ ] **Step 7: Add the health badge and layout**

`apps/web/src/api-status-badge.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query';
import { HealthResponse } from '@wira/contracts';
import { fetchJson } from './api';

export function ApiStatusBadge() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchJson('/health', HealthResponse),
  });

  if (health.isPending) {
    return <span className="text-xs text-label-secondary">Checking API…</span>;
  }
  if (health.isError) {
    return (
      <span role="alert" title={health.error.message} className="text-xs font-medium text-danger">
        API unreachable
      </span>
    );
  }
  return <span className="text-xs font-medium text-success">API {health.data.status}</span>;
}
```

`apps/web/src/app-layout.tsx`:

```tsx
import { Link, Outlet } from '@tanstack/react-router';
import { Toaster } from 'sonner';
import { ApiStatusBadge } from './api-status-badge';

export function AppLayout() {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-stroke bg-surface-raised px-6">
        <Link to="/workflows" className="text-sm font-bold tracking-wide">
          WIRA
        </Link>
        <ApiStatusBadge />
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </div>
      <Toaster position="bottom-right" />
    </div>
  );
}
```

- [ ] **Step 8: Add the page stubs**

`apps/web/src/features/workflows/list/workflows-page.tsx` (Task 4 replaces it):

```tsx
export function WorkflowsPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-8">
      <h1 className="text-2xl font-semibold">Workflows</h1>
    </main>
  );
}
```

`apps/web/src/features/workflows/editor/editor-page.tsx` (Task 11 replaces it):

```tsx
import { useParams } from '@tanstack/react-router';

export function EditorPage() {
  const { workflowId } = useParams({ from: '/workflows/$workflowId' });
  return (
    <main className="px-6 py-8">
      <h1 className="text-2xl font-semibold">Workflow {workflowId}</h1>
    </main>
  );
}
```

- [ ] **Step 9: Replace the router**

`apps/web/src/router.tsx`:

```tsx
import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { AppLayout } from './app-layout';
import { EditorPage } from './features/workflows/editor/editor-page';
import { WorkflowsPage } from './features/workflows/list/workflows-page';

const rootRoute = createRootRoute({ component: AppLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/workflows' });
  },
});

const workflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows',
  component: WorkflowsPage,
});

const workflowEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows/$workflowId',
  component: EditorPage,
});

const routeTree = rootRoute.addChildren([indexRoute, workflowsRoute, workflowEditorRoute]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

export const router = createAppRouter();

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
```

Replace `apps/web/src/main.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { router } from './router';

const queryClient = new QueryClient();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

Delete the old home page: `git rm apps/web/src/pages/home.tsx apps/web/src/pages/home.test.tsx`.

- [ ] **Step 10: Run the test to verify it passes**

Run: `pnpm test apps/web/src/app-shell.test.tsx`
Expected: PASS, 4 tests.

- [ ] **Step 11: Record the decision**

Create `docs/adr/0015-frontend-stack-and-editor-state.md`:

```markdown
# ADR-0015: Frontend stack and editor state

- **Status:** Accepted
- **Date:** 2026-10-11

## Context

M2 moves the graph editor from the previous project into `apps/web`. That editor used Tailwind, shadcn components and paid icons, and spread its state over a large React context, three Zustand stores and React Flow's own node state, kept in step with effects and refs. WIRA is a white-label skeleton, so client themes must be able to restyle it without code changes.

## Decision

- Tailwind 4 with shadcn-style components on `radix-ui`, copied into `apps/web/src/components/ui` only when used. Colours, shadows and radii are CSS variables in `index.css`; components use only those tokens. Icons come from `@phosphor-icons/react`.
- TanStack Query owns server data (the workflow list and stored workflows). The open workflow is owned by one Zustand vanilla store per editor instance, created when the editor mounts and provided through React context. The context carries only the store instance.
- The store holds the document (`WorkflowGraph` plus node positions), undo history, the React Flow view and UI state. Every document change is a command applied by a pure function. React Flow is fully controlled by the store.

## Alternatives considered

- **React context with `useReducer`:** every change re-renders every consumer, including the canvas on each drag frame.
- **React Flow's `useNodesState` as the source of truth:** undo, validation and saving would work on display objects instead of our contract.
- **A single global Zustand store:** needs resets when switching workflows and leaks state between tests.
- **CSS modules or Tailwind without shadcn:** more hand-written controls for no gain; the previous project's components port directly.

## Consequences

Editing logic is testable without React. Theming is a matter of overriding CSS variables. Adding a component means copying a shadcn primitive and switching it to our tokens. The editor store must stay the only writer of the open document; server refetches do not reset it.
```

Add this row to the table in `docs/adr/README.md`:

```markdown
| [015](0015-frontend-stack-and-editor-state.md) | Tailwind and shadcn with themeable tokens; one Zustand store per open editor, TanStack Query for server data | Accepted | 2026-10-11 |
```

- [ ] **Step 12: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint && pnpm test`
Expected: all pass.

```bash
git add apps/web docs/adr pnpm-lock.yaml
git commit -m "feat: add the web app shell, theme and workflow routes"
```

---

### Task 3: Workflow repository

**Files:**

- Create: `apps/web/src/features/workflows/repository/stored-workflow.ts`
- Create: `apps/web/src/features/workflows/repository/local-storage-repository.ts`
- Create: `apps/web/src/features/workflows/repository/repository-context.tsx`
- Create: `apps/web/src/features/workflows/repository/queries.ts`
- Create: `apps/web/src/test/memory-storage.ts`
- Test: `apps/web/src/features/workflows/repository/local-storage-repository.test.ts`
- Test: `apps/web/src/features/workflows/repository/queries.test.ts`

**Interfaces:**

- Consumes: `WorkflowGraph`, `manualTriggerDefinition` from `@wira/contracts`.
- Produces:
  - `StoredWorkflow` (Zod schema and type): `{ id, name, graph: WorkflowGraph, positions: Record<string, { x: number; y: number }>, createdAt, updatedAt }`
  - `WorkflowSaveInput = Pick<StoredWorkflow, 'id' | 'graph' | 'positions'>`
  - `interface WorkflowRepository { list(): Promise<StoredWorkflow[]>; get(id: string): Promise<StoredWorkflow | null>; create(name: string): Promise<StoredWorkflow>; save(input: WorkflowSaveInput): Promise<StoredWorkflow> }`
  - `WORKFLOWS_STORAGE_KEY = 'wira.workflows.v1'`
  - `createLocalStorageWorkflowRepository(storage: Storage, now?: () => Date): WorkflowRepository`
  - `WorkflowRepositoryProvider({ repository, children })`, `useWorkflowRepository(): WorkflowRepository`
  - `workflowKeys.all`, `workflowKeys.detail(id)`, `workflowListQuery(repository)`, `workflowQuery(repository, id)`, `useCreateWorkflow()`, `saveWorkflow(repository, queryClient, input): Promise<void>`
  - `memoryStorage(): Storage` (test helper)

- [ ] **Step 1: Add the in-memory Storage helper**

`apps/web/src/test/memory-storage.ts`:

```typescript
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, String(value));
    },
  };
}
```

- [ ] **Step 2: Write the failing repository tests**

`apps/web/src/features/workflows/repository/local-storage-repository.test.ts`:

```typescript
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import {
  WORKFLOWS_STORAGE_KEY,
  createLocalStorageWorkflowRepository,
} from './local-storage-repository';

afterEach(() => {
  vi.restoreAllMocks();
});

function clock(...isoTimes: string[]) {
  let index = 0;
  return () => new Date(isoTimes[Math.min(index++, isoTimes.length - 1)] ?? 0);
}

describe('createLocalStorageWorkflowRepository', () => {
  it('creates a workflow with one manual trigger', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z'),
    );

    const created = await repository.create('  Lead pipeline  ');

    expect(created.name).toBe('Lead pipeline');
    expect(created.createdAt).toBe('2026-10-11T10:00:00.000Z');
    expect(created.graph.nodes).toHaveLength(1);
    const [trigger] = created.graph.nodes;
    expect(trigger?.type).toBe('manual-trigger');
    expect(trigger?.id).toMatch(/^manual-trigger-/);
    expect(created.positions).toEqual({ [trigger?.id ?? '']: { x: 0, y: 0 } });
    expect(await repository.get(created.id)).toEqual(created);
  });

  it('lists workflows, most recently updated first', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z', '2026-10-11T11:00:00.000Z', '2026-10-11T12:00:00.000Z'),
    );
    const first = await repository.create('First');
    const second = await repository.create('Second');
    await repository.save({ id: first.id, graph: first.graph, positions: first.positions });

    expect((await repository.list()).map((workflow) => workflow.name)).toEqual([
      'First',
      'Second',
    ]);
    expect((await repository.get(second.id))?.updatedAt).toBe('2026-10-11T11:00:00.000Z');
  });

  it('saves the graph and positions and bumps updatedAt', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z', '2026-10-11T10:05:00.000Z'),
    );
    const created = await repository.create('Lead pipeline');
    const graph = { ...created.graph, nodes: [] };

    const saved = await repository.save({ id: created.id, graph, positions: {} });

    expect(saved.graph.nodes).toEqual([]);
    expect(saved.updatedAt).toBe('2026-10-11T10:05:00.000Z');
    expect(await repository.get(created.id)).toEqual(saved);
  });

  it('rejects saving an unknown workflow', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const graph = { formatVersion: 1 as const, nodes: [], edges: [] };
    await expect(repository.save({ id: 'missing', graph, positions: {} })).rejects.toThrow(
      'Workflow missing not found',
    );
  });

  it('skips a corrupt entry and keeps it in storage', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    storage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify([{ id: 'broken' }]));
    const repository = createLocalStorageWorkflowRepository(storage);

    expect(await repository.list()).toEqual([]);
    await repository.create('Fresh');

    expect(await repository.list()).toHaveLength(1);
    expect(JSON.parse(storage.getItem(WORKFLOWS_STORAGE_KEY) ?? '[]')).toHaveLength(2);
    expect(warn).toHaveBeenCalled();
  });

  it('treats unreadable JSON as empty', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    storage.setItem(WORKFLOWS_STORAGE_KEY, '{not json');
    expect(await createLocalStorageWorkflowRepository(storage).list()).toEqual([]);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/repository`
Expected: FAIL, cannot resolve `./local-storage-repository`.

- [ ] **Step 4: Implement the schema and the repository**

`apps/web/src/features/workflows/repository/stored-workflow.ts`:

```typescript
import { WorkflowGraph } from '@wira/contracts';
import { z } from 'zod';

export const StoredWorkflow = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  graph: WorkflowGraph,
  positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StoredWorkflow = z.infer<typeof StoredWorkflow>;

export type WorkflowSaveInput = Pick<StoredWorkflow, 'id' | 'graph' | 'positions'>;

export interface WorkflowRepository {
  list(): Promise<StoredWorkflow[]>;
  get(id: string): Promise<StoredWorkflow | null>;
  create(name: string): Promise<StoredWorkflow>;
  save(input: WorkflowSaveInput): Promise<StoredWorkflow>;
}
```

`apps/web/src/features/workflows/repository/local-storage-repository.ts`:

```typescript
import { manualTriggerDefinition } from '@wira/contracts';
import { StoredWorkflow, type WorkflowRepository } from './stored-workflow';

export const WORKFLOWS_STORAGE_KEY = 'wira.workflows.v1';

export function createLocalStorageWorkflowRepository(
  storage: Storage,
  now: () => Date = () => new Date(),
): WorkflowRepository {
  function readEntries(): unknown[] {
    const raw = storage.getItem(WORKFLOWS_STORAGE_KEY);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // falls through to the warning below
    }
    console.warn(`Ignoring unreadable ${WORKFLOWS_STORAGE_KEY} in localStorage`);
    return [];
  }

  function parseEntry(entry: unknown): StoredWorkflow | null {
    const result = StoredWorkflow.safeParse(entry);
    if (result.success) return result.data;
    console.warn('Skipping a stored workflow that failed validation', result.error.issues);
    return null;
  }

  function writeEntries(entries: unknown[]): void {
    storage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify(entries));
  }

  function readWorkflows(): StoredWorkflow[] {
    return readEntries()
      .map(parseEntry)
      .filter((workflow) => workflow !== null);
  }

  return {
    async list() {
      return readWorkflows().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async get(id) {
      return readWorkflows().find((workflow) => workflow.id === id) ?? null;
    },

    async create(name) {
      const timestamp = now().toISOString();
      const triggerId = `${manualTriggerDefinition.type}-${crypto.randomUUID()}`;
      const workflow: StoredWorkflow = {
        id: crypto.randomUUID(),
        name: name.trim(),
        graph: {
          formatVersion: 1,
          nodes: [
            { id: triggerId, type: manualTriggerDefinition.type, typeVersion: 1, parameters: {} },
          ],
          edges: [],
        },
        positions: { [triggerId]: { x: 0, y: 0 } },
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      writeEntries([...readEntries(), workflow]);
      return workflow;
    },

    async save(input) {
      const entries = readEntries();
      const index = entries.findIndex((entry) => parseEntry(entry)?.id === input.id);
      const existing = index === -1 ? null : parseEntry(entries[index]);
      if (!existing) throw new Error(`Workflow ${input.id} not found`);
      const updated: StoredWorkflow = {
        ...existing,
        graph: input.graph,
        positions: input.positions,
        updatedAt: now().toISOString(),
      };
      entries[index] = updated;
      writeEntries(entries);
      return updated;
    },
  };
}
```

- [ ] **Step 5: Run the repository tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/repository/local-storage-repository.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Write the failing query test**

`apps/web/src/features/workflows/repository/queries.test.ts`:

```typescript
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { createLocalStorageWorkflowRepository } from './local-storage-repository';
import { saveWorkflow, workflowKeys } from './queries';

describe('saveWorkflow', () => {
  it('saves, updates the detail cache and invalidates the list', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const created = await repository.create('Lead pipeline');
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowKeys.all, [created]);

    await saveWorkflow(repository, queryClient, {
      id: created.id,
      graph: { ...created.graph, nodes: [] },
      positions: {},
    });

    expect(queryClient.getQueryData(workflowKeys.detail(created.id))).toMatchObject({
      graph: { nodes: [] },
    });
    expect(queryClient.getQueryState(workflowKeys.all)?.isInvalidated).toBe(true);
  });
});
```

- [ ] **Step 7: Implement the queries and the context**

`apps/web/src/features/workflows/repository/repository-context.tsx`:

```tsx
import { createContext, useContext, type ReactNode } from 'react';
import { createLocalStorageWorkflowRepository } from './local-storage-repository';
import type { WorkflowRepository } from './stored-workflow';

const WorkflowRepositoryContext = createContext<WorkflowRepository | null>(null);

let defaultRepository: WorkflowRepository | undefined;

function getDefaultRepository(): WorkflowRepository {
  defaultRepository ??= createLocalStorageWorkflowRepository(window.localStorage);
  return defaultRepository;
}

export function WorkflowRepositoryProvider({
  repository,
  children,
}: {
  repository: WorkflowRepository;
  children: ReactNode;
}) {
  return (
    <WorkflowRepositoryContext.Provider value={repository}>
      {children}
    </WorkflowRepositoryContext.Provider>
  );
}

export function useWorkflowRepository(): WorkflowRepository {
  return useContext(WorkflowRepositoryContext) ?? getDefaultRepository();
}
```

`apps/web/src/features/workflows/repository/queries.ts`:

```typescript
import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useWorkflowRepository } from './repository-context';
import type { WorkflowRepository, WorkflowSaveInput } from './stored-workflow';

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
    mutationFn: (name: string) => repository.create(name),
    onSuccess: (workflow) => {
      queryClient.setQueryData(workflowKeys.detail(workflow.id), workflow);
      void queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
    },
  });
}

export async function saveWorkflow(
  repository: WorkflowRepository,
  queryClient: QueryClient,
  input: WorkflowSaveInput,
): Promise<void> {
  const saved = await repository.save(input);
  queryClient.setQueryData(workflowKeys.detail(saved.id), saved);
  await queryClient.invalidateQueries({ queryKey: workflowKeys.all, exact: true });
}
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/repository`
Expected: PASS, 7 tests.

- [ ] **Step 9: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint`
Expected: both pass.

```bash
git add apps/web/src/features/workflows/repository apps/web/src/test
git commit -m "feat: store workflows in localStorage behind a repository"
```

---

### Task 4: Workflows list and create dialog

**Files:**

- Create: `apps/web/src/test/react-flow-mock.ts`, `apps/web/src/test/render-app.tsx`
- Replace: `apps/web/src/features/workflows/list/workflows-page.tsx`
- Create: `apps/web/src/features/workflows/list/workflows-table.tsx`
- Create: `apps/web/src/features/workflows/list/create-workflow-dialog.tsx`
- Test: `apps/web/src/features/workflows/list/workflows-page.test.tsx`

**Interfaces:**

- Consumes: `createAppRouter` (Task 2); `WorkflowRepositoryProvider`, `useWorkflowRepository`, `workflowListQuery`, `useCreateWorkflow`, `StoredWorkflow`, `createLocalStorageWorkflowRepository`, `memoryStorage` (Task 3); `Button`, `Dialog*`, `Input` (Task 2).
- Produces:
  - `mockReactFlow(): void` — installs `ResizeObserver`, `DOMMatrixReadOnly`, `offsetWidth/offsetHeight` and `getBBox` shims for React Flow in happy-dom (idempotent).
  - `renderApp(path: string, repository: WorkflowRepository)` returning Testing Library's render result plus `router`. It calls `mockReactFlow()` and stubs `fetch` to answer `{ status: 'ok' }`.

- [ ] **Step 1: Add the test helpers**

`apps/web/src/test/react-flow-mock.ts` (from React Flow's testing guide, adapted for Vitest):

```typescript
class ResizeObserverMock {
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    setTimeout(() => {
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }, 0);
  }

  unobserve(): void {}

  disconnect(): void {}
}

class DOMMatrixReadOnlyMock {
  m22: number;

  constructor(transform?: string) {
    const scale = transform?.match(/scale\(([1-9.])\)/)?.[1];
    this.m22 = scale !== undefined ? Number(scale) : 1;
  }
}

let installed = false;

export function mockReactFlow(): void {
  if (installed) return;
  installed = true;

  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
  globalThis.DOMMatrixReadOnly = DOMMatrixReadOnlyMock as unknown as typeof DOMMatrixReadOnly;

  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return Number.parseFloat(this.style.height) || 1;
      },
    },
    offsetWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return Number.parseFloat(this.style.width) || 1;
      },
    },
  });

  (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
}
```

`apps/web/src/test/render-app.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { WorkflowRepositoryProvider } from '../features/workflows/repository/repository-context';
import type { WorkflowRepository } from '../features/workflows/repository/stored-workflow';
import { createAppRouter } from '../router';
import { mockReactFlow } from './react-flow-mock';

export function renderApp(path: string, repository: WorkflowRepository) {
  mockReactFlow();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ status: 'ok' })),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const view = render(
    <WorkflowRepositoryProvider repository={repository}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </WorkflowRepositoryProvider>,
  );
  return { ...view, router };
}
```

- [ ] **Step 2: Write the failing page tests**

`apps/web/src/features/workflows/list/workflows-page.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { renderApp } from '../../../test/render-app';
import { createLocalStorageWorkflowRepository } from '../repository/local-storage-repository';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkflowsPage', () => {
  it('shows an empty state', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));
    expect(await screen.findByText('No workflows yet.')).toBeTruthy();
  });

  it('lists workflows with their node count', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    await repository.create('Lead pipeline');

    renderApp('/workflows', repository);

    expect(await screen.findByRole('link', { name: 'Lead pipeline' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '1' })).toBeTruthy();
  });

  it('keeps Create disabled until a name is entered', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));

    const create = await screen.findByRole('button', { name: 'Create' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    expect((create as HTMLButtonElement).disabled).toBe(true);
  });

  it('creates a workflow and opens it', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const { router } = renderApp('/workflows', repository);

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Lead pipeline' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(router.state.location.pathname).not.toBe('/workflows'));
    const [created] = await repository.list();
    expect(created?.name).toBe('Lead pipeline');
    expect(router.state.location.pathname).toBe(`/workflows/${created?.id}`);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/list`
Expected: FAIL. The stub page has no empty state, table or button.

- [ ] **Step 4: Implement the table**

`apps/web/src/features/workflows/list/workflows-table.tsx`:

```tsx
import { Link } from '@tanstack/react-router';
import type { StoredWorkflow } from '../repository/stored-workflow';

const updatedFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function WorkflowsTable({ workflows }: { workflows: StoredWorkflow[] }) {
  return (
    <div className="overflow-hidden rounded-card border border-stroke bg-surface-raised">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stroke bg-surface-muted text-xs text-label-secondary uppercase">
          <tr>
            <th className="px-4 py-2.5 font-semibold">Name</th>
            <th className="w-28 px-4 py-2.5 font-semibold">Nodes</th>
            <th className="w-56 px-4 py-2.5 font-semibold">Last updated</th>
          </tr>
        </thead>
        <tbody>
          {workflows.map((workflow) => (
            <tr key={workflow.id} className="border-b border-stroke last:border-b-0">
              <td className="px-4 py-3">
                <Link
                  to="/workflows/$workflowId"
                  params={{ workflowId: workflow.id }}
                  className="font-semibold text-accent hover:underline"
                >
                  {workflow.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-label-secondary">{workflow.graph.nodes.length}</td>
              <td className="px-4 py-3 text-label-secondary">
                {updatedFormat.format(new Date(workflow.updatedAt))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 5: Implement the create dialog**

`apps/web/src/features/workflows/list/create-workflow-dialog.tsx`:

```tsx
import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Input } from '../../../components/ui/input';
import { useCreateWorkflow } from '../repository/queries';

export function CreateWorkflowDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const createWorkflow = useCreateWorkflow();
  const [name, setName] = useState('');
  const trimmed = name.trim();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed) return;
    createWorkflow.mutate(trimmed, {
      onSuccess: (workflow) => {
        onOpenChange(false);
        setName('');
        void navigate({ to: '/workflows/$workflowId', params: { workflowId: workflow.id } });
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogTitle>Create workflow</DialogTitle>
          <DialogDescription>The workflow starts with a manual trigger.</DialogDescription>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Name
            <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          </label>
          {createWorkflow.isError ? (
            <p role="alert" className="text-sm text-danger">
              Could not create the workflow: {createWorkflow.error.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || createWorkflow.isPending}>
              Create
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 6: Replace the page stub**

`apps/web/src/features/workflows/list/workflows-page.tsx`:

```tsx
import { Plus } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../../components/ui/button';
import { workflowListQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import { CreateWorkflowDialog } from './create-workflow-dialog';
import { WorkflowsTable } from './workflows-table';

export function WorkflowsPage() {
  const repository = useWorkflowRepository();
  const workflows = useQuery(workflowListQuery(repository));
  const [isCreateOpen, setCreateOpen] = useState(false);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Workflows</h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          Create workflow
        </Button>
      </div>
      {workflows.isPending ? (
        <p className="text-sm text-label-secondary">Loading workflows…</p>
      ) : workflows.isError ? (
        <p role="alert" className="text-sm text-danger">
          Could not load workflows: {workflows.error.message}
        </p>
      ) : workflows.data.length === 0 ? (
        <div className="rounded-card border border-dashed border-stroke-strong px-6 py-12 text-center">
          <p className="font-semibold">No workflows yet.</p>
          <p className="text-sm text-label-secondary">Create one to start building.</p>
        </div>
      ) : (
        <WorkflowsTable workflows={workflows.data} />
      )}
      <CreateWorkflowDialog open={isCreateOpen} onOpenChange={setCreateOpen} />
    </main>
  );
}
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/list apps/web/src/app-shell.test.tsx`
Expected: PASS, 8 tests.

- [ ] **Step 8: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint`
Expected: both pass.

```bash
git add apps/web/src
git commit -m "feat: list and create workflows"
```

---

### Task 5: Document types, node specs and connection rules

All files in this task are under `apps/web/src/features/workflows/editor/document/`. They import only `@wira/contracts` and each other.

**Files:**

- Create: `types.ts`, `node-specs.ts`, `outputs.ts`, `connection-rules.ts`, `test-fixtures.ts`
- Test: `outputs.test.ts`, `connection-rules.test.ts`

**Interfaces:**

- Consumes: `WorkflowGraph`, `WorkflowNode`, `WorkflowEdge`, `manualTriggerDefinition` from `@wira/contracts`.
- Produces:
  - `XYPosition { x; y }`, `EditorDocument { graph: WorkflowGraph; positions: Record<string, XYPosition> }`, `AddTarget { sourceId: string; sourceHandle?: string }`, `ConnectionInput { source: string; sourceHandle?: string | null; target: string }`
  - `TRIGGER_TYPE`, `type OutputHandle = string | null`, `NodeSpec { inputs: 0 | 1; acceptsManyIncoming: boolean; outputs: readonly OutputHandle[]; deletable: boolean }`, `getNodeSpec(type: string): NodeSpec`
  - `toAddTarget(sourceId, handle)`, `isSameAddTarget(a, b)`, `openOutputs(document): AddTarget[]`, `isOpenOutput(document, target)`, `branchLabel(handle?: string | null): string | undefined`
  - `canConnect(document, connection: ConnectionInput, ignoreEdgeId?: string): boolean`
  - Test fixtures: `node(id, type)`, `edge(source, target, sourceHandle?)` (id `source->target` or `source:handle->target`), `doc(nodes, edges?, positions?)` (default positions 300 px apart on `y = 0`)

- [ ] **Step 1: Add the types, specs and fixtures**

`types.ts`:

```typescript
import type { WorkflowGraph } from '@wira/contracts';

export interface XYPosition {
  x: number;
  y: number;
}

export interface EditorDocument {
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

/** One output of a node, which at most one edge may leave from. */
export interface AddTarget {
  sourceId: string;
  sourceHandle?: string;
}

export interface ConnectionInput {
  source: string;
  sourceHandle?: string | null;
  target: string;
}
```

`node-specs.ts`:

```typescript
import { manualTriggerDefinition } from '@wira/contracts';

export const TRIGGER_TYPE = manualTriggerDefinition.type;

/** `null` is a node's single unnamed output; strings are named outputs such as `true`. */
export type OutputHandle = string | null;

export interface NodeSpec {
  inputs: 0 | 1;
  acceptsManyIncoming: boolean;
  outputs: readonly OutputHandle[];
  deletable: boolean;
}

const NODE_SPECS: Record<string, NodeSpec> = {
  [TRIGGER_TYPE]: { inputs: 0, acceptsManyIncoming: false, outputs: [null], deletable: false },
  condition: { inputs: 1, acceptsManyIncoming: false, outputs: ['true', 'false'], deletable: true },
  merge: { inputs: 1, acceptsManyIncoming: true, outputs: [null], deletable: true },
  delay: { inputs: 1, acceptsManyIncoming: false, outputs: [null], deletable: true },
};

const UNKNOWN_NODE_SPEC: NodeSpec = {
  inputs: 1,
  acceptsManyIncoming: false,
  outputs: [null],
  deletable: true,
};

export function getNodeSpec(type: string): NodeSpec {
  // Own-property lookup: types such as 'constructor' must not resolve to Object.prototype members.
  const spec = Object.hasOwn(NODE_SPECS, type) ? NODE_SPECS[type] : undefined;
  return spec ?? UNKNOWN_NODE_SPEC;
}
```

`test-fixtures.ts`:

```typescript
import type { WorkflowEdge, WorkflowNode } from '@wira/contracts';
import type { EditorDocument, XYPosition } from './types';

export function node(id: string, type: string): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

export function edge(source: string, target: string, sourceHandle?: string): WorkflowEdge {
  return {
    id: `${source}${sourceHandle ? `:${sourceHandle}` : ''}->${target}`,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
  };
}

/** Nodes without an explicit position sit 300 px apart on one row. */
export function doc(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
  positions: Record<string, XYPosition> = {},
): EditorDocument {
  const defaults = Object.fromEntries(
    nodes.map((item, index) => [item.id, { x: index * 300, y: 0 }]),
  );
  return { graph: { formatVersion: 1, nodes, edges }, positions: { ...defaults, ...positions } };
}
```

- [ ] **Step 2: Write the failing tests**

`outputs.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { branchLabel, isOpenOutput, isSameAddTarget, openOutputs } from './outputs';
import { doc, edge, node } from './test-fixtures';

describe('openOutputs', () => {
  it('lists every output without an outgoing edge', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('condition', 'condition'), node('delay', 'delay')],
      [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
    );
    expect(openOutputs(document)).toEqual([
      { sourceId: 'condition', sourceHandle: 'false' },
      { sourceId: 'delay' },
    ]);
  });

  it('treats an unknown node type as one input and one output', () => {
    expect(openOutputs(doc([node('name', 'transform')]))).toEqual([{ sourceId: 'name' }]);
  });

  it('checks a single output', () => {
    const document = doc([node('trigger', 'manual-trigger'), node('delay', 'delay')], [
      edge('trigger', 'delay'),
    ]);
    expect(isOpenOutput(document, { sourceId: 'trigger' })).toBe(false);
    expect(isOpenOutput(document, { sourceId: 'delay' })).toBe(true);
    expect(isOpenOutput(document, { sourceId: 'delay', sourceHandle: 'true' })).toBe(false);
  });
});

describe('isSameAddTarget', () => {
  it('compares node and handle', () => {
    expect(isSameAddTarget({ sourceId: 'a' }, { sourceId: 'a' })).toBe(true);
    expect(isSameAddTarget({ sourceId: 'a', sourceHandle: 'true' }, { sourceId: 'a' })).toBe(
      false,
    );
  });
});

describe('branchLabel', () => {
  it('labels the condition outputs', () => {
    expect(branchLabel('true')).toBe('True');
    expect(branchLabel('false')).toBe('False');
    expect(branchLabel(null)).toBeUndefined();
  });
});
```

`connection-rules.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { canConnect } from './connection-rules';
import { doc, edge, node } from './test-fixtures';

const trigger = node('trigger', 'manual-trigger');
const condition = node('condition', 'condition');
const delay = node('delay', 'delay');
const other = node('other', 'delay');
const merge = node('merge', 'merge');

describe('canConnect', () => {
  it('connects the trigger to a delay', () => {
    expect(canConnect(doc([trigger, delay]), { source: 'trigger', target: 'delay' })).toBe(true);
  });

  it('rejects a self-loop', () => {
    expect(canConnect(doc([delay]), { source: 'delay', target: 'delay' })).toBe(false);
  });

  it('rejects an edge into the trigger', () => {
    expect(canConnect(doc([trigger, delay]), { source: 'delay', target: 'trigger' })).toBe(false);
  });

  it('rejects a missing node', () => {
    expect(canConnect(doc([trigger]), { source: 'trigger', target: 'missing' })).toBe(false);
  });

  it('rejects a handle the source does not have', () => {
    expect(
      canConnect(doc([trigger, delay]), { source: 'trigger', sourceHandle: 'true', target: 'delay' }),
    ).toBe(false);
    expect(canConnect(doc([condition, delay]), { source: 'condition', target: 'delay' })).toBe(
      false,
    );
  });

  it('allows one edge per output', () => {
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'trigger', target: 'other' })).toBe(false);
  });

  it('treats the two condition outputs separately', () => {
    const document = doc([condition, delay, other], [edge('condition', 'delay', 'true')]);
    expect(
      canConnect(document, { source: 'condition', sourceHandle: 'false', target: 'other' }),
    ).toBe(true);
    expect(
      canConnect(document, { source: 'condition', sourceHandle: 'true', target: 'other' }),
    ).toBe(false);
  });

  it('allows one incoming edge, except on merge', () => {
    const intoDelay = doc(
      [trigger, condition, delay],
      [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
    );
    expect(
      canConnect(intoDelay, { source: 'condition', sourceHandle: 'false', target: 'delay' }),
    ).toBe(false);

    const intoMerge = doc(
      [trigger, condition, merge],
      [edge('trigger', 'condition'), edge('condition', 'merge', 'true')],
    );
    expect(
      canConnect(intoMerge, { source: 'condition', sourceHandle: 'false', target: 'merge' }),
    ).toBe(true);
  });

  it('rejects a cycle', () => {
    const document = doc([delay, other], [edge('delay', 'other')]);
    expect(canConnect(document, { source: 'other', target: 'delay' })).toBe(false);
  });

  it('ignores the edge being reconnected', () => {
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'trigger', target: 'other' }, 'trigger->delay')).toBe(
      true,
    );
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/document`
Expected: FAIL, cannot resolve `./outputs` and `./connection-rules`.

- [ ] **Step 4: Implement outputs and connection rules**

`outputs.ts`:

```typescript
import { getNodeSpec } from './node-specs';
import type { AddTarget, EditorDocument } from './types';

export function toAddTarget(sourceId: string, handle: string | null | undefined): AddTarget {
  return handle ? { sourceId, sourceHandle: handle } : { sourceId };
}

export function isSameAddTarget(left: AddTarget, right: AddTarget): boolean {
  return (
    left.sourceId === right.sourceId && (left.sourceHandle ?? null) === (right.sourceHandle ?? null)
  );
}

export function openOutputs(document: EditorDocument): AddTarget[] {
  const used = new Set(
    document.graph.edges.map((edge) => `${edge.source}:${edge.sourceHandle ?? ''}`),
  );
  return document.graph.nodes.flatMap((node) =>
    getNodeSpec(node.type)
      .outputs.filter((handle) => !used.has(`${node.id}:${handle ?? ''}`))
      .map((handle) => toAddTarget(node.id, handle)),
  );
}

export function isOpenOutput(document: EditorDocument, target: AddTarget): boolean {
  return openOutputs(document).some((open) => isSameAddTarget(open, target));
}

const BRANCH_LABELS: Record<string, string> = { true: 'True', false: 'False' };

export function branchLabel(handle?: string | null): string | undefined {
  if (!handle || !Object.hasOwn(BRANCH_LABELS, handle)) return undefined;
  return BRANCH_LABELS[handle];
}
```

`connection-rules.ts`:

```typescript
import type { WorkflowEdge } from '@wira/contracts';
import { getNodeSpec } from './node-specs';
import type { ConnectionInput, EditorDocument } from './types';

/** The single rule set behind React Flow's isValidConnection and every connecting command. */
export function canConnect(
  document: EditorDocument,
  connection: ConnectionInput,
  ignoreEdgeId?: string,
): boolean {
  const { nodes } = document.graph;
  const source = nodes.find((node) => node.id === connection.source);
  const target = nodes.find((node) => node.id === connection.target);
  if (!source || !target || source.id === target.id) return false;

  const handle = connection.sourceHandle ?? null;
  if (!getNodeSpec(source.type).outputs.includes(handle)) return false;
  const targetSpec = getNodeSpec(target.type);
  if (targetSpec.inputs === 0) return false;

  const edges = document.graph.edges.filter((edge) => edge.id !== ignoreEdgeId);
  const outputUsed = edges.some(
    (edge) => edge.source === source.id && (edge.sourceHandle ?? null) === handle,
  );
  if (outputUsed) return false;
  if (!targetSpec.acceptsManyIncoming && edges.some((edge) => edge.target === target.id)) {
    return false;
  }
  return !reaches(edges, target.id, source.id);
}

function reaches(edges: readonly WorkflowEdge[], from: string, to: string): boolean {
  const queue = [from];
  const seen = new Set(queue);
  for (const current of queue) {
    if (current === to) return true;
    for (const edge of edges) {
      if (edge.source === current && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/document`
Expected: PASS, 15 tests.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/workflows/editor/document
git commit -m "feat: add editor node specs and connection rules"
```

---

### Task 6: Geometry, placement and fallback layout

All files are under `apps/web/src/features/workflows/editor/document/`.

**Files:**

- Create: `geometry.ts`, `placement.ts`, `fallback-layout.ts`
- Test: `geometry.test.ts`, `placement.test.ts`, `fallback-layout.test.ts`

**Interfaces:**

- Consumes: `EditorDocument`, `AddTarget`, `XYPosition` (Task 5); `openOutputs` (Task 5); `TRIGGER_TYPE` (Task 5).
- Produces:
  - Constants `NODE_WIDTH = 228`, `NODE_HEIGHT = 60`, `GRID = 12`, `COLUMN_GAP = 96`, `ROW_GAP = 48`, `BRANCH_OFFSET = 60`, `ADD_BUTTON_SIZE = 16`, `ADD_EDGE_LENGTH = 56`, `ADD_TARGET_HIT_RADIUS = 40`
  - `handleFraction(handle?: string | null): number`, `snap(value): number`, `snapPosition(position): XYPosition`
  - `attachedPosition(document, target: AddTarget): XYPosition`, `freePosition(document): XYPosition`, `placeholderCenter(sourcePosition, handle?): XYPosition`, `findAddTargetAt(document, point, excludeSourceId?): AddTarget | null`
  - `withFallbackPositions(document): EditorDocument`

Positions are top-left corners in flow coordinates. Every size is a multiple of the 12 px grid, so snapped nodes line up.

- [ ] **Step 1: Write the failing tests**

`geometry.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { handleFraction, snap, snapPosition } from './geometry';

describe('snap', () => {
  it('rounds to the 12 px grid', () => {
    expect(snap(17)).toBe(12);
    expect(snap(18)).toBe(24);
    expect(snapPosition({ x: 5, y: 31 })).toEqual({ x: 0, y: 36 });
  });

  it('never returns negative zero', () => {
    expect(Object.is(snap(-4), 0)).toBe(true);
  });
});

describe('handleFraction', () => {
  it('places the condition outputs above and below the middle', () => {
    expect(handleFraction('true')).toBe(0.3);
    expect(handleFraction('false')).toBe(0.7);
    expect(handleFraction(null)).toBe(0.5);
  });
});
```

`placement.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import {
  attachedPosition,
  findAddTargetAt,
  freePosition,
  placeholderCenter,
} from './placement';
import { doc, node } from './test-fixtures';

const origin = { x: 0, y: 0 };

describe('attachedPosition', () => {
  it('puts the new node one column to the right', () => {
    const document = doc([node('trigger', 'manual-trigger')], [], { trigger: origin });
    expect(attachedPosition(document, { sourceId: 'trigger' })).toEqual({ x: 324, y: 0 });
  });

  it('offsets condition branches up and down', () => {
    const document = doc([node('condition', 'condition')], [], { condition: origin });
    expect(attachedPosition(document, { sourceId: 'condition', sourceHandle: 'true' })).toEqual({
      x: 324,
      y: -60,
    });
    expect(attachedPosition(document, { sourceId: 'condition', sourceHandle: 'false' })).toEqual({
      x: 324,
      y: 60,
    });
  });
});

describe('freePosition', () => {
  it('starts at the origin on an empty canvas', () => {
    expect(freePosition(doc([]))).toEqual(origin);
  });

  it('goes right of the rightmost node, level with the top', () => {
    const document = doc([node('a', 'delay'), node('b', 'delay')], [], {
      a: { x: 0, y: 48 },
      b: { x: 336, y: 120 },
    });
    expect(freePosition(document)).toEqual({ x: 660, y: 48 });
  });
});

describe('placeholderCenter', () => {
  it('sits past the end of the stub edge at the handle height', () => {
    expect(placeholderCenter(origin, null)).toEqual({ x: 292, y: 30 });
    expect(placeholderCenter(origin, 'true')).toEqual({ x: 292, y: 18 });
  });
});

describe('findAddTargetAt', () => {
  const trigger = doc([node('trigger', 'manual-trigger')], [], { trigger: origin });
  const condition = doc([node('condition', 'condition')], [], { condition: origin });

  it('finds the placeholder under the point', () => {
    expect(findAddTargetAt(trigger, { x: 300, y: 36 })).toEqual({ sourceId: 'trigger' });
  });

  it('ignores points out of range and excluded sources', () => {
    expect(findAddTargetAt(trigger, { x: 292, y: 100 })).toBeNull();
    expect(findAddTargetAt(trigger, { x: 292, y: 30 }, 'trigger')).toBeNull();
  });

  it('picks the nearest condition output', () => {
    expect(findAddTargetAt(condition, { x: 292, y: 20 })).toEqual({
      sourceId: 'condition',
      sourceHandle: 'true',
    });
    expect(findAddTargetAt(condition, { x: 292, y: 40 })).toEqual({
      sourceId: 'condition',
      sourceHandle: 'false',
    });
  });
});
```

`fallback-layout.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { withFallbackPositions } from './fallback-layout';
import { doc, edge, node } from './test-fixtures';

const nodes = [
  node('trigger', 'manual-trigger'),
  node('condition', 'condition'),
  node('delay', 'delay'),
  node('merge', 'merge'),
  node('orphan', 'delay'),
];
const edges = [
  edge('trigger', 'condition'),
  edge('condition', 'delay', 'true'),
  edge('condition', 'merge', 'false'),
];

describe('withFallbackPositions', () => {
  it('lays out columns by depth from the trigger', () => {
    const result = withFallbackPositions({ ...doc(nodes, edges), positions: {} });
    expect(result.positions).toEqual({
      trigger: { x: 0, y: 0 },
      condition: { x: 324, y: 0 },
      delay: { x: 648, y: 0 },
      merge: { x: 648, y: 108 },
      orphan: { x: 972, y: 0 },
    });
  });

  it('keeps stored positions', () => {
    const result = withFallbackPositions({
      ...doc(nodes, edges),
      positions: { trigger: { x: 12, y: 24 } },
    });
    expect(result.positions.trigger).toEqual({ x: 12, y: 24 });
    expect(result.positions.condition).toEqual({ x: 324, y: 0 });
  });

  it('returns the same document when nothing is missing', () => {
    const document = doc(nodes, edges);
    expect(withFallbackPositions(document)).toBe(document);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/document`
Expected: FAIL, cannot resolve `./geometry`, `./placement` and `./fallback-layout`.

- [ ] **Step 3: Implement geometry**

`geometry.ts`:

```typescript
import type { XYPosition } from './types';

export const NODE_WIDTH = 228;
export const NODE_HEIGHT = 60;
export const GRID = 12;
export const COLUMN_GAP = 96;
export const ROW_GAP = 48;
export const BRANCH_OFFSET = 60;
export const ADD_BUTTON_SIZE = 16;
export const ADD_EDGE_LENGTH = 56;
export const ADD_TARGET_HIT_RADIUS = 40;

const HANDLE_FRACTIONS: Record<string, number> = { true: 0.3, false: 0.7 };

/** Vertical position of an output handle as a fraction of the node height. */
export function handleFraction(handle?: string | null): number {
  return handle && Object.hasOwn(HANDLE_FRACTIONS, handle)
    ? (HANDLE_FRACTIONS[handle] ?? 0.5)
    : 0.5;
}

export function snap(value: number): number {
  return Math.round(value / GRID) * GRID || 0;
}

export function snapPosition(position: XYPosition): XYPosition {
  return { x: snap(position.x), y: snap(position.y) };
}
```

- [ ] **Step 4: Implement placement**

`placement.ts`:

```typescript
import {
  ADD_BUTTON_SIZE,
  ADD_EDGE_LENGTH,
  ADD_TARGET_HIT_RADIUS,
  BRANCH_OFFSET,
  COLUMN_GAP,
  NODE_HEIGHT,
  NODE_WIDTH,
  handleFraction,
} from './geometry';
import { openOutputs } from './outputs';
import type { AddTarget, EditorDocument, XYPosition } from './types';

const ORIGIN: XYPosition = { x: 0, y: 0 };
const BRANCH_DIRECTION: Record<string, number> = { true: -1, false: 1 };

export function attachedPosition(document: EditorDocument, target: AddTarget): XYPosition {
  const source = document.positions[target.sourceId] ?? ORIGIN;
  const handle = target.sourceHandle;
  const direction = handle && Object.hasOwn(BRANCH_DIRECTION, handle) ? (BRANCH_DIRECTION[handle] ?? 0) : 0;
  return {
    x: source.x + NODE_WIDTH + COLUMN_GAP,
    y: source.y + direction * BRANCH_OFFSET,
  };
}

export function freePosition(document: EditorDocument): XYPosition {
  const positions = Object.values(document.positions);
  if (positions.length === 0) return { x: 0, y: 0 };
  return {
    x: Math.max(...positions.map((position) => position.x)) + NODE_WIDTH + COLUMN_GAP,
    y: Math.min(...positions.map((position) => position.y)),
  };
}

export function placeholderCenter(
  sourcePosition: XYPosition,
  handle?: string | null,
): XYPosition {
  return {
    x: sourcePosition.x + NODE_WIDTH + ADD_EDGE_LENGTH + ADD_BUTTON_SIZE / 2,
    y: sourcePosition.y + NODE_HEIGHT * handleFraction(handle),
  };
}

/** The open output whose "+" placeholder is nearest to `point`, if one is within reach. */
export function findAddTargetAt(
  document: EditorDocument,
  point: XYPosition,
  excludeSourceId?: string,
): AddTarget | null {
  let best: AddTarget | null = null;
  let bestDistance = ADD_TARGET_HIT_RADIUS;
  for (const target of openOutputs(document)) {
    const source = document.positions[target.sourceId];
    if (target.sourceId === excludeSourceId || !source) continue;
    const center = placeholderCenter(source, target.sourceHandle);
    const distance = Math.hypot(center.x - point.x, center.y - point.y);
    if (distance <= bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}
```

- [ ] **Step 5: Implement the fallback layout**

`fallback-layout.ts`:

```typescript
import { COLUMN_GAP, NODE_HEIGHT, NODE_WIDTH, ROW_GAP } from './geometry';
import { TRIGGER_TYPE } from './node-specs';
import type { EditorDocument, XYPosition } from './types';

/**
 * Gives nodes without a stored position a column by depth from the trigger
 * and a row by graph order. Nodes the trigger can't reach go in the last column.
 */
export function withFallbackPositions(document: EditorDocument): EditorDocument {
  const { nodes, edges } = document.graph;
  if (nodes.every((node) => document.positions[node.id])) return document;

  const depth = new Map<string, number>();
  const queue = nodes.filter((node) => node.type === TRIGGER_TYPE).map((node) => node.id);
  for (const id of queue) depth.set(id, 0);
  for (const current of queue) {
    for (const edge of edges) {
      if (edge.source === current && !depth.has(edge.target)) {
        depth.set(edge.target, (depth.get(current) ?? 0) + 1);
        queue.push(edge.target);
      }
    }
  }
  const unreachableColumn = Math.max(-1, ...depth.values()) + 1;

  const rowsUsed = new Map<number, number>();
  const layout: Record<string, XYPosition> = {};
  for (const node of nodes) {
    const column = depth.get(node.id) ?? unreachableColumn;
    const row = rowsUsed.get(column) ?? 0;
    rowsUsed.set(column, row + 1);
    layout[node.id] = {
      x: column * (NODE_WIDTH + COLUMN_GAP),
      y: row * (NODE_HEIGHT + ROW_GAP),
    };
  }
  return { ...document, positions: { ...layout, ...document.positions } };
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/document`
Expected: PASS, 29 tests (15 from Task 5, 14 new).

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/workflows/editor/document
git commit -m "feat: add editor geometry, placement and fallback layout"
```

---

### Task 7: Editor commands

**Files:**

- Create: `apps/web/src/features/workflows/editor/document/commands.ts`
- Test: `apps/web/src/features/workflows/editor/document/commands.test.ts`

**Interfaces:**

- Consumes: everything from Tasks 5 and 6.
- Produces:

```typescript
export type EditorCommand =
  | {
      type: 'addNode';
      nodeType: string;
      position?: XYPosition;
      attachTo?: AddTarget;
      autoConnect?: boolean;
    }
  | { type: 'connect'; connection: ConnectionInput }
  | { type: 'reconnect'; edgeId: string; connection: ConnectionInput }
  | { type: 'deleteEdge'; edgeId: string }
  | { type: 'deleteNode'; nodeId: string }
  | { type: 'moveNode'; nodeId: string; position: XYPosition; attachTo?: AddTarget };

export function applyCommand(
  document: EditorDocument,
  command: EditorCommand,
  createId?: () => string,
): EditorDocument;
```

`applyCommand` returns the **same object** when it rejects a command or the command changes nothing; the store relies on this to skip history and saving. A new node is appended to the end of `graph.nodes`.

- [ ] **Step 1: Write the failing tests**

`commands.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { applyCommand, type EditorCommand } from './commands';
import { doc, edge, node } from './test-fixtures';
import type { EditorDocument } from './types';

function run(document: EditorDocument, command: EditorCommand) {
  let next = 0;
  return applyCommand(document, command, () => `id-${++next}`);
}

const trigger = node('trigger', 'manual-trigger');
const condition = node('condition', 'condition');
const delay = node('delay', 'delay');
const origin = { x: 0, y: 0 };

describe('applyCommand addNode', () => {
  it('adds a free node right of the existing ones', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'delay',
    });
    expect(result.graph.nodes.at(-1)).toEqual({
      id: 'delay-id-1',
      type: 'delay',
      typeVersion: 1,
      parameters: {},
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 324, y: 0 });
    expect(result.graph.edges).toEqual([]);
  });

  it('snaps an explicit position', () => {
    const result = run(doc([trigger]), {
      type: 'addNode',
      nodeType: 'delay',
      position: { x: 101, y: -5 },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 96, y: 0 });
  });

  it('auto-connects when exactly one output is open', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'delay',
      autoConnect: true,
    });
    expect(result.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'trigger', target: 'delay-id-1' },
    ]);
  });

  it('does not auto-connect when several outputs are open', () => {
    const result = run(doc([condition]), { type: 'addNode', nodeType: 'delay', autoConnect: true });
    expect(result.graph.nodes).toHaveLength(2);
    expect(result.graph.edges).toEqual([]);
  });

  it('attaches to a branch below its source', () => {
    const result = run(doc([condition], [], { condition: origin }), {
      type: 'addNode',
      nodeType: 'delay',
      attachTo: { sourceId: 'condition', sourceHandle: 'false' },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 324, y: 60 });
    expect(result.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'condition', sourceHandle: 'false', target: 'delay-id-1' },
    ]);
  });

  it('rejects a second trigger and a used output', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(run(document, { type: 'addNode', nodeType: 'manual-trigger' })).toBe(document);
    expect(
      run(document, { type: 'addNode', nodeType: 'delay', attachTo: { sourceId: 'trigger' } }),
    ).toBe(document);
  });
});

describe('applyCommand edges', () => {
  it('connects and rejects invalid connections', () => {
    const document = doc([trigger, delay]);
    const connection = { source: 'trigger', target: 'delay' };
    expect(run(document, { type: 'connect', connection }).graph.edges).toEqual([
      { id: 'edge-id-1', source: 'trigger', target: 'delay' },
    ]);
    expect(
      run(document, { type: 'connect', connection: { source: 'delay', target: 'trigger' } }),
    ).toBe(document);
  });

  it('reconnects an edge to a new target and keeps its id', () => {
    const other = node('other', 'delay');
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    const result = run(document, {
      type: 'reconnect',
      edgeId: 'trigger->delay',
      connection: { source: 'trigger', target: 'other' },
    });
    expect(result.graph.edges).toEqual([
      { id: 'trigger->delay', source: 'trigger', target: 'other' },
    ]);
    expect(
      run(document, {
        type: 'reconnect',
        edgeId: 'trigger->delay',
        connection: { source: 'trigger', target: 'trigger' },
      }),
    ).toBe(document);
  });

  it('deletes an edge', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(run(document, { type: 'deleteEdge', edgeId: 'trigger->delay' }).graph.edges).toEqual(
      [],
    );
    expect(run(document, { type: 'deleteEdge', edgeId: 'missing' })).toBe(document);
  });
});

describe('applyCommand deleteNode', () => {
  it('removes the node, its edges and its position', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    const result = run(document, { type: 'deleteNode', nodeId: 'delay' });
    expect(result.graph.nodes.map((item) => item.id)).toEqual(['trigger']);
    expect(result.graph.edges).toEqual([]);
    expect(result.positions.delay).toBeUndefined();
  });

  it('never deletes the trigger', () => {
    const document = doc([trigger]);
    expect(run(document, { type: 'deleteNode', nodeId: 'trigger' })).toBe(document);
  });
});

describe('applyCommand moveNode', () => {
  it('snaps the new position and ignores a no-op move', () => {
    const document = doc([delay], [], { delay: origin });
    const result = run(document, { type: 'moveNode', nodeId: 'delay', position: { x: 50, y: 7 } });
    expect(result.positions.delay).toEqual({ x: 48, y: 12 });
    expect(run(document, { type: 'moveNode', nodeId: 'delay', position: { x: 2, y: 1 } })).toBe(
      document,
    );
  });

  it('attaches a dropped node to an open output', () => {
    const document = doc([trigger, delay], [], { trigger: origin, delay: { x: 600, y: 240 } });
    const result = run(document, {
      type: 'moveNode',
      nodeId: 'delay',
      position: { x: 290, y: 10 },
      attachTo: { sourceId: 'trigger' },
    });
    expect(result.positions.delay).toEqual({ x: 324, y: 0 });
    expect(result.graph.edges).toEqual([{ id: 'edge-id-1', source: 'trigger', target: 'delay' }]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/document/commands.test.ts`
Expected: FAIL, cannot resolve `./commands`.

- [ ] **Step 3: Implement the commands**

`commands.ts`:

```typescript
import type { WorkflowEdge, WorkflowNode } from '@wira/contracts';
import { canConnect } from './connection-rules';
import { snapPosition } from './geometry';
import { TRIGGER_TYPE, getNodeSpec } from './node-specs';
import { isOpenOutput, openOutputs } from './outputs';
import { attachedPosition, freePosition } from './placement';
import type { AddTarget, ConnectionInput, EditorDocument, XYPosition } from './types';

export type EditorCommand =
  | {
      type: 'addNode';
      nodeType: string;
      position?: XYPosition;
      attachTo?: AddTarget;
      autoConnect?: boolean;
    }
  | { type: 'connect'; connection: ConnectionInput }
  | { type: 'reconnect'; edgeId: string; connection: ConnectionInput }
  | { type: 'deleteEdge'; edgeId: string }
  | { type: 'deleteNode'; nodeId: string }
  | { type: 'moveNode'; nodeId: string; position: XYPosition; attachTo?: AddTarget };

type CreateId = () => string;

/** Applies one edit. Returns the same object when the command is rejected or changes nothing. */
export function applyCommand(
  document: EditorDocument,
  command: EditorCommand,
  createId: CreateId = () => crypto.randomUUID(),
): EditorDocument {
  switch (command.type) {
    case 'addNode':
      return addNode(document, command, createId);
    case 'connect':
      return canConnect(document, command.connection)
        ? withEdges(document, [
            ...document.graph.edges,
            toEdge(`edge-${createId()}`, command.connection),
          ])
        : document;
    case 'reconnect':
      return reconnect(document, command.edgeId, command.connection);
    case 'deleteEdge':
      return document.graph.edges.some((edge) => edge.id === command.edgeId)
        ? withEdges(
            document,
            document.graph.edges.filter((edge) => edge.id !== command.edgeId),
          )
        : document;
    case 'deleteNode':
      return deleteNode(document, command.nodeId);
    case 'moveNode':
      return moveNode(document, command, createId);
  }
}

function addNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'addNode' }>,
  createId: CreateId,
): EditorDocument {
  if (command.nodeType === TRIGGER_TYPE) return document;
  if (command.attachTo && !isOpenOutput(document, command.attachTo)) return document;

  const open = openOutputs(document);
  const target =
    command.attachTo ?? (command.autoConnect && open.length === 1 ? open[0] : undefined);
  const node: WorkflowNode = {
    id: `${command.nodeType}-${createId()}`,
    type: command.nodeType,
    typeVersion: 1,
    parameters: {},
  };
  const position = target
    ? attachedPosition(document, target)
    : (command.position ?? freePosition(document));
  const withNode: EditorDocument = {
    graph: { ...document.graph, nodes: [...document.graph.nodes, node] },
    positions: { ...document.positions, [node.id]: snapPosition(position) },
  };
  if (!target) return withNode;

  const connection = { source: target.sourceId, sourceHandle: target.sourceHandle, target: node.id };
  if (!canConnect(withNode, connection)) return document;
  return withEdges(withNode, [...withNode.graph.edges, toEdge(`edge-${createId()}`, connection)]);
}

function reconnect(
  document: EditorDocument,
  edgeId: string,
  connection: ConnectionInput,
): EditorDocument {
  const current = document.graph.edges.find((edge) => edge.id === edgeId);
  if (!current) return document;
  const replacement = toEdge(edgeId, connection);
  const unchanged =
    current.source === replacement.source &&
    current.target === replacement.target &&
    current.sourceHandle === replacement.sourceHandle;
  if (unchanged || !canConnect(document, connection, edgeId)) return document;
  return withEdges(
    document,
    document.graph.edges.map((edge) => (edge.id === edgeId ? replacement : edge)),
  );
}

function deleteNode(document: EditorDocument, nodeId: string): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === nodeId);
  if (!node || !getNodeSpec(node.type).deletable) return document;
  const { [nodeId]: _removed, ...positions } = document.positions;
  return {
    graph: {
      ...document.graph,
      nodes: document.graph.nodes.filter((item) => item.id !== nodeId),
      edges: document.graph.edges.filter(
        (edge) => edge.source !== nodeId && edge.target !== nodeId,
      ),
    },
    positions,
  };
}

function moveNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'moveNode' }>,
  createId: CreateId,
): EditorDocument {
  if (!document.graph.nodes.some((node) => node.id === command.nodeId)) return document;

  const { attachTo } = command;
  if (attachTo) {
    const connection = {
      source: attachTo.sourceId,
      sourceHandle: attachTo.sourceHandle,
      target: command.nodeId,
    };
    if (canConnect(document, connection)) {
      const moved: EditorDocument = {
        ...document,
        positions: {
          ...document.positions,
          [command.nodeId]: snapPosition(attachedPosition(document, attachTo)),
        },
      };
      return withEdges(moved, [...moved.graph.edges, toEdge(`edge-${createId()}`, connection)]);
    }
  }

  const position = snapPosition(command.position);
  const current = document.positions[command.nodeId];
  if (current && current.x === position.x && current.y === position.y) return document;
  return { ...document, positions: { ...document.positions, [command.nodeId]: position } };
}

function withEdges(document: EditorDocument, edges: WorkflowEdge[]): EditorDocument {
  return { ...document, graph: { ...document.graph, edges } };
}

function toEdge(id: string, connection: ConnectionInput): WorkflowEdge {
  return {
    id,
    source: connection.source,
    target: connection.target,
    ...(connection.sourceHandle ? { sourceHandle: connection.sourceHandle } : {}),
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/document`
Expected: PASS, 42 tests (29 earlier, 13 new).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/workflows/editor/document
git commit -m "feat: add editor commands"
```

---

### Task 8: React Flow view model

**Files:**

- Create: `apps/web/src/features/workflows/editor/store/build-view.ts`
- Test: `apps/web/src/features/workflows/editor/store/build-view.test.ts`

**Interfaces:**

- Consumes: `EditorDocument`, `AddTarget`, `XYPosition`, `openOutputs`, `branchLabel`, `placeholderCenter`, `NODE_WIDTH`, `NODE_HEIGHT`, `ADD_BUTTON_SIZE` (Tasks 5–6).
- Produces:

```typescript
export type WorkflowFlowNode = Node<{ nodeType: string; name?: string }, 'workflow'>;
export type AddFlowNode = Node<{ target: AddTarget }, 'addNode'>;
export type EditorFlowNode = WorkflowFlowNode | AddFlowNode;
export type WorkflowFlowEdge = Edge<{ branchLabel?: string }, 'workflow'>;
export type AddFlowEdge = Edge<{ target: AddTarget; branchLabel?: string }, 'addEdge'>;
export type EditorFlowEdge = WorkflowFlowEdge | AddFlowEdge;
export interface EditorView { nodes: EditorFlowNode[]; edges: EditorFlowEdge[] }

export const EDGE_MARKER: EdgeMarker;
export function addPlaceholderId(target: AddTarget): string; // `add:${sourceId}:${handle ?? ''}`
export function buildView(document: EditorDocument, previous?: EditorView): EditorView;
export function movePlaceholders(
  nodes: EditorFlowNode[],
  nodeId: string,
  position: XYPosition,
): EditorFlowNode[];
```

Every open output gets an invisible `addNode` placeholder node and a dashed `addEdge` stub leading to it; the "+" button is drawn on the stub. Nodes and edges are `deletable: false` because deletion goes through commands (the canvas also sets `deleteKeyCode={null}`). `buildView` keeps `measured` and `selected` from the previous view so React Flow doesn't re-measure or drop the selection on every edit. The arrowhead has no colour of its own. The canvas passes `defaultMarkerColor={null}`, which makes React Flow use `--xy-edge-stroke`, and `canvas.css` sets that variable (Task 10).

- [ ] **Step 1: Write the failing tests**

`build-view.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { doc, edge, node } from '../document/test-fixtures';
import {
  EDGE_MARKER,
  buildView,
  movePlaceholders,
  type AddFlowNode,
  type EditorFlowNode,
} from './build-view';

const document = doc(
  [node('trigger', 'manual-trigger'), node('condition', 'condition'), node('delay', 'delay')],
  [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
);

describe('buildView', () => {
  it('maps workflow nodes with fixed sizes', () => {
    const view = buildView(document);
    expect(view.nodes.find((item) => item.id === 'condition')).toMatchObject({
      type: 'workflow',
      position: { x: 300, y: 0 },
      data: { nodeType: 'condition' },
      width: 228,
      height: 60,
      deletable: false,
    });
  });

  it('maps workflow edges with branch labels', () => {
    const view = buildView(document);
    expect(view.edges.find((item) => item.id === 'condition:true->delay')).toMatchObject({
      type: 'workflow',
      source: 'condition',
      sourceHandle: 'true',
      target: 'delay',
      data: { branchLabel: 'True' },
      markerEnd: EDGE_MARKER,
      reconnectable: 'target',
    });
  });

  it('adds a placeholder and stub edge for each open output', () => {
    const view = buildView(document);
    const placeholders = view.nodes.filter((item) => item.type === 'addNode');
    expect(placeholders.map((item) => item.id)).toEqual(['add:condition:false', 'add:delay:']);
    expect(placeholders[0]?.position).toEqual({ x: 584, y: 34 });
    expect(view.edges.find((item) => item.id === 'add-edge:condition:false')).toMatchObject({
      type: 'addEdge',
      source: 'condition',
      sourceHandle: 'false',
      target: 'add:condition:false',
      data: { target: { sourceId: 'condition', sourceHandle: 'false' }, branchLabel: 'False' },
    });
  });

  it('keeps measurements and selection from the previous view', () => {
    const first = buildView(document);
    const previous = {
      ...first,
      nodes: first.nodes.map(
        (item): EditorFlowNode =>
          item.id === 'delay'
            ? { ...item, selected: true, measured: { width: 228, height: 60 } }
            : item,
      ),
    };
    expect(buildView(document, previous).nodes.find((item) => item.id === 'delay')).toMatchObject(
      { selected: true, measured: { width: 228, height: 60 } },
    );
  });
});

describe('movePlaceholders', () => {
  it('moves only the placeholders of the dragged node', () => {
    const { nodes } = buildView(document);
    const moved = movePlaceholders(nodes, 'condition', { x: 0, y: 120 });
    const placeholder = (id: string) =>
      moved.find((item): item is AddFlowNode => item.id === id && item.type === 'addNode');
    expect(placeholder('add:condition:false')?.position).toEqual({ x: 284, y: 154 });
    expect(placeholder('add:delay:')?.position).toEqual({ x: 884, y: 22 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/store/build-view.test.ts`
Expected: FAIL, cannot resolve `./build-view`.

- [ ] **Step 3: Implement the view model**

`build-view.ts`:

```typescript
import { MarkerType, type Edge, type EdgeMarker, type Node } from '@xyflow/react';
import { ADD_BUTTON_SIZE, NODE_HEIGHT, NODE_WIDTH } from '../document/geometry';
import { branchLabel, openOutputs } from '../document/outputs';
import { placeholderCenter } from '../document/placement';
import type { AddTarget, EditorDocument, XYPosition } from '../document/types';

export type WorkflowFlowNode = Node<{ nodeType: string; name?: string }, 'workflow'>;
export type AddFlowNode = Node<{ target: AddTarget }, 'addNode'>;
export type EditorFlowNode = WorkflowFlowNode | AddFlowNode;
export type WorkflowFlowEdge = Edge<{ branchLabel?: string }, 'workflow'>;
export type AddFlowEdge = Edge<{ target: AddTarget; branchLabel?: string }, 'addEdge'>;
export type EditorFlowEdge = WorkflowFlowEdge | AddFlowEdge;

export interface EditorView {
  nodes: EditorFlowNode[];
  edges: EditorFlowEdge[];
}

export const EDGE_MARKER: EdgeMarker = { type: MarkerType.ArrowClosed, width: 16, height: 16 };

const ORIGIN: XYPosition = { x: 0, y: 0 };

export function addPlaceholderId(target: AddTarget): string {
  return `add:${target.sourceId}:${target.sourceHandle ?? ''}`;
}

function placeholderPosition(source: XYPosition, handle?: string): XYPosition {
  const center = placeholderCenter(source, handle);
  return { x: center.x - ADD_BUTTON_SIZE / 2, y: center.y - ADD_BUTTON_SIZE / 2 };
}

export function buildView(document: EditorDocument, previous?: EditorView): EditorView {
  const previousNodes = new Map(
    (previous?.nodes ?? []).map((item): [string, EditorFlowNode] => [item.id, item]),
  );
  const previousEdges = new Map(
    (previous?.edges ?? []).map((item): [string, EditorFlowEdge] => [item.id, item]),
  );

  const workflowNodes = document.graph.nodes.map((item): WorkflowFlowNode => {
    const kept = previousNodes.get(item.id);
    return {
      id: item.id,
      type: 'workflow',
      position: document.positions[item.id] ?? ORIGIN,
      data: { nodeType: item.type, ...(item.name ? { name: item.name } : {}) },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      deletable: false,
      selected: kept?.selected ?? false,
      ...(kept?.measured ? { measured: kept.measured } : {}),
    };
  });

  const workflowEdges = document.graph.edges.map((item): WorkflowFlowEdge => {
    const label = branchLabel(item.sourceHandle);
    return {
      id: item.id,
      type: 'workflow',
      source: item.source,
      sourceHandle: item.sourceHandle ?? null,
      target: item.target,
      targetHandle: item.targetHandle ?? null,
      data: label ? { branchLabel: label } : {},
      markerEnd: EDGE_MARKER,
      reconnectable: 'target',
      deletable: false,
      selected: previousEdges.get(item.id)?.selected ?? false,
    };
  });

  const placeholderNodes: AddFlowNode[] = [];
  const placeholderEdges: AddFlowEdge[] = [];
  for (const target of openOutputs(document)) {
    const source = document.positions[target.sourceId];
    if (!source) continue;
    const id = addPlaceholderId(target);
    const label = branchLabel(target.sourceHandle);
    placeholderNodes.push({
      id,
      type: 'addNode',
      position: placeholderPosition(source, target.sourceHandle),
      data: { target },
      width: ADD_BUTTON_SIZE,
      height: ADD_BUTTON_SIZE,
      draggable: false,
      selectable: false,
      connectable: false,
      deletable: false,
      focusable: false,
    });
    placeholderEdges.push({
      id: `add-edge:${target.sourceId}:${target.sourceHandle ?? ''}`,
      type: 'addEdge',
      source: target.sourceId,
      sourceHandle: target.sourceHandle ?? null,
      target: id,
      data: label ? { target, branchLabel: label } : { target },
      selectable: false,
      deletable: false,
      reconnectable: false,
      focusable: false,
    });
  }

  return {
    nodes: [...workflowNodes, ...placeholderNodes],
    edges: [...workflowEdges, ...placeholderEdges],
  };
}

/** Keeps a node's "+" placeholders attached while it is dragged, before the move is committed. */
export function movePlaceholders(
  nodes: EditorFlowNode[],
  nodeId: string,
  position: XYPosition,
): EditorFlowNode[] {
  return nodes.map((item) =>
    item.type === 'addNode' && item.data.target.sourceId === nodeId
      ? { ...item, position: placeholderPosition(position, item.data.target.sourceHandle) }
      : item,
  );
}
```

Placeholder positions in the tests: the condition sits at `{300, 0}`, so its `false` placeholder centre is `{300 + 292, 0 + 42}` and its top-left is `{584, 34}`. After the move to `{0, 120}` it is `{284, 154}`. The delay at `{600, 0}` stays at `{884, 22}`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/store/build-view.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/workflows/editor/store
git commit -m "feat: map the editor document to React Flow"
```

---

### Task 9: Editor store

**Files:**

- Create: `apps/web/src/features/workflows/editor/store/editor-store.ts`
- Create: `apps/web/src/features/workflows/editor/store/editor-store-context.tsx`
- Create: `apps/web/src/features/workflows/editor/store/editor-shortcuts.ts`
- Test: `editor-store.test.ts`, `editor-shortcuts.test.ts` (same folder)

**Interfaces:**

- Consumes: `applyCommand`, `EditorCommand` (Task 7); `withFallbackPositions` (Task 6); `isOpenOutput` (Task 5); `buildView`, `movePlaceholders`, view types (Task 8).
- Produces:

```typescript
export const HISTORY_LIMIT = 50;
export interface EditorSnapshot { id: string; graph: WorkflowGraph; positions: Record<string, XYPosition> }
export interface EditorDeps { save: (snapshot: EditorSnapshot) => Promise<void>; createId?: () => string }
export interface EditorUiState {
  selectedNodeId: string | null;
  palette: { open: boolean; target: AddTarget | null };
  pendingDeleteNodeId: string | null;
  focusNodeId: string | null;
}
export interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
  view: EditorView;
  ui: EditorUiState;
  saveStatus: 'saved' | 'error';
  dispatch(command: EditorCommand): boolean;
  undo(): void;
  redo(): void;
  onNodesChange(changes: NodeChange<EditorFlowNode>[]): void;
  onEdgesChange(changes: EdgeChange<EditorFlowEdge>[]): void;
  selectNode(nodeId: string | null): void;
  openPalette(target?: AddTarget | null): void;
  closePalette(): void;
  addFromPalette(nodeType: string): void;
  requestDelete(nodeId: string): void;
  cancelDelete(): void;
  confirmDelete(): void;
  clearFocus(): void;
}
export type EditorStore = StoreApi<EditorState>;
export function createEditorStore(initial: EditorSnapshot, deps: EditorDeps): EditorStore;

// editor-store-context.tsx
export function EditorStoreProvider(props: { initial: EditorSnapshot; deps: EditorDeps; children: ReactNode }): JSX.Element;
export function useEditorStoreApi(): EditorStore;
export function useEditorStore<T>(selector: (state: EditorState) => T): T;

// editor-shortcuts.ts
export function shortcutFor(event: ShortcutEvent): 'undo' | 'redo' | null;
export function isTextInput(target: EventTarget | null): boolean;
export function useEditorShortcuts(): void;
```

The store keeps two layers. The **document** changes only through `dispatch`, `undo` and `redo`, and each of those rebuilds the view and saves. The **view** also takes React Flow's position (during a drag), dimension and selection changes, which never touch the document; remove changes are ignored. Selectors must return stable values (a field, or a primitive), never a freshly built object or array, or `useStore` re-renders in a loop.

- [ ] **Step 1: Write the failing store tests**

`editor-store.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import { doc, edge, node } from '../document/test-fixtures';
import type { EditorDocument } from '../document/types';
import { HISTORY_LIMIT, createEditorStore, type EditorDeps } from './editor-store';

const triggerOnly = doc([node('trigger', 'manual-trigger')], [], { trigger: { x: 0, y: 0 } });

function setup(
  document: EditorDocument = triggerOnly,
  save = vi.fn<EditorDeps['save']>(async () => {}),
) {
  let next = 0;
  const store = createEditorStore(
    { id: 'workflow-1', graph: document.graph, positions: document.positions },
    { save, createId: () => `id-${++next}` },
  );
  return { store, save };
}

describe('createEditorStore', () => {
  it('fills in missing positions without history or saving', () => {
    const { store, save } = setup({
      ...doc([node('trigger', 'manual-trigger'), node('delay', 'delay')], [
        edge('trigger', 'delay'),
      ]),
      positions: {},
    });
    expect(store.getState().document.positions).toEqual({
      trigger: { x: 0, y: 0 },
      delay: { x: 324, y: 0 },
    });
    expect(store.getState().past).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('dispatch', () => {
  it('applies a command, records history, focuses the new node and saves once', () => {
    const { store, save } = setup();
    expect(store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true })).toBe(
      true,
    );
    const state = store.getState();
    expect(state.document.graph.nodes.map((item) => item.id)).toEqual(['trigger', 'delay-id-1']);
    expect(state.past).toHaveLength(1);
    expect(state.view.nodes.some((item) => item.id === 'delay-id-1')).toBe(true);
    expect(state.ui.focusNodeId).toBe('delay-id-1');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({
      id: 'workflow-1',
      graph: state.document.graph,
      positions: state.document.positions,
    });
  });

  it('ignores a rejected command', () => {
    const { store, save } = setup();
    const before = store.getState();
    expect(before.dispatch({ type: 'deleteNode', nodeId: 'trigger' })).toBe(false);
    expect(store.getState().document).toBe(before.document);
    expect(store.getState().past).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it('caps the history', () => {
    const { store } = setup();
    for (let step = 1; step <= HISTORY_LIMIT + 5; step += 1) {
      store.getState().dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: step * 12, y: 0 } });
    }
    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
  });

  it('reports a failed save and recovers on the next one', async () => {
    const save = vi
      .fn<EditorDeps['save']>()
      .mockRejectedValueOnce(new Error('quota exceeded'))
      .mockResolvedValue(undefined);
    const { store } = setup(triggerOnly, save);
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('error'));
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    await vi.waitFor(() => expect(store.getState().saveStatus).toBe('saved'));
  });
});

describe('view changes', () => {
  it('keeps drag positions in the view until moveNode commits them', () => {
    const { store } = setup();
    store.getState().onNodesChange([
      { type: 'position', id: 'trigger', position: { x: 100, y: 50 }, dragging: true },
    ]);
    let state = store.getState();
    expect(state.document.positions.trigger).toEqual({ x: 0, y: 0 });
    expect(state.view.nodes.find((item) => item.id === 'trigger')?.position).toEqual({
      x: 100,
      y: 50,
    });
    expect(state.view.nodes.find((item) => item.id === 'add:trigger:')?.position).toEqual({
      x: 384,
      y: 72,
    });
    expect(state.past).toEqual([]);

    state.dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: 100, y: 50 } });
    state = store.getState();
    expect(state.document.positions.trigger).toEqual({ x: 96, y: 48 });
    expect(state.past).toHaveLength(1);
  });

  it('puts the view back when a drag snaps to the same cell', () => {
    const { store, save } = setup();
    store.getState().onNodesChange([
      { type: 'position', id: 'trigger', position: { x: 5, y: 3 }, dragging: true },
    ]);
    expect(store.getState().dispatch({ type: 'moveNode', nodeId: 'trigger', position: { x: 5, y: 3 } })).toBe(false);
    expect(store.getState().view.nodes.find((item) => item.id === 'trigger')?.position).toEqual({
      x: 0,
      y: 0,
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('syncs selection from React Flow and clears it when the palette opens', () => {
    const { store } = setup();
    store.getState().onNodesChange([{ type: 'select', id: 'trigger', selected: true }]);
    expect(store.getState().ui.selectedNodeId).toBe('trigger');

    store.getState().openPalette();
    expect(store.getState().ui.selectedNodeId).toBeNull();
    expect(store.getState().view.nodes.find((item) => item.id === 'trigger')?.selected).toBe(false);
  });
});

describe('undo and redo', () => {
  it('restores snapshots, saves each time and drops redo after a new command', () => {
    const { store, save } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    const added = store.getState().document;

    store.getState().undo();
    expect(store.getState().document.graph.nodes).toHaveLength(1);
    expect(store.getState().future).toEqual([added]);

    store.getState().redo();
    expect(store.getState().document).toBe(added);
    expect(save).toHaveBeenCalledTimes(3);

    store.getState().undo();
    store.getState().dispatch({ type: 'addNode', nodeType: 'merge' });
    expect(store.getState().future).toEqual([]);
  });

  it('drops the selection when undo removes the selected node', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay' });
    store.getState().selectNode('delay-id-1');
    expect(store.getState().view.nodes.find((item) => item.id === 'delay-id-1')?.selected).toBe(
      true,
    );
    store.getState().undo();
    expect(store.getState().ui.selectedNodeId).toBeNull();
  });
});

describe('palette and deletion', () => {
  it('adds from the palette at the chosen output and clears the target', () => {
    const { store } = setup(doc([node('condition', 'condition')], [], { condition: { x: 0, y: 0 } }));
    store.getState().openPalette({ sourceId: 'condition', sourceHandle: 'false' });
    store.getState().addFromPalette('delay');
    const state = store.getState();
    expect(state.document.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'condition', sourceHandle: 'false', target: 'delay-id-1' },
    ]);
    expect(state.ui.palette).toEqual({ open: true, target: null });
  });

  it('auto-connects a palette add without a target', () => {
    const { store } = setup();
    store.getState().addFromPalette('delay');
    expect(store.getState().document.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'trigger', target: 'delay-id-1' },
    ]);
  });

  it('deletes a node after confirmation and clears stale UI state', () => {
    const { store } = setup();
    store.getState().dispatch({ type: 'addNode', nodeType: 'delay', autoConnect: true });
    store.getState().requestDelete('delay-id-1');
    expect(store.getState().ui.pendingDeleteNodeId).toBe('delay-id-1');

    store.getState().confirmDelete();
    const state = store.getState();
    expect(state.ui.pendingDeleteNodeId).toBeNull();
    expect(state.ui.focusNodeId).toBeNull();
    expect(state.document.graph.nodes.map((item) => item.id)).toEqual(['trigger']);
  });
});
```

`editor-shortcuts.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { shortcutFor } from './editor-shortcuts';

const key = (value: string, modifiers: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
  key: value,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...modifiers,
});

describe('shortcutFor', () => {
  it('maps undo and redo on macOS and other platforms', () => {
    expect(shortcutFor(key('z', { metaKey: true }))).toBe('undo');
    expect(shortcutFor(key('z', { ctrlKey: true }))).toBe('undo');
    expect(shortcutFor(key('Z', { metaKey: true, shiftKey: true }))).toBe('redo');
    expect(shortcutFor(key('y', { ctrlKey: true }))).toBe('redo');
  });

  it('ignores other keys and modifier combinations', () => {
    expect(shortcutFor(key('z'))).toBeNull();
    expect(shortcutFor(key('z', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(shortcutFor(key('y', { metaKey: true }))).toBeNull();
    expect(shortcutFor(key('a', { ctrlKey: true }))).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/store`
Expected: FAIL, cannot resolve `./editor-store` and `./editor-shortcuts`.

- [ ] **Step 3: Implement the store**

`editor-store.ts`:

```typescript
import type { WorkflowGraph } from '@wira/contracts';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyCommand, type EditorCommand } from '../document/commands';
import { withFallbackPositions } from '../document/fallback-layout';
import { isOpenOutput } from '../document/outputs';
import type { AddTarget, EditorDocument, XYPosition } from '../document/types';
import {
  buildView,
  movePlaceholders,
  type EditorFlowEdge,
  type EditorFlowNode,
  type EditorView,
} from './build-view';

export const HISTORY_LIMIT = 50;

export interface EditorSnapshot {
  id: string;
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

export interface EditorDeps {
  save: (snapshot: EditorSnapshot) => Promise<void>;
  createId?: () => string;
}

export interface EditorUiState {
  selectedNodeId: string | null;
  palette: { open: boolean; target: AddTarget | null };
  pendingDeleteNodeId: string | null;
  focusNodeId: string | null;
}

export interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
  view: EditorView;
  ui: EditorUiState;
  saveStatus: 'saved' | 'error';
  dispatch: (command: EditorCommand) => boolean;
  undo: () => void;
  redo: () => void;
  onNodesChange: (changes: NodeChange<EditorFlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorFlowEdge>[]) => void;
  selectNode: (nodeId: string | null) => void;
  openPalette: (target?: AddTarget | null) => void;
  closePalette: () => void;
  addFromPalette: (nodeType: string) => void;
  requestDelete: (nodeId: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;
  clearFocus: () => void;
}

export type EditorStore = StoreApi<EditorState>;

type HistoryState = Pick<EditorState, 'document' | 'past' | 'future'>;

function withSelection(view: EditorView, nodeId: string | null): EditorView {
  return {
    ...view,
    nodes: view.nodes.map((item) =>
      Boolean(item.selected) === (item.id === nodeId)
        ? item
        : { ...item, selected: item.id === nodeId },
    ),
  };
}

export function createEditorStore(initial: EditorSnapshot, deps: EditorDeps): EditorStore {
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const document = withFallbackPositions({ graph: initial.graph, positions: initial.positions });

  return createStore<EditorState>()((set, get) => {
    async function persist(): Promise<void> {
      const { workflowId, document: current } = get();
      try {
        await deps.save({ id: workflowId, graph: current.graph, positions: current.positions });
        set({ saveStatus: 'saved' });
      } catch {
        set({ saveStatus: 'error' });
      }
    }

    /** Applies a new history state, rebuilds the view, drops UI state that points at removed nodes, and saves. */
    function commit(next: HistoryState, focusNodeId?: string | null): void {
      set((state) => {
        const nodeIds = new Set(next.document.graph.nodes.map((item) => item.id));
        const keep = (id: string | null) => (id !== null && nodeIds.has(id) ? id : null);
        const { target } = state.ui.palette;
        return {
          ...next,
          view: buildView(next.document, state.view),
          ui: {
            selectedNodeId: keep(state.ui.selectedNodeId),
            pendingDeleteNodeId: keep(state.ui.pendingDeleteNodeId),
            focusNodeId: keep(focusNodeId === undefined ? state.ui.focusNodeId : focusNodeId),
            palette: {
              open: state.ui.palette.open,
              target: target && isOpenOutput(next.document, target) ? target : null,
            },
          },
        };
      });
      void persist();
    }

    return {
      workflowId: initial.id,
      document,
      past: [],
      future: [],
      view: buildView(document),
      ui: {
        selectedNodeId: null,
        palette: { open: true, target: null },
        pendingDeleteNodeId: null,
        focusNodeId: null,
      },
      saveStatus: 'saved',

      dispatch: (command) => {
        const state = get();
        const next = applyCommand(state.document, command, createId);
        if (next === state.document) {
          // A drag that snaps back to the same cell still moved the view node.
          if (command.type === 'moveNode') set({ view: buildView(state.document, state.view) });
          return false;
        }
        commit(
          {
            document: next,
            past: [...state.past, state.document].slice(-HISTORY_LIMIT),
            future: [],
          },
          command.type === 'addNode' ? (next.graph.nodes.at(-1)?.id ?? null) : undefined,
        );
        return true;
      },

      undo: () => {
        const { past, future, document: current } = get();
        const previous = past.at(-1);
        if (!previous) return;
        commit({ document: previous, past: past.slice(0, -1), future: [current, ...future] });
      },

      redo: () => {
        const { past, future, document: current } = get();
        const [next, ...rest] = future;
        if (!next) return;
        commit({ document: next, past: [...past, current].slice(-HISTORY_LIMIT), future: rest });
      },

      onNodesChange: (changes) => {
        const relevant = changes.filter(
          (change) =>
            change.type === 'position' || change.type === 'dimensions' || change.type === 'select',
        );
        if (relevant.length === 0) return;
        set((state) => {
          let nodes = applyNodeChanges(relevant, state.view.nodes);
          for (const change of relevant) {
            if (change.type === 'position' && change.position) {
              nodes = movePlaceholders(nodes, change.id, change.position);
            }
          }
          const selectionChanged = relevant.some((change) => change.type === 'select');
          const selectedNodeId = selectionChanged
            ? (nodes.find((item) => item.type === 'workflow' && item.selected)?.id ?? null)
            : state.ui.selectedNodeId;
          return { view: { ...state.view, nodes }, ui: { ...state.ui, selectedNodeId } };
        });
      },

      onEdgesChange: (changes) => {
        const relevant = changes.filter((change) => change.type === 'select');
        if (relevant.length === 0) return;
        set((state) => ({
          view: { ...state.view, edges: applyEdgeChanges(relevant, state.view.edges) },
        }));
      },

      selectNode: (nodeId) =>
        set((state) => ({
          view: withSelection(state.view, nodeId),
          ui: { ...state.ui, selectedNodeId: nodeId },
        })),

      openPalette: (target = null) =>
        set((state) => ({
          view: withSelection(state.view, null),
          ui: { ...state.ui, selectedNodeId: null, palette: { open: true, target } },
        })),

      closePalette: () =>
        set((state) => ({ ui: { ...state.ui, palette: { open: false, target: null } } })),

      addFromPalette: (nodeType) => {
        const { target } = get().ui.palette;
        get().dispatch(
          target
            ? { type: 'addNode', nodeType, attachTo: target }
            : { type: 'addNode', nodeType, autoConnect: true },
        );
        set((state) => ({ ui: { ...state.ui, palette: { ...state.ui.palette, target: null } } }));
      },

      requestDelete: (nodeId) =>
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: nodeId } })),

      cancelDelete: () => set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } })),

      confirmDelete: () => {
        const nodeId = get().ui.pendingDeleteNodeId;
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } }));
        if (nodeId) get().dispatch({ type: 'deleteNode', nodeId });
      },

      clearFocus: () => set((state) => ({ ui: { ...state.ui, focusNodeId: null } })),
    };
  });
}
```

- [ ] **Step 4: Implement the context and shortcuts**

`editor-store-context.tsx`:

```tsx
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import {
  createEditorStore,
  type EditorDeps,
  type EditorSnapshot,
  type EditorState,
  type EditorStore,
} from './editor-store';

const EditorStoreContext = createContext<EditorStore | null>(null);

/** Creates the store once per mount; remount (with a `key`) to load another workflow. */
export function EditorStoreProvider({
  initial,
  deps,
  children,
}: {
  initial: EditorSnapshot;
  deps: EditorDeps;
  children: ReactNode;
}) {
  const [store] = useState(() => createEditorStore(initial, deps));
  return <EditorStoreContext.Provider value={store}>{children}</EditorStoreContext.Provider>;
}

export function useEditorStoreApi(): EditorStore {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error('useEditorStoreApi must be used inside EditorStoreProvider');
  return store;
}

export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorStoreApi(), selector);
}
```

`editor-shortcuts.ts`:

```typescript
import { useEffect } from 'react';
import { useEditorStoreApi } from './editor-store-context';

type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

export function shortcutFor(event: ShortcutEvent): 'undo' | 'redo' | null {
  if (event.altKey || !(event.metaKey || event.ctrlKey)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey && !event.metaKey) return 'redo';
  return null;
}

export function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function useEditorShortcuts(): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTextInput(event.target)) return;
      const action = shortcutFor(event);
      if (!action) return;
      event.preventDefault();
      store.getState()[action]();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [store]);
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/store`
Expected: PASS, 20 tests (5 from Task 8, 13 store, 2 shortcuts).

- [ ] **Step 6: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint`
Expected: both pass.

```bash
git add apps/web/src/features/workflows/editor/store
git commit -m "feat: add the editor store"
```

---

### Task 10: Canvas

All paths are under `apps/web/src/features/workflows/editor/`.

**Files:**

- Create: `catalog.ts`, `dnd.ts`
- Create: `canvas/viewport.ts`, `canvas/node-card.tsx`, `canvas/workflow-node.tsx`, `canvas/add-node-placeholder.tsx`, `canvas/add-node-edge.tsx`, `canvas/workflow-edge.tsx`, `canvas/canvas-controls.tsx`, `canvas/canvas.css`, `canvas/workflow-canvas.tsx`
- Test: `canvas/viewport.test.ts`, `canvas/workflow-canvas.test.tsx`

**Interfaces:**

- Consumes: the store, its context and view types (Tasks 8–9); `canConnect`, `findAddTargetAt`, `getNodeSpec`, `isSameAddTarget`, `branchLabel`, geometry constants (Tasks 5–6); `Button` and `cn` (Task 2); `mockReactFlow`, `memoryStorage` (Tasks 3–4).
- Produces:
  - `NodePresentation { label: string; description: string; icon: Icon }`, `getNodePresentation(type): NodePresentation`, `PALETTE_NODE_TYPES` (`['condition', 'merge', 'delay']`)
  - `NODE_TYPE_MIME = 'application/x-wira-node-type'`, `dragPreviewId(nodeType): string`
  - `NodeCard({ nodeType, name?, selected?, className? })`, used by the canvas node and the palette's drag image
  - `readViewport(storage, workflowId)`, `writeViewport(storage, workflowId, viewport)`, `initialViewport(bounds, size)`, `bringIntoView(position, viewport, size)`
  - `WorkflowCanvas()`, which must be rendered inside `EditorStoreProvider`

Notes for this task:

- React Flow's stylesheet is not in a cascade layer, so `canvas.css` is plain CSS scoped under `.workflow-canvas` and sets React Flow's own variables (`--xy-*`) from WIRA tokens. React Flow writes `color` props into SVG attributes, where `var()` does not work. Colour the background through `--xy-background-pattern-color` and the arrowhead through `--xy-edge-stroke` (with `defaultMarkerColor={null}`), not through props.
- Multi-selection and the box selection key are off (`selectionKeyCode={null}`, `multiSelectionKeyCode={null}`), so a drag always moves exactly one node and commits one `moveNode`.
- The drag-stop hit test uses the node's left-middle point (where its input handle is). It only runs for nodes that have an input and no incoming edge.

- [ ] **Step 1: Add the catalog and drag-and-drop ids**

`catalog.ts`:

```typescript
import { Clock, Cube, GitBranch, GitMerge, Lightning, type Icon } from '@phosphor-icons/react';
import { manualTriggerDefinition } from '@wira/contracts';

export interface NodePresentation {
  label: string;
  description: string;
  icon: Icon;
}

const PRESENTATIONS: Record<string, NodePresentation> = {
  [manualTriggerDefinition.type]: {
    label: manualTriggerDefinition.displayName,
    description: 'Start the workflow by hand',
    icon: Lightning,
  },
  condition: {
    label: 'Condition',
    description: 'Branch on a true or false check',
    icon: GitBranch,
  },
  merge: { label: 'Merge', description: 'Join several branches into one path', icon: GitMerge },
  delay: { label: 'Delay', description: 'Pause before the next step', icon: Clock },
};

export const PALETTE_NODE_TYPES = ['condition', 'merge', 'delay'] as const;

export function getNodePresentation(type: string): NodePresentation {
  const known = Object.hasOwn(PRESENTATIONS, type) ? PRESENTATIONS[type] : undefined;
  return known ?? { label: type, description: 'Unknown node type', icon: Cube };
}
```

`dnd.ts`:

```typescript
export const NODE_TYPE_MIME = 'application/x-wira-node-type';

export function dragPreviewId(nodeType: string): string {
  return `node-drag-preview-${nodeType}`;
}
```

- [ ] **Step 2: Write the failing viewport tests**

`canvas/viewport.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../../test/memory-storage';
import { bringIntoView, initialViewport, readViewport, writeViewport } from './viewport';

const size = { width: 1000, height: 600 };

describe('stored viewport', () => {
  it('round-trips a viewport per workflow', () => {
    const storage = memoryStorage();
    writeViewport(storage, 'workflow-1', { x: 10, y: 20, zoom: 0.8 });
    expect(readViewport(storage, 'workflow-1')).toEqual({ x: 10, y: 20, zoom: 0.8 });
    expect(readViewport(storage, 'workflow-2')).toBeNull();
    expect(storage.getItem('wira.viewport.workflow-1')).not.toBeNull();
  });

  it('ignores corrupt values', () => {
    const storage = memoryStorage();
    storage.setItem('wira.viewport.broken', '{nope');
    storage.setItem('wira.viewport.shape', JSON.stringify({ x: 1, y: 2, zoom: 0 }));
    expect(readViewport(storage, 'broken')).toBeNull();
    expect(readViewport(storage, 'shape')).toBeNull();
  });
});

describe('initialViewport', () => {
  it('anchors a small graph left at full zoom, centred vertically', () => {
    expect(initialViewport({ x: 0, y: 0, width: 228, height: 60 }, size)).toEqual({
      x: 96,
      y: 270,
      zoom: 1,
    });
  });

  it('zooms out to fit a wide graph', () => {
    expect(initialViewport({ x: 0, y: 0, width: 1616, height: 60 }, size)).toEqual({
      x: 96,
      y: 285,
      zoom: 0.5,
    });
  });
});

describe('bringIntoView', () => {
  const viewport = { x: 0, y: 0, zoom: 1 };

  it('leaves a visible node alone', () => {
    expect(bringIntoView({ x: 100, y: 100 }, viewport, size)).toBeNull();
  });

  it('centres a node that is off screen', () => {
    expect(bringIntoView({ x: 2000, y: 0 }, viewport, size)).toEqual({
      x: -1614,
      y: 270,
      zoom: 1,
    });
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/canvas/viewport.test.ts`
Expected: FAIL, cannot resolve `./viewport`.

- [ ] **Step 4: Implement the viewport helpers**

`canvas/viewport.ts`:

```typescript
import type { Rect, Viewport } from '@xyflow/react';
import { z } from 'zod';
import { NODE_HEIGHT, NODE_WIDTH } from '../document/geometry';
import type { XYPosition } from '../document/types';

export interface CanvasSize {
  width: number;
  height: number;
}

const VIEWPORT_INSET = 96;
const FOCUS_PADDING = 48;
const MIN_INITIAL_ZOOM = 0.25;

const StoredViewport = z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() });

function viewportKey(workflowId: string): string {
  return `wira.viewport.${workflowId}`;
}

export function readViewport(storage: Storage, workflowId: string): Viewport | null {
  try {
    const raw = storage.getItem(viewportKey(workflowId));
    if (raw === null) return null;
    const parsed = StoredViewport.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeViewport(storage: Storage, workflowId: string, viewport: Viewport): void {
  try {
    storage.setItem(viewportKey(workflowId), JSON.stringify(viewport));
  } catch {
    // Viewport memory is best effort; a full storage must not break panning.
  }
}

/** Fits the graph anchored to the left edge and centred vertically, never zooming past 100%. */
export function initialViewport(bounds: Rect, size: CanvasSize): Viewport {
  const zoom = Math.max(
    MIN_INITIAL_ZOOM,
    Math.min(
      1,
      (size.width - 2 * VIEWPORT_INSET) / Math.max(bounds.width, 1),
      (size.height - 2 * VIEWPORT_INSET) / Math.max(bounds.height, 1),
    ),
  );
  return {
    x: VIEWPORT_INSET - bounds.x * zoom,
    y: size.height / 2 - (bounds.y + bounds.height / 2) * zoom,
    zoom,
  };
}

/** A viewport centred on the node, or `null` when the node is already comfortably visible. */
export function bringIntoView(
  position: XYPosition,
  viewport: Viewport,
  size: CanvasSize,
): Viewport | null {
  const { zoom } = viewport;
  const left = position.x * zoom + viewport.x;
  const top = position.y * zoom + viewport.y;
  const visible =
    left >= FOCUS_PADDING &&
    top >= FOCUS_PADDING &&
    left + NODE_WIDTH * zoom <= size.width - FOCUS_PADDING &&
    top + NODE_HEIGHT * zoom <= size.height - FOCUS_PADDING;
  if (visible) return null;
  return {
    x: size.width / 2 - (position.x + NODE_WIDTH / 2) * zoom,
    y: size.height / 2 - (position.y + NODE_HEIGHT / 2) * zoom,
    zoom,
  };
}
```

- [ ] **Step 5: Run the viewport tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/canvas/viewport.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Add the node card and canvas nodes**

`canvas/node-card.tsx`:

```tsx
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { NODE_HEIGHT, NODE_WIDTH } from '../document/geometry';

export function NodeCard({
  nodeType,
  name,
  selected = false,
  className,
}: {
  nodeType: string;
  name?: string;
  selected?: boolean;
  className?: string;
}) {
  const { label, icon: Icon } = getNodePresentation(nodeType);
  return (
    <div
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={cn(
        'flex items-center gap-3 rounded-card border border-(--node-border) bg-(image:--node-surface) px-3 text-label-primary shadow-sm',
        selected && 'shadow-node',
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name ?? label}</span>
    </div>
  );
}
```

`canvas/workflow-node.tsx`:

```tsx
import { Trash } from '@phosphor-icons/react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Button } from '../../../../components/ui/button';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { handleFraction } from '../document/geometry';
import { getNodeSpec } from '../document/node-specs';
import { branchLabel } from '../document/outputs';
import type { WorkflowFlowNode } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';
import { NodeCard } from './node-card';

export function WorkflowNode({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const requestDelete = useEditorStore((state) => state.requestDelete);
  const spec = getNodeSpec(data.nodeType);
  const label = data.name ?? getNodePresentation(data.nodeType).label;

  return (
    <div className="group relative">
      {spec.deletable ? (
        <div
          className={cn(
            'absolute bottom-full left-0 pb-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100',
            selected && 'opacity-100',
          )}
        >
          <Button
            variant="secondary"
            size="icon"
            aria-label={`Delete ${label}`}
            className="nodrag size-7"
            onClick={() => requestDelete(id)}
          >
            <Trash className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <NodeCard nodeType={data.nodeType} name={data.name} selected={selected} />

      {spec.inputs === 1 ? (
        <Handle type="target" position={Position.Left} className="workflow-handle" />
      ) : null}
      {spec.outputs.map((handle) => {
        const text = branchLabel(handle);
        const top = `${handleFraction(handle) * 100}%`;
        return (
          <div key={handle ?? 'output'}>
            <Handle
              type="source"
              position={Position.Right}
              id={handle ?? undefined}
              style={{ top }}
              className="workflow-handle"
            />
            {text ? (
              <span
                style={{ top }}
                className="pointer-events-none absolute right-3 -translate-y-1/2 text-[10px] font-semibold text-label-secondary uppercase"
              >
                {text}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
```

`canvas/add-node-placeholder.tsx`:

```tsx
import { Handle, Position } from '@xyflow/react';

/** Invisible end point of a "+" stub edge; the button itself is drawn by AddNodeEdge. */
export function AddNodePlaceholder() {
  return (
    <div className="size-4" aria-hidden="true">
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        className="add-node-anchor"
      />
    </div>
  );
}
```

- [ ] **Step 7: Add the edges and controls**

`canvas/add-node-edge.tsx`:

```tsx
import { Plus } from '@phosphor-icons/react';
import { BaseEdge, EdgeLabelRenderer, getStraightPath, type EdgeProps } from '@xyflow/react';
import { ADD_BUTTON_SIZE } from '../document/geometry';
import { isSameAddTarget } from '../document/outputs';
import type { AddFlowEdge } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';

export function AddNodeEdge({ sourceX, sourceY, targetX, targetY, data }: EdgeProps<AddFlowEdge>) {
  const openPalette = useEditorStore((state) => state.openPalette);
  const isActive = useEditorStore((state) => {
    const { open, target } = state.ui.palette;
    return open && target !== null && data !== undefined && isSameAddTarget(target, data.target);
  });
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  if (!data) return null;

  const label = data.branchLabel;
  return (
    <>
      <BaseEdge path={path} className="add-node-edge" />
      <EdgeLabelRenderer>
        {label ? (
          <span
            className="pointer-events-none absolute text-[10px] font-semibold text-label-secondary uppercase"
            style={{
              transform: `translate(-50%, -100%) translate(${(sourceX + targetX) / 2}px, ${sourceY - 2}px)`,
            }}
          >
            {label}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={label ? `Add node to the ${label} output` : 'Add node'}
          aria-pressed={isActive}
          onClick={() => openPalette(data.target)}
          className="nodrag nopan pointer-events-auto absolute flex size-4 items-center justify-center rounded-full border border-stroke-strong bg-surface-raised text-label-secondary hover:border-accent hover:text-accent aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-label-inverse"
          style={{
            transform: `translate(-50%, -50%) translate(${targetX + ADD_BUTTON_SIZE / 2}px, ${targetY}px)`,
          }}
        >
          <Plus className="size-3" weight="bold" aria-hidden="true" />
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
```

`canvas/workflow-edge.tsx`:

```tsx
import { X } from '@phosphor-icons/react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSimpleBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import { useRef, useState } from 'react';
import type { WorkflowFlowEdge } from '../store/build-view';
import { useEditorStore } from '../store/editor-store-context';

const HIDE_DELAY_MS = 120;

export function WorkflowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<WorkflowFlowEdge>) {
  const dispatch = useEditorStore((state) => state.dispatch);
  const [hovered, setHovered] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const [path, labelX, labelY] = getSimpleBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  // The pointer crosses a gap between the SVG path and the HTML button; the delay bridges it.
  function show() {
    window.clearTimeout(hideTimer.current);
    setHovered(true);
  }

  function hide() {
    hideTimer.current = window.setTimeout(() => setHovered(false), HIDE_DELAY_MS);
  }

  return (
    <>
      <g onMouseEnter={show} onMouseLeave={hide}>
        <BaseEdge id={id} path={path} markerEnd={markerEnd} />
      </g>
      <EdgeLabelRenderer>
        {data?.branchLabel ? (
          <span
            className="pointer-events-none absolute text-[10px] font-semibold text-label-secondary uppercase"
            style={{ transform: `translate(0, -100%) translate(${sourceX + 12}px, ${sourceY - 2}px)` }}
          >
            {data.branchLabel}
          </span>
        ) : null}
        {hovered || selected ? (
          <button
            type="button"
            aria-label="Delete edge"
            onMouseEnter={show}
            onMouseLeave={hide}
            onClick={() => dispatch({ type: 'deleteEdge', edgeId: id })}
            className="nodrag nopan pointer-events-auto absolute flex size-5 items-center justify-center rounded-full border border-stroke-strong bg-surface-raised text-label-secondary shadow-overlay hover:border-danger hover:text-danger"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <X className="size-3" weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </EdgeLabelRenderer>
    </>
  );
}
```

`canvas/canvas-controls.tsx`:

```tsx
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CornersOut,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  type Icon,
} from '@phosphor-icons/react';
import { Panel, useReactFlow } from '@xyflow/react';
import { Button } from '../../../../components/ui/button';
import { useEditorStore } from '../store/editor-store-context';

function ControlButton({
  label,
  icon: IconComponent,
  onClick,
  disabled = false,
}: {
  label: string;
  icon: Icon;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <IconComponent className="size-4" aria-hidden="true" />
    </Button>
  );
}

export function CanvasControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);

  return (
    <Panel
      position="bottom-left"
      className="flex gap-1 rounded-card border border-stroke bg-surface-raised p-1 shadow-overlay"
    >
      <ControlButton label="Zoom in" icon={MagnifyingGlassPlus} onClick={() => void zoomIn({ duration: 200 })} />
      <ControlButton label="Zoom out" icon={MagnifyingGlassMinus} onClick={() => void zoomOut({ duration: 200 })} />
      <ControlButton
        label="Fit view"
        icon={CornersOut}
        onClick={() => void fitView({ padding: 0.2, maxZoom: 1, duration: 200 })}
      />
      <span className="mx-1 w-px bg-stroke" aria-hidden="true" />
      <ControlButton label="Undo" icon={ArrowCounterClockwise} disabled={!canUndo} onClick={undo} />
      <ControlButton label="Redo" icon={ArrowClockwise} disabled={!canRedo} onClick={redo} />
    </Panel>
  );
}
```

- [ ] **Step 8: Add the canvas styles**

`canvas/canvas.css`:

```css
.react-flow.workflow-canvas {
  --xy-background-color: var(--canvas-background);
  --xy-background-pattern-color: var(--canvas-dot);
  --xy-edge-stroke: var(--canvas-edge);
  --xy-edge-stroke-selected: var(--accent);
  --xy-edge-stroke-width: 1.5;
  --xy-connectionline-stroke: var(--accent);
  --xy-connectionline-stroke-width: 1.5;
  --xy-handle-background-color: var(--surface-raised);
  --xy-handle-border-color: var(--stroke-strong);
}

.workflow-canvas .workflow-handle {
  width: 10px;
  height: 10px;
  border-width: 1.5px;
}

.workflow-canvas .workflow-handle.connectingto,
.workflow-canvas .workflow-handle.valid {
  border-color: var(--accent);
}

.workflow-canvas .add-node-anchor {
  opacity: 0;
  pointer-events: none;
}

.workflow-canvas .add-node-edge {
  stroke-dasharray: 4 4;
}
```

- [ ] **Step 9: Write the failing canvas smoke test**

`canvas/workflow-canvas.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockReactFlow } from '../../../../test/react-flow-mock';
import { doc, edge, node } from '../document/test-fixtures';
import { EditorStoreProvider } from '../store/editor-store-context';
import { WorkflowCanvas } from './workflow-canvas';

beforeAll(mockReactFlow);
afterEach(cleanup);

describe('WorkflowCanvas', () => {
  it('renders the workflow nodes and the delete action for deletable ones', async () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('condition', 'condition')],
      [edge('trigger', 'condition')],
    );
    render(
      <div style={{ width: 800, height: 600 }}>
        <EditorStoreProvider
          initial={{ id: 'workflow-1', ...document }}
          deps={{ save: vi.fn(async () => {}) }}
        >
          <WorkflowCanvas />
        </EditorStoreProvider>
      </div>,
    );

    expect(await screen.findByText('Manual trigger')).toBeTruthy();
    expect(screen.getByText('Condition')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Condition' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete Manual trigger' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });
});
```

Edges are not asserted: their paths depend on handle measurements that happy-dom cannot produce. The manual browser check in Task 12 covers them.

- [ ] **Step 10: Implement the canvas**

`canvas/workflow-canvas.tsx`:

```tsx
import '@xyflow/react/dist/style.css';
import './canvas.css';

import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useStore as useFlowStore,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
  type OnNodeDrag,
} from '@xyflow/react';
import { useCallback, useEffect, useRef, type DragEvent } from 'react';
import { NODE_TYPE_MIME } from '../dnd';
import { canConnect } from '../document/connection-rules';
import { GRID, NODE_HEIGHT, NODE_WIDTH } from '../document/geometry';
import { getNodeSpec } from '../document/node-specs';
import { findAddTargetAt } from '../document/placement';
import type { EditorFlowEdge, EditorFlowNode } from '../store/build-view';
import { useEditorStore, useEditorStoreApi } from '../store/editor-store-context';
import { AddNodeEdge } from './add-node-edge';
import { AddNodePlaceholder } from './add-node-placeholder';
import { CanvasControls } from './canvas-controls';
import { bringIntoView, initialViewport, readViewport, writeViewport } from './viewport';
import { WorkflowEdge } from './workflow-edge';
import { WorkflowNode } from './workflow-node';

const nodeTypes = { workflow: WorkflowNode, addNode: AddNodePlaceholder } satisfies NodeTypes;
const edgeTypes = { workflow: WorkflowEdge, addEdge: AddNodeEdge } satisfies EdgeTypes;

export function WorkflowCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

function Canvas() {
  const store = useEditorStoreApi();
  const workflowId = useEditorStore((state) => state.workflowId);
  const nodes = useEditorStore((state) => state.view.nodes);
  const edges = useEditorStore((state) => state.view.edges);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const { screenToFlowPosition } = useReactFlow<EditorFlowNode, EditorFlowEdge>();
  const reconnectingEdgeId = useRef<string | null>(null);

  const isValidConnection = useCallback(
    (connection: EditorFlowEdge | Connection) =>
      canConnect(
        store.getState().document,
        {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
        reconnectingEdgeId.current ?? undefined,
      ),
    [store],
  );

  const onConnect = useCallback(
    (connection: Connection) =>
      store.getState().dispatch({
        type: 'connect',
        connection: {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
      }),
    [store],
  );

  const onReconnect = useCallback(
    (oldEdge: EditorFlowEdge, connection: Connection) =>
      store.getState().dispatch({
        type: 'reconnect',
        edgeId: oldEdge.id,
        connection: {
          source: connection.source,
          sourceHandle: connection.sourceHandle,
          target: connection.target,
        },
      }),
    [store],
  );

  const onNodeDragStop: OnNodeDrag<EditorFlowNode> = useCallback(
    (_event, dragged) => {
      if (dragged.type !== 'workflow') return;
      const { document, dispatch } = store.getState();
      const canAttach =
        getNodeSpec(dragged.data.nodeType).inputs === 1 &&
        !document.graph.edges.some((item) => item.target === dragged.id);
      const attachTo = canAttach
        ? findAddTargetAt(
            document,
            { x: dragged.position.x, y: dragged.position.y + NODE_HEIGHT / 2 },
            dragged.id,
          )
        : null;
      dispatch({
        type: 'moveNode',
        nodeId: dragged.id,
        position: dragged.position,
        ...(attachTo ? { attachTo } : {}),
      });
    },
    [store],
  );

  const onDragOver = useCallback((event: DragEvent) => {
    if (!event.dataTransfer.types.includes(NODE_TYPE_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      const nodeType = event.dataTransfer.getData(NODE_TYPE_MIME);
      if (!nodeType) return;
      event.preventDefault();
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const { document, dispatch } = store.getState();
      const attachTo = findAddTargetAt(document, point);
      dispatch(
        attachTo
          ? { type: 'addNode', nodeType, attachTo }
          : {
              type: 'addNode',
              nodeType,
              position: { x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 },
            },
      );
    },
    [screenToFlowPosition, store],
  );

  return (
    <ReactFlow<EditorFlowNode, EditorFlowEdge>
      className="workflow-canvas"
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onReconnect={onReconnect}
      onReconnectStart={(_event, reconnecting) => {
        reconnectingEdgeId.current = reconnecting.id;
      }}
      onReconnectEnd={() => {
        reconnectingEdgeId.current = null;
      }}
      isValidConnection={isValidConnection}
      onNodeDragStop={onNodeDragStop}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onMoveEnd={(_event, viewport) => writeViewport(window.localStorage, workflowId, viewport)}
      connectionLineType={ConnectionLineType.SimpleBezier}
      defaultMarkerColor={null}
      deleteKeyCode={null}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      snapToGrid
      snapGrid={[GRID, GRID]}
      minZoom={0.25}
      maxZoom={2}
    >
      <Background variant={BackgroundVariant.Dots} gap={GRID * 2} size={1} />
      <CanvasControls />
      <InitialViewport workflowId={workflowId} />
      <FocusNewNode />
    </ReactFlow>
  );
}

/** Restores the stored viewport, or fits the graph, once the nodes have been measured. */
function InitialViewport({ workflowId }: { workflowId: string }) {
  const initialized = useNodesInitialized();
  const width = useFlowStore((state) => state.width);
  const height = useFlowStore((state) => state.height);
  const { getNodes, getNodesBounds, setViewport } = useReactFlow<EditorFlowNode, EditorFlowEdge>();
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current || !initialized || width === 0 || height === 0) return;
    applied.current = true;
    const stored = readViewport(window.localStorage, workflowId);
    void setViewport(stored ?? initialViewport(getNodesBounds(getNodes()), { width, height }));
  }, [getNodes, getNodesBounds, height, initialized, setViewport, width, workflowId]);

  return null;
}

/** Pans to a node added by a command when it landed outside the visible area. */
function FocusNewNode() {
  const focusNodeId = useEditorStore((state) => state.ui.focusNodeId);
  const position = useEditorStore((state) =>
    state.ui.focusNodeId ? state.document.positions[state.ui.focusNodeId] : undefined,
  );
  const clearFocus = useEditorStore((state) => state.clearFocus);
  const width = useFlowStore((state) => state.width);
  const height = useFlowStore((state) => state.height);
  const { getViewport, setViewport } = useReactFlow();

  useEffect(() => {
    if (!focusNodeId) return;
    if (position && width > 0 && height > 0) {
      const next = bringIntoView(position, getViewport(), { width, height });
      if (next) void setViewport(next, { duration: 200 });
    }
    clearFocus();
  }, [clearFocus, focusNodeId, getViewport, height, position, setViewport, width]);

  return null;
}
```

- [ ] **Step 11: Run the canvas tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/canvas`
Expected: PASS, 7 tests. If React Flow logs a warning about the container size in happy-dom, check that the wrapper `div` has an explicit width and height and that `mockReactFlow()` ran.

- [ ] **Step 12: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint`
Expected: both pass. If the React Compiler lint rule flags writing `reconnectingEdgeId.current` in the inline reconnect handlers, move them into `useCallback`s like the others; writes inside event handlers are allowed.

```bash
git add apps/web/src/features/workflows/editor
git commit -m "feat: add the workflow canvas"
```

---

### Task 11: Editor page

All paths are under `apps/web/src/features/workflows/editor/`.

**Files:**

- Create: `palette/node-palette.tsx`, `details/node-details-panel.tsx`, `delete-node-dialog.tsx`, `editor-header.tsx`
- Replace: `editor-page.tsx`
- Test: `editor-page.test.tsx`

**Interfaces:**

- Consumes: `WorkflowCanvas`, `NodeCard`, `getNodePresentation`, `PALETTE_NODE_TYPES`, `NODE_TYPE_MIME`, `dragPreviewId` (Task 10); the store, `EditorStoreProvider`, `useEditorShortcuts` (Task 9); `workflowQuery`, `saveWorkflow`, `useWorkflowRepository`, `StoredWorkflow` (Task 3); `renderApp` (Task 4); `Button`, `Dialog*` (Task 2).
- Produces: `EditorPage` for the `/workflows/$workflowId` route.

The right sidebar shows the details panel while a node is selected, otherwise the palette when it is open. Selecting a node never closes the palette; closing the details panel brings it back.

- [ ] **Step 1: Write the failing page tests**

`editor-page.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { renderApp } from '../../../test/render-app';
import { createLocalStorageWorkflowRepository } from '../repository/local-storage-repository';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const repository = createLocalStorageWorkflowRepository(memoryStorage());
  const created = await repository.create('Lead pipeline');
  renderApp(`/workflows/${created.id}`, repository);
  await screen.findByRole('heading', { name: 'Lead pipeline' });
  return { repository, created };
}

function paletteItem(name: RegExp) {
  const palette = screen.getByRole('complementary', { name: 'Node palette' });
  return within(palette).getByRole('button', { name });
}

describe('EditorPage', () => {
  it('adds a node from the palette and saves it', async () => {
    const { repository, created } = await openEditor();

    fireEvent.click(paletteItem(/^Delay/));

    await waitFor(async () => {
      const saved = await repository.get(created.id);
      expect(saved?.graph.nodes.map((item) => item.type)).toEqual(['manual-trigger', 'delay']);
      expect(saved?.graph.edges).toHaveLength(1);
    });
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('deletes a node after confirmation', async () => {
    const { repository, created } = await openEditor();
    fireEvent.click(paletteItem(/^Merge/));

    fireEvent.click(await screen.findByRole('button', { name: 'Delete Merge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete Merge?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete Merge' })).toBeNull(),
    );
    const saved = await repository.get(created.id);
    expect(saved?.graph.nodes.map((item) => item.type)).toEqual(['manual-trigger']);
  });

  it('undoes with the keyboard shortcut', async () => {
    await openEditor();
    fireEvent.click(paletteItem(/^Delay/));
    await screen.findByRole('button', { name: 'Delete Delay' });

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete Delay' })).toBeNull(),
    );
  });

  it('shows a not-found state for an unknown id', async () => {
    renderApp('/workflows/missing', createLocalStorageWorkflowRepository(memoryStorage()));
    expect(await screen.findByRole('heading', { name: 'Workflow not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to workflows' })).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test apps/web/src/features/workflows/editor/editor-page.test.tsx`
Expected: FAIL. The stub page renders no heading with the workflow name.

- [ ] **Step 3: Implement the palette**

`palette/node-palette.tsx`:

```tsx
import { X } from '@phosphor-icons/react';
import type { DragEvent } from 'react';
import { Button } from '../../../../components/ui/button';
import { NodeCard } from '../canvas/node-card';
import { PALETTE_NODE_TYPES, getNodePresentation } from '../catalog';
import { NODE_TYPE_MIME, dragPreviewId } from '../dnd';
import { NODE_HEIGHT, NODE_WIDTH } from '../document/geometry';
import { branchLabel } from '../document/outputs';
import { useEditorStore } from '../store/editor-store-context';

function startDrag(event: DragEvent<HTMLButtonElement>, nodeType: string) {
  event.dataTransfer.setData(NODE_TYPE_MIME, nodeType);
  event.dataTransfer.effectAllowed = 'move';
  const preview = window.document.getElementById(dragPreviewId(nodeType));
  if (preview) event.dataTransfer.setDragImage(preview, NODE_WIDTH / 2, NODE_HEIGHT / 2);
}

export function NodePalette() {
  const addFromPalette = useEditorStore((state) => state.addFromPalette);
  const closePalette = useEditorStore((state) => state.closePalette);
  const attachingAfter = useEditorStore((state) => {
    const { target } = state.ui.palette;
    const source = target && state.document.graph.nodes.find((item) => item.id === target.sourceId);
    if (!target || !source) return null;
    const label = source.name ?? getNodePresentation(source.type).label;
    const branch = branchLabel(target.sourceHandle);
    return branch ? `${label} (${branch})` : label;
  });

  return (
    <aside
      aria-label="Node palette"
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Add a node</h2>
        <Button variant="ghost" size="icon" aria-label="Close palette" onClick={closePalette}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {attachingAfter ? (
        <p className="rounded-control bg-accent-muted px-3 py-2 text-xs text-accent">
          Attaching after {attachingAfter}
        </p>
      ) : null}
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold text-label-tertiary uppercase">Flow</h3>
        <ul className="flex flex-col gap-1">
          {PALETTE_NODE_TYPES.map((nodeType) => {
            const { label, description, icon: Icon } = getNodePresentation(nodeType);
            return (
              <li key={nodeType}>
                <button
                  type="button"
                  draggable
                  onClick={() => addFromPalette(nodeType)}
                  onDragStart={(event) => startDrag(event, nodeType)}
                  className="flex w-full cursor-grab items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-surface-muted active:cursor-grabbing"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold">{label}</span>
                    <span className="truncate text-xs text-label-secondary">{description}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <div aria-hidden="true" className="pointer-events-none fixed top-0 -left-[9999px]">
        {PALETTE_NODE_TYPES.map((nodeType) => (
          <div key={nodeType} id={dragPreviewId(nodeType)}>
            <NodeCard nodeType={nodeType} />
          </div>
        ))}
      </div>
    </aside>
  );
}
```

- [ ] **Step 4: Implement the details panel and the delete dialog**

`details/node-details-panel.tsx`:

```tsx
import { X } from '@phosphor-icons/react';
import { Button } from '../../../../components/ui/button';
import { getNodePresentation } from '../catalog';
import { useEditorStore } from '../store/editor-store-context';

export function NodeDetailsPanel() {
  const selectNode = useEditorStore((state) => state.selectNode);
  const node = useEditorStore((state) =>
    state.document.graph.nodes.find((item) => item.id === state.ui.selectedNodeId),
  );
  if (!node) return null;

  const { label, description, icon: Icon } = getNodePresentation(node.type);
  return (
    <aside
      aria-label="Node details"
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{node.name ?? label}</h2>
        <Button variant="ghost" size="icon" aria-label="Close details" onClick={() => selectNode(null)}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-sm text-label-secondary">{description}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-label-tertiary">Type</dt>
        <dd className="font-mono">{node.type}</dd>
        <dt className="text-label-tertiary">ID</dt>
        <dd className="truncate font-mono">{node.id}</dd>
      </dl>
      <p className="rounded-control border border-dashed border-stroke-strong px-3 py-4 text-center text-xs text-label-secondary">
        Parameters arrive with node definitions.
      </p>
    </aside>
  );
}
```

`delete-node-dialog.tsx`:

```tsx
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../components/ui/dialog';
import { getNodePresentation } from './catalog';
import { useEditorStore } from './store/editor-store-context';

export function DeleteNodeDialog() {
  const cancelDelete = useEditorStore((state) => state.cancelDelete);
  const confirmDelete = useEditorStore((state) => state.confirmDelete);
  const label = useEditorStore((state) => {
    const nodeId = state.ui.pendingDeleteNodeId;
    const node = nodeId && state.document.graph.nodes.find((item) => item.id === nodeId);
    return node ? (node.name ?? getNodePresentation(node.type).label) : null;
  });

  return (
    <Dialog
      open={label !== null}
      onOpenChange={(open) => {
        if (!open) cancelDelete();
      }}
    >
      <DialogContent>
        <DialogTitle>Delete {label}?</DialogTitle>
        <DialogDescription>Its connections are removed too. You can undo this.</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={cancelDelete}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirmDelete}>
            Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 5: Implement the header**

`editor-header.tsx`:

```tsx
import { ArrowLeft, CheckCircle, Plus, WarningCircle } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/button';
import { useEditorStore } from './store/editor-store-context';

export function EditorHeader({ name }: { name: string }) {
  const saveStatus = useEditorStore((state) => state.saveStatus);
  const paletteOpen = useEditorStore((state) => state.ui.palette.open);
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
      <h1 className="min-w-0 truncate text-sm font-semibold">{name}</h1>
      <div className="ml-auto flex items-center gap-3">
        {saveStatus === 'error' ? (
          <span role="alert" className="flex items-center gap-1 text-xs text-danger">
            <WarningCircle className="size-4" aria-hidden="true" />
            Couldn't save
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs text-label-secondary">
            <CheckCircle className="size-4 text-success" aria-hidden="true" />
            Saved
          </span>
        )}
        <Button
          size="sm"
          variant={paletteOpen ? 'secondary' : 'default'}
          aria-pressed={paletteOpen}
          onClick={() => (paletteOpen ? closePalette() : openPalette())}
        >
          <Plus className="size-4" aria-hidden="true" />
          Nodes
        </Button>
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Replace the page stub**

`editor-page.tsx`:

```tsx
import { Link, useParams } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { saveWorkflow, workflowQuery } from '../repository/queries';
import { useWorkflowRepository } from '../repository/repository-context';
import type { StoredWorkflow } from '../repository/stored-workflow';
import { WorkflowCanvas } from './canvas/workflow-canvas';
import { DeleteNodeDialog } from './delete-node-dialog';
import { NodeDetailsPanel } from './details/node-details-panel';
import { EditorHeader } from './editor-header';
import { NodePalette } from './palette/node-palette';
import type { EditorDeps } from './store/editor-store';
import { EditorStoreProvider, useEditorStore } from './store/editor-store-context';
import { useEditorShortcuts } from './store/editor-shortcuts';

export function EditorPage() {
  const { workflowId } = useParams({ from: '/workflows/$workflowId' });
  const repository = useWorkflowRepository();
  // The open editor owns the document; saves only write it back to the cache.
  const workflow = useQuery({ ...workflowQuery(repository, workflowId), staleTime: Infinity });

  if (workflow.isPending) {
    return <p className="px-6 py-8 text-sm text-label-secondary">Loading workflow…</p>;
  }
  if (workflow.isError) {
    return (
      <p role="alert" className="px-6 py-8 text-sm text-danger">
        Could not load the workflow: {workflow.error.message}
      </p>
    );
  }
  if (!workflow.data) {
    return (
      <main className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
        <h1 className="text-xl font-semibold">Workflow not found</h1>
        <p className="text-sm text-label-secondary">It may have been deleted, or the link is wrong.</p>
        <Link to="/workflows" className="text-sm font-semibold text-accent hover:underline">
          Back to workflows
        </Link>
      </main>
    );
  }
  return <WorkflowEditor key={workflow.data.id} workflow={workflow.data} />;
}

function WorkflowEditor({ workflow }: { workflow: StoredWorkflow }) {
  const repository = useWorkflowRepository();
  const queryClient = useQueryClient();
  const deps: EditorDeps = {
    save: async (snapshot) => {
      try {
        await saveWorkflow(repository, queryClient, snapshot);
      } catch (error) {
        toast.error("Couldn't save the workflow", {
          description: error instanceof Error ? error.message : undefined,
        });
        throw error;
      }
    },
  };

  return (
    <EditorStoreProvider initial={workflow} deps={deps}>
      <EditorWorkspace name={workflow.name} />
    </EditorStoreProvider>
  );
}

function EditorWorkspace({ name }: { name: string }) {
  useEditorShortcuts();
  const hasSelection = useEditorStore((state) => state.ui.selectedNodeId !== null);
  const paletteOpen = useEditorStore((state) => state.ui.palette.open);

  return (
    <div className="flex h-full flex-col">
      <EditorHeader name={name} />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <WorkflowCanvas />
        </div>
        {hasSelection ? <NodeDetailsPanel /> : paletteOpen ? <NodePalette /> : null}
      </div>
      <DeleteNodeDialog />
    </div>
  );
}
```

`EditorStoreProvider` reads `initial` and `deps` once, so the per-render `deps` object is never used after mount. `repository` and `queryClient` are stable for the app's lifetime.

- [ ] **Step 7: Run the tests to verify they pass**

Run: `pnpm test apps/web/src/features/workflows/editor/editor-page.test.tsx`
Expected: PASS, 4 tests. If the delete test can't find "Delete Merge", check that the canvas smoke test (Task 10) passes first. If it does, the node is rendered but outside the DOM queried by Testing Library, so use `findByRole(..., { hidden: true })` and record the finding in `apps/web/AGENTS.md`.

- [ ] **Step 8: Verify and commit**

Run: `pnpm --filter @wira/web typecheck && pnpm lint && pnpm test`
Expected: all pass.

```bash
git add apps/web/src
git commit -m "feat: add the workflow editor page"
```

---

### Task 12: Conventions, manual check and final verification

**Files:**

- Modify: `apps/web/AGENTS.md`

- [ ] **Step 1: Record the web conventions**

Replace the last bullet of `apps/web/AGENTS.md` ("React Flow and the graph editor arrive in M2.") with:

```markdown
- Styling: Tailwind 4 utilities mapped to theme tokens in `src/index.css`. Components never use raw colours; a client theme overrides the CSS variables in `:root`. UI primitives live in `src/components/ui/` (shadcn style on `radix-ui`) and are added only when used. Icons come from `@phosphor-icons/react` (ADR-0015).
- Workflows are stored behind `WorkflowRepository` (`features/workflows/repository/`); the only implementation until the API is wired is localStorage. Server data goes through TanStack Query; the open editor document lives in the editor store.
- Graph editor (`features/workflows/editor/`):
  - `document/` is pure TypeScript over `EditorDocument` (graph plus positions): node specs, connection rules, placement and `applyCommand`. No React, React Flow or Zustand imports. Put new graph rules here with unit tests.
  - `store/` holds one Zustand vanilla store per open workflow, provided through React context. Change the document only with `dispatch(command)`, `undo()` and `redo()`. React Flow is fully controlled by the store; never use `useNodesState` or `useEdgesState`.
  - Zustand selectors return stored values or primitives. A selector that builds a new object or array on every call re-renders forever.
  - React Flow's stylesheet is unlayered. Style the canvas in `canvas/canvas.css` through React Flow's `--xy-*` variables, and never pass `var()` to React Flow colour props, because they end up in SVG attributes.
- DOM tests use `// @vitest-environment happy-dom`. Call `mockReactFlow()` (`src/test/react-flow-mock.ts`) before rendering React Flow, and use `renderApp(path, repository)` (`src/test/render-app.tsx`) for page tests. Pointer drag and drop is checked by hand, not in happy-dom.
```

- [ ] **Step 2: Run the full checks**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all pass. Fix any failure before continuing.

- [ ] **Step 3: Manual browser check**

Run `pnpm dev` (Docker isn't needed for the editor; the badge shows "API unreachable" if the API is down) and open `http://127.0.0.1:5173`. Check each item and note anything that fails:

1. `/` redirects to `/workflows`, which shows the empty state.
2. Create a workflow named "Check". The editor opens with the Manual trigger, its "+" stub and the palette.
3. Click **Condition** in the palette. It attaches to the trigger. Two "+" stubs appear, labelled True and False.
4. Click the False "+", then **Delay**. The delay attaches below and right, with a "False" label on the edge.
5. Drag **Merge** from the palette onto empty canvas. It appears unconnected where it was dropped, snapped to the grid.
6. Drag **Delay** from the palette onto the True "+". It attaches there.
7. Drag the unconnected Merge onto the first Delay's "+". It snaps into place and connects.
8. Connect the second Delay's output to the Merge input. Merge accepts a second incoming edge. Try connecting a Delay output into the trigger, or into a node that already has an input. Both are refused.
9. Drag an edge's target end to another free input. It reconnects. Hover an edge and click its ✕ button. It is deleted.
10. Hover the Merge node, click the trash button, then confirm. The node and its edges are gone. The trigger has no trash button.
11. Undo and redo with the canvas buttons, ⌘Z / Ctrl+Z, and ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y. Typing in an input does not trigger them.
12. Pan and zoom, reload the page. The graph and viewport are the same. Go back to the list: the node count and "Last updated" changed.
13. Override `--accent` in the browser dev tools on `:root`. Buttons, node icons and the selected edge follow.

- [ ] **Step 4: Commit the conventions**

```bash
git add apps/web/AGENTS.md
git commit -m "docs: record web editor conventions"
```

After merge, update the M2 items in the Notion roadmap from the repository (AGENTS.md: Notion is updated from the repo).

---

## Self-review checklist (for the executor)

- Every task ends green: its own tests, `pnpm --filter @wira/web typecheck` and `pnpm lint`.
- No hex colours outside `src/index.css`. Search with `rg "#[0-9a-fA-F]{3,6}\b" apps/web/src --glob '!index.css'`.
- `rg "useNodesState|useEdgesState" apps/web/src` finds nothing.
- `rg "from '(react|@xyflow|zustand|@phosphor)" apps/web/src/features/workflows/editor/document` finds nothing.

