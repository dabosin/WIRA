# ADR-0017: Parameter forms are generated from the node's JSON Schema

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

M2 needs a way to configure every node in the editor. Node parameters are already Zod schemas in `packages/contracts` (ADR-0016 versions them per node type). Writing one React form per node means each new node costs a definition, an implementation, a test and a form, and a client-specific node costs a form that only they can write.

## Decision

- One generic form renderer in `apps/web` turns a node's parameter schema into inputs. It reads the JSON Schema that Zod produces (`z.toJSONSchema` with `io: 'input'`), through a small field model in `packages/core` (`describeParameters`, `fieldsOf`). The same model drives `invalid_pointer` validation.
- Presentation hints are `.meta()` keys on the Zod schema: `title`, `description`, `widget` (`'pointer'` or `'json'`), `default`, `optionLabels`. They are optional and do not change parsing; schemas without hints still get a form.
- Defaults live in `.meta({ default })`, never `.default()`, so a parameter stays required to the validator and a missing value is reported (`missing_parameter`) instead of silently filled in.
- Fields the renderer does not understand fall back to a raw JSON editor, so a new node is never unusable.
- Node forms edit a local draft and commit once, with an explicit Apply (one `renameNode` and one `updateParameters`). Typing never writes to the store, so validation, undo history and the draft autosave run once per Apply, not once per keystroke. An unapplied draft is discarded on node switch, close, undo and redo.
- Problems are shown in the editor with a severity: `unreachable` and `missing_parameter` are warnings, everything else is an error. The server rejects every issue at publish and at test run.

## Alternatives considered

- **A React form per node:** best control of each form, but every node and every client node needs UI code.
- **Hand-written UI schema beside the Zod schema (react-jsonschema-form style):** a second source of truth that drifts from the validator.
- **Zod `.default()` for defaults:** the form would look filled in while the stored graph is not; a missing value would never be reported.
- **Radix Select for enums:** nicer styling, but it cannot be exercised in the DOM test environment; native selects are used.
- **Commit on every change:** simplest, but each keystroke would be a store commit with a whole-graph validation, a history entry and an autosave request, which is too chatty once the API is remote.

## Consequences

- A new node needs a definition with hints, an implementation and a test; no web code.
- Layout and wording of a form can only be changed through hints; a node that needs a bespoke editor needs a new `widget` value in the renderer.
- `widget` hints are part of the contracts package's public surface; renaming one is a breaking change for client definitions.
- JSON Schema output of Zod is an input to the editor, so a Zod upgrade needs the field-model tests to pass before it lands.
- The editor autosaves the whole draft graph with a trailing debounce (1 s, at most 5 s from the first unsaved change); `flush()` sends at once and is called by Publish, Run and when the editor closes.
