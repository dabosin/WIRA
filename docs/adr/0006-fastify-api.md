# ADR-0006: Fastify instead of NestJS

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

Fastify with Zod schemas from `packages/contracts`, feature-module folders, and an explicit composition root.

## Alternatives considered

- **NestJS on the Fastify adapter:** conventions, dependency injection, guards; but decorator build setup, duplicated DTOs, boilerplate.

## Consequences

Less magic and one schema source. Conventions have to be documented and enforced by us. Revisit if client teams inherit the code.
