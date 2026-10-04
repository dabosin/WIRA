# ADR-0011: Claim-check pattern with S3-compatible storage

- **Status:** Accepted
- **Date:** 2026-10-03

## Decision

Payloads above a size threshold, and all files, go to S3-compatible storage. Steps pass `s3://` references.

## Consequences

No out-of-memory errors or queue bloat. Workers need storage credentials; retention must cover objects as well as rows.
