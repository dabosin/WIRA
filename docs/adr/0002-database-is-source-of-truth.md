# ADR-0002: Our database is the source of truth

- **Status:** Accepted
- **Date:** 2026-10-03

## Context

Orchestrator portability was estimated at 3–7 days, but engines differ in their semantics: signals, replay, cancellation, versioning.

## Decision

Workflows, immutable version snapshots, runs, steps, events and approvals live in our Postgres. The orchestrator holds no data we can't rebuild, and the UI never queries the orchestrator.

## Consequences

Switching engines means rewriting the interpreter adapter, without migrating any data. We write step and event records ourselves, which is a little more work.
