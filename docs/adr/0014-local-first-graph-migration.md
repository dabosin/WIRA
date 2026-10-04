# ADR-0014: Local first without auth; graph migration before the lead pipeline

- **Status:** Accepted
- **Date:** 2026-10-04

## Context

The early milestones are for my own use on my machine. A working graph editor already exists from a previous project and only needs partial rewriting.

## Decision

M0–M4 run locally with no auth. Services bind to `localhost`, and every request resolves to a fixed local owner `Principal` with one workspace. Better Auth (ADR-0008) moves to M5. A dedicated milestone (M2) migrates the existing graph editor onto WIRA's contracts before the lead pipeline (M3).

## Consequences

Faster early progress, and the editor and run viewer arrive earlier. Workspace scoping and the `Principal` boundary are still enforced from day one, so adding auth stays local to the code that creates the `Principal`.

**Rule:** never expose the stack beyond `localhost`, and never load real client data, before M5.
