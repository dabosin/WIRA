# ADR-0001: Contractor skeleton first; no single-tenant assumptions

- **Status:** Accepted
- **Date:** 2026-10-03

## Context

Three goals compete: a reusable base for client contracts, running my own business automations, and learning. Clients may need per-client instances, deployment on their own infrastructure, or hybrid setups.

## Decision

Optimise for a reusable, white-label skeleton. Run a single instance for myself now, but put a `workspace_id` on every record, ship containers configured through environment variables, and avoid hardcoded hosts and providers.

## Consequences

Deployability and clean boundaries come before feature breadth. Multi-tenant isolation, roles and billing are deferred until discovery shows they're needed.
