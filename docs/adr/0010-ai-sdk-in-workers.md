# ADR-0010: Vercel AI SDK in workers

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

All LLM calls go through the AI SDK, inside workers only.

## Consequences

Switching providers is configuration; structured output and usage data come built in. Add a LiteLLM proxy if clients need central keys and budgets.
