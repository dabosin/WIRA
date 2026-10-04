# ADR-0008: Better Auth behind a Principal type

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

Better Auth (MIT-licensed, inside the API, data in Postgres). Everything after the auth layer uses `Principal { userId, workspaceId, roles }` only.

## Consequences

Free and self-hosted; single sign-on and organisations come later as plugins. Swapping to Zitadel, Keycloak or WorkOS only changes the code that creates the `Principal`.
