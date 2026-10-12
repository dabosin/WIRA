# ADR-0016: Test runs of drafts; layout stored beside the graph

- **Status:** Accepted
- **Date:** 2026-10-12

## Context

The editor autosaves every change to the draft. Users need to run what they are editing before they publish it, but the interpreter (ADR-0003) runs an immutable version snapshot, and every run references a version row. The editor also needs node positions on the server. Positions do not affect execution, and the graph is the versioned format the interpreter receives.

## Decision

- A test run freezes the current draft into a `workflow_versions` row with `kind = 'test'`. Test rows have no version number and no `published_at`, and never move `workflows.latest_version`. The newest test row is reused while its graph equals the draft graph. Runs keep referencing a version row. Production triggers (from M3) only run `kind = 'published'` versions.
- Node positions are a `WorkflowLayout` stored next to the graph: `workflows.draft_layout` and `workflow_versions.layout`. `WorkflowGraph`, its `formatVersion` and the interpreter input do not carry positions. Changes that only move nodes are saved with a layout patch that merges positions; structural changes replace the draft with a revision check.

## Alternatives considered

- **Graph stored on the run row:** two places a run's graph can come from; every reader handles both.
- **A version row on every autosave (n8n 2.0):** many rows that are never run.
- **Positions on each node:** moving a node would count as an unpublished change and would be sent to Hatchet with every run.
- **Per-node save endpoints:** commands that touch several objects (delete a node and its edges) cannot be saved atomically.

## Consequences

- Queries over `workflow_versions` must say which `kind` they want; `version` and `published_at` are nullable, guarded by a check constraint.
- Test snapshots accumulate; the M3 retention work must prune them with their runs.
- Layout can grow (viewport, notes) without touching the engine format.
- Graphs without positions (imports, API clients, rows from before this change) are valid; the editor lays them out.
