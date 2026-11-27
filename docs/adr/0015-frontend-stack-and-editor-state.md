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
