# apps/worker

Worker process. From M1 it hosts the Hatchet interpreter task and node implementations. Node rules: `.cursor/rules/worker-nodes.mdc`.

- `src/config.ts` validates the worker's environment at startup. `HATCHET_CLIENT_TOKEN` and `DATABASE_URL` are required.
- `src/hatchet/` is the only place that imports the Hatchet SDK.
- Node implementations live in `src/nodes/`; follow `.cursor/rules/worker-nodes.mdc`.
- `src/storage/s3-client.ts` builds the S3 client for any S3-compatible endpoint (path-style URLs, checksums only when required). Use it for claim-check storage; never hardcode endpoints or buckets.
- `src/storage/s3.int.test.ts` checks the local S3 server (upload, download, presigned URL, multipart). Run it with `pnpm test:integration` after `docker compose up -d`.
- Only the worker calls LLMs and decrypts connection credentials.
