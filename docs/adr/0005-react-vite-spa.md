# ADR-0005: React + Vite single-page app instead of Next.js

- **Status:** Accepted
- **Date:** 2026-10-04

## Context

An internal tool behind a login, highly interactive (React Flow), and needing a public API for webhooks and integrations.

## Decision

Vite with TanStack Router and Query. Fastify serves the static build when we want a single container.

## Alternatives considered

- **Next.js with server actions:** server rendering isn't needed, and it would blur the boundary with the separate API.

## Consequences

No server rendering, which isn't needed. Next.js wouldn't hide client code anyway. Code protection comes from the deployment model and licensing.
