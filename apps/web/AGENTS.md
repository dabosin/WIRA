# apps/web

React + Vite SPA with TanStack Router (code-based routes in `src/router.tsx`) and TanStack Query.

- The dev server proxies `/api/*` to the API (address from the root `.env.local`), so the app calls relative `/api` paths and needs no CORS.
- Parse every API response with the matching schema from `@wira/contracts` (`src/api.ts`). Never define response types by hand.
- Run state comes from the API (our database), never from Hatchet (ADR-002).
- React Flow and the graph editor arrive in M2.
