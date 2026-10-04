# ADR-0004: pnpm monorepo

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

A pnpm monorepo with `apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/core` and `packages/db`.

## Consequences

Shared types with no code generation; each app deploys separately. Requires discipline about which packages may import which.
