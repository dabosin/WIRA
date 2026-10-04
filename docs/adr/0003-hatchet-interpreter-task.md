# ADR-0003: Hatchet with an interpreter task

- **Status:** Accepted
- **Date:** 2026-10-03

## Context

Workflows are user-defined graphs created at runtime, and we need durable retries, waits and schedules.

## Decision

Hatchet, because it is simpler to operate (Postgres only) and built around task graphs. One generic interpreter task reads a version snapshot and spawns a child task per node. Workflows aren't registered with Hatchet one by one.

## Alternatives considered

- **Temporal:** more mature, heavier to run.
- **Our own engine on a Postgres queue:** rejected.

## Consequences

Lighter operations and on-prem deployments. Hatchet is the younger project, so verify its APIs early. Moving to Temporal stays feasible.
