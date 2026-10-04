# ADR-0009: Connections module, API keys and tokens only in v0

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

Workspace-owned credentials with envelope encryption, decrypted only in workers. No OAuth in v0.

## Consequences

Telegram works in v0. Gmail and other OAuth services wait for Arctic or Nango. Gmail scopes need an Internal Google Workspace app or Google verification.
