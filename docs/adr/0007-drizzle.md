# ADR-0007: Drizzle

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

Drizzle ORM and drizzle-kit migrations.

## Alternatives considered

- **Prisma:** mature migrations; but untyped JSONB, analytics in raw SQL, no row-level security.
- **Kysely.**

## Consequences

Typed JSONB, analytics in the query builder, row-level security policies. Every generated migration gets reviewed, and migrations run in CI against a fresh database.
