# ADR-0013: Approval through an in-app inbox plus Telegram

- **Status:** Accepted
- **Date:** 2026-10-04

## Decision

The inbox is the system of record; a Telegram bot sends notifications with Approve/Reject buttons.

## Consequences

Requires a Telegram webhook endpoint (or polling) and a way to map callbacks to approvals securely.
