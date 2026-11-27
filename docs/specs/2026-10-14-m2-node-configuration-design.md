# M2: Configure nodes in the editor — design

- **Date:** 2026-10-14
- **Milestone:** M2 Frontend graph migration (local, no auth)
- **Status:** Approved

## Goal

Every node is configured in the editor. The palette, connection rules and parameter forms come from the node definitions in `packages/contracts`, and the editor shows the same validation the API applies at publish, on the canvas and in a problems list.

**Done when:** with `docker compose up -d` and `pnpm dev`, the workflow `trigger → Condition → (true: Delay 2s) / (false: Transform) → Merge` is built, configured and published from the UI alone, and its test run succeeds. While building, unfilled parameters show as warnings and wrong values as errors; clicking a parameter problem opens that node's form at the field. `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass.

## Scope

Stage 3 of M2 on the roadmap (called 2b in `2026-10-13-m2-control-flow-nodes-design.md`):

- Node palette driven by node definitions.
- Parameter forms generated from node parameter schemas.
- Connection rules derived from node definitions.
- Validation feedback on the canvas, including the decision on unconnected nodes.
- The publish-time pointer check deferred by the control-flow spec (`invalid_pointer`).

## Non-goals

- Expressions or templates inside fields, and autocomplete from upstream output schemas (M4).
- Reordering array items; drag handles in forms.
- Run state on the canvas (stage 4).
- Loosening what the API accepts: publish and test runs still reject every issue `validateGraph` reports. The only new rejection is `invalid_pointer`; `missing_parameter` splits today's `invalid_parameters` and rejects the same graphs.
- New node types or new node versions. All five definitions stay version 1.

## Decisions taken while designing

| Question | Decision |
| --- | --- |
| Nodes not connected to the trigger | A warning in the editor; publish and test runs keep rejecting them (`unreachable`). The engine is unchanged. |
| Unfilled required parameters | A warning in the editor; publish and test runs reject them. Wrong values (a Delay of 0, of 8 days) are errors in the editor too. |
| How forms are generated | A generic renderer over JSON Schema derived from the Zod parameter schemas, with `.meta()` hints. No per-node React forms. |
| Defaults | `.meta({ default })`, read by the editor when it adds a node. Not `.default()`: snapshots keep explicit values, and parsing is unchanged. |

## Related ADRs

- **ADR-0015** (frontend stack, editor state): unchanged. Validation issues are derived in the editor store; forms dispatch commands.
- **ADR-0002** (database is source of truth): unaffected.
- **New ADR-0017** (parameter forms from JSON Schema with `.meta()` hints): records that node parameter schemas are the single source for forms, that hints live in `.meta()` (`title`, `description`, `widget`, `default`), that defaults are editor-only, and that the field model lives in `packages/core`. It constrains how every future node definition is written.

No persisted format changes: `.meta()` does not change parsing, and `WorkflowGraph` stays `formatVersion: 1`.

## Design

### 1. Contracts (`packages/contracts`)

**`NodeDefinition` gains `description: string`**, the one-line text shown in the palette:

| Node | `description` |
| --- | --- |
| Manual trigger | Start the workflow by hand |
| Transform | Pick values from earlier steps into new fields |
| Condition | Branch on a true or false check |
| Merge | Join several branches into one path |
| Delay | Pause before the next step |

**Form hints through `.meta()`.** Any parameter schema may carry:

```typescript
interface ParameterMeta {
  title?: string;        // field label; defaults to the humanized key
  description?: string;  // help text under the field
  widget?: 'pointer' | 'json';
  default?: JsonValue;   // seeded by the editor into new nodes; ignored by parsing
  optionLabels?: Record<string, string>; // enum option labels, when humanizing reads badly
}
```

`z.toJSONSchema` copies these keys onto the field's JSON Schema (checked with Zod 4.6.5). `json.ts` gains `export const JsonValue = z.json()` and its type, so these types are not written by hand.

**`JsonPointer`** (`nodes/pointer.ts`): `z.string().startsWith('/').meta({ widget: 'pointer' })`. Condition and Transform use it instead of their local pointer schemas.

**Hints per node:**

- Condition: `combinator` `{ title: 'Match', default: 'all', optionLabels: { all: 'All rules', any: 'Any rule' } }`; `rules` `{ title: 'Rules' }`; rule `pointer` `{ title: 'Field' }`; `operator` `{ title: 'Operator' }`; `value` `{ title: 'Value', widget: 'json' }`.
- Delay: `amount` `{ title: 'Amount' }`; `unit` `{ title: 'Unit', default: 'seconds' }`.
- Transform: `fields` `{ title: 'Fields', description: 'Output key and the value it takes' }`; values are `JsonPointer`.

Enum option labels are humanized (`notEquals` → "Not equals", `greaterThan` → "Greater than") unless `optionLabels` names them (Condition's combinator: `{ all: 'All rules', any: 'Any rule' }`).

**`parameterJsonSchema(definition)`** (`nodes/definition.ts`): `z.toJSONSchema(definition.parameters, { io: 'input', unrepresentable: 'any' })`, memoized per definition. The web app and core never call `z.toJSONSchema` themselves.

**`GraphIssue` gains `path?: (string | number)[]`**, the location of a parameter problem inside `node.parameters`.

### 2. Core (`packages/core`)

**Field model** (`parameters/fields.ts`), pure, no Zod import (it reads plain JSON Schema):

```typescript
type FieldBase = { title?: string; description?: string; default?: JsonValue };
type Property = { key: string; required: boolean; field: ParameterField };
export type ParameterField = FieldBase & (
  | { kind: 'object'; properties: Property[] }
  | { kind: 'string'; minLength?: number }
  | { kind: 'number' | 'integer'; minimum?: number; exclusiveMinimum?: number; maximum?: number }
  | { kind: 'boolean' }
  | { kind: 'enum'; options: { value: string; label: string }[] }
  | { kind: 'pointer' }
  | { kind: 'json' }
  | { kind: 'array'; item: ParameterField; minItems?: number }
  | { kind: 'map'; value: ParameterField }
  | { kind: 'union'; discriminator: string; options: { value: string; label: string }[];
      variants: { values: string[]; properties: Property[] }[] } // properties exclude the discriminator
  | { kind: 'unsupported'; schema: unknown }
);
export function describeParameters(schema: JsonSchema): ParameterField;
export function initialParameters(field: ParameterField): JsonObject;
export function initialValue(field: ParameterField): JsonValue | undefined;
```

Mapping rules:

- `widget: 'pointer'` → `pointer`; `widget: 'json'` → `json` (checked before `type`, so the recursive `$ref` behind `z.json()` is never walked).
- `type: 'object'` with `properties` → `object`; with `additionalProperties` and no `properties` → `map`.
- A string with `enum` → `enum`.
- `oneOf` whose members are all objects sharing one property that is an enum in every member, with no value in two members → `union` on that property. Anything else in `oneOf`/`anyOf` → `unsupported`.
- `$ref` into `$defs` is resolved once per path; a cycle → `unsupported`.
- Unknown shapes → `unsupported`.

`initialParameters` seeds an object from `default`s: properties with a default get it; required arrays get `[]`; required maps get `{}`; required nested objects recurse; everything else is left out. Condition starts as `{ combinator: 'all', rules: [] }`, Delay as `{ unit: 'seconds' }`, Transform as `{ fields: {} }`. `initialValue` seeds one new array item or map value: objects get `initialParameters`, unions `{}`, arrays `[]`, maps `{}`, a pointer `undefined` (left unset), anything else its `default` or `undefined`.

**`collectPointers(field, parameters): { path; pointer }[]`** walks the field model alongside the values (array items, map values, the matching union variant) and returns every pointer string with its path.

**`validateGraph` changes** (`engine/validate.ts`):

- Parameter problems are reported per Zod issue, each with `path`, instead of one issue per node:
  - `missing_parameter` when the value at the issue's path is absent (`undefined`), or the issue is `too_small` on an empty array. Message: `Required` for absent values, `Add at least one` for empty lists.
  - `invalid_parameters` otherwise, with Zod's message.
- `invalid_pointer` (new): for every pointer from `collectPointers` whose first segment is not the id of an ancestor of the node (any transitively upstream node, since inputs include every ancestor). Carries `nodeId` and `path`. Checked only for nodes whose parameters parsed.
- Everything else is unchanged; `unreachable` stays an error.

The API rejects any issue, so `missing_parameter` and `invalid_pointer` block publish and test runs like every other code. The API's 422 body carries the new `path`.

### 3. Editor model (`apps/web/.../editor/model/`)

**Connection rules from definitions** (`node-specs.ts`): `getNodeSpec(type, typeVersion)` finds the definition in `nodeDefinitions` and maps it:

| `NodeSpec` | From the definition |
| --- | --- |
| `inputs` | `0` when `incoming` is `'none'`, else `1` |
| `acceptsManyIncoming` | `incoming === 'many'` |
| `outputs` | `outgoing` |
| `deletable` | `kind !== 'trigger'` |

Unknown types keep `UNKNOWN_NODE_SPEC`. Callers (`canConnect`, `openOutputs`, `deleteNode`, `WorkflowNode`) pass `typeVersion`; their logic does not change. `latestDefinition(type)` returns the highest version of a type.

**Palette entries** (`catalog.ts`): `paletteEntries()` lists the latest version of each definition whose `kind` is not `trigger`, with `label = displayName` and `description` from the definition. The catalog only adds an icon and a group per type:

| Group | Types | Icons |
| --- | --- | --- |
| Flow | condition, merge, delay | GitBranch, GitMerge, Clock |
| Data | transform | ArrowsLeftRight |
| Other | anything not listed | Cube |

`PALETTE_NODE_TYPES` is removed. `getNodePresentation` takes its label and description from the definition when there is one.

**Commands** (`commands.ts`):

- `addNode` uses `latestDefinition(nodeType).version` and `initialParameters(describeParameters(parameterJsonSchema(definition)))`. Unknown types keep `typeVersion: 1` and `{}`.
- `updateParameters { nodeId; parameters }` replaces the node's parameters. Rejected (same document) for an unknown node or deep-equal parameters.
- `renameNode { nodeId; name }` trims; an empty name removes `name`. Rejected for an unknown node or no change.

**Issues** (`issues.ts`):

```typescript
export type IssueSeverity = 'error' | 'warning';
export interface EditorIssue extends GraphIssue { severity: IssueSeverity; text: string }
export function editorIssues(document: EditorDocument): EditorIssue[];
```

- Severity: `unreachable` and `missing_parameter` are warnings; every other code is an error.
- `text` is written for people, with node names (or type labels) and field titles instead of ids. Field titles come from the field model along the issue's path; array items read "Rule 1" (the singular of the array title, falling back to "Item 1").

| Code | Text |
| --- | --- |
| `missing_parameter` | `Delay › Amount is required` / `Condition › Rules: add at least one` |
| `invalid_parameters` | `Delay › Amount: Too small: expected number to be >0` (Zod's message after the field path) |
| `invalid_pointer` | `Condition › Rule 1 › Field points at a node that is not upstream` |
| `unreachable` | `Transform is not connected to the trigger` |
| `trigger_count` | `The workflow needs exactly one trigger` |
| `too_many_inputs` | `Delay accepts one incoming connection` |
| `invalid_handle` | `A connection leaves Condition from an output it does not have` |
| `delay_too_long` | `Delays on one path add up to more than 7 days` |
| `unknown_node` | `Unknown node type http-request@1` |
| other | the core message |

- Order: errors before warnings, then by node position (top to bottom, left to right), graph-level issues first.
- `isParameterIssue(issue)`: `missing_parameter`, `invalid_parameters` or `invalid_pointer`.

### 4. Editor store (`store/`)

- **Issues are derived on commit.** `commit` computes `issues = editorIssues(next.document)` next to `buildView`, and stores them. The initial state computes them once. Selectors read `state.issues` or primitives derived from it (counts), never build arrays.
- **View data.** `buildView` receives the issues: workflow nodes get `data.issueLevel: 'error' | 'warning'` (the worst of the node's issues) and `data.issueCount`; edges with an issue get `data.invalid: true`.
- **One history entry per command.** There is no undo grouping: node forms commit once, on Apply (section 5), so every accepted command is one history entry and one autosave request (debounced, section 8).
- **Focusing a node.** `focusNode(nodeId, options: { select: boolean; field?: (string | number)[] })` sets `ui.focus = { nodeId, mode: 'center', nonce }` (a new nonce each call, so clicking the same item twice re-centres), and when `select` is true selects the node and sets `ui.focusField = { nodeId, path }`. `ui.focusNodeId` is replaced by `ui.focus`: the existing focus after `addNode` becomes `mode: 'reveal'` (pan only when off-screen, as today), and the canvas's `FocusNewNode` handles both modes (`setCenter` for `center`). `clearFocus` and `clearFocusField` reset them.
- **Problems list state.** `ui.problemsOpen: boolean`, with `openProblems()` and `setProblemsOpen(open)`.

### 5. Parameter forms (`editor/details/`)

**Save model: edit locally, apply explicitly.** A node form never writes to the store while the user types. The panel holds a local draft of the node's name and parameters, and **Apply** commits it: one `renameNode` (when the name changed) and one `updateParameters` (when the parameters changed), so one validation run, one canvas update and one autosave trigger per Apply. This matches Make's module dialog (OK commits to the scenario, Save persists); n8n and Zapier autosave the whole workflow in the background, which the debounced autosaver (section 8) covers. The panel is a `<form>`, so Enter in a single-line input applies.

- **Footer.** Apply (primary, disabled while the draft equals the applied node, or while a widget holds text it cannot write) and Revert (resets the draft to the applied node). A small "Unapplied changes" note shows while the draft differs.
- **Discarding.** Selecting another node, closing the panel and undo or redo discard an unapplied draft without asking. The panel is keyed by node id and `historyEpoch`, so the draft starts again from the document.
- **What the draft shows.** Field errors inside the form come from `editorIssues` run on a hypothetical document with the draft applied (memoized, local, no network), so the user sees problems before applying. The canvas badges, borders, node-level problem list in the panel and the problems popover show applied state only.
- **A widget that cannot write.** An unparseable number or JSON subtree, or a duplicate map key, keeps its text locally and shows its inline message. Such a widget registers itself as blocking, which disables Apply, so a half-typed value is never applied silently.
- **Name and parameters together.** When both changed, Apply makes two history entries (rename, then parameters).

**Panel layout** (`node-details-panel.tsx`), top to bottom: header (icon, name, close); **Name** input (placeholder: the type label; part of the draft); description; problems for this node that have no field (for example the Delay refinement, `unreachable`), from applied state; the parameter form, or "No settings" when the schema has no properties (Merge, Manual trigger); the Apply and Revert footer; Type and ID in small text.

A node whose definition is unknown shows "This node type isn't available, so its parameters can't be edited" and the parameters as read-only JSON, with no footer.

**Renderer** (`details/parameters/`): `ParameterForm({ node, definition })` renders `describeParameters(parameterJsonSchema(definition))` against the draft parameters. Every change builds new draft parameters with an immutable set-at-path (or unset, which deletes the key). One component per field kind:

| Kind | Widget |
| --- | --- |
| `string` | text input |
| `number`, `integer` | text input with `inputMode="decimal"`; keeps the typed text locally and writes to the draft only when it parses (integers must be whole); an empty input unsets the key; unparseable text shows "Enter a number" and blocks Apply |
| `boolean` | checkbox |
| `enum` | select with the option labels |
| `object` | its properties in order, each labelled |
| `array` | one bordered sub-form per item with a remove button; an "Add" button appends `initialValue(item)` (a union item starts as `{}`, so its first issue asks for the discriminator) |
| `map` | rows of key input and value widget, plus "Add field", which adds a row with an empty key held locally until a key is typed; renaming a key keeps the row's position; an empty or duplicate key shows an inline error, is not written to the draft until fixed, and a duplicate blocks Apply |
| `union` | the discriminator as one select listing every variant's values; changing it keeps properties present in both variants (the pointer survives `equals` → `exists`), drops the rest, seeds defaults of the new variant, then renders that variant's other properties |
| `pointer` | node select plus path input (below) |
| `json` | text input; valid JSON is stored parsed (`18`, `true`, `null`, `"18"`, `[1]`, `{"a":1}`), anything else as a string; a small tag after the input says how it was read: number, text, true/false, empty (null), list, object |
| `unsupported` | textarea with the subtree as JSON; writes to the draft when it parses |

**Pointer widget.** A select lists the node's ancestors, labelled by name or type label (the trigger reads "Manual trigger"), ordered by position. A path input takes `body/email`. The stored value is `/<nodeId>` plus `/<path>` when the path is not empty; the path is split on `/` and each segment escaped (`~` → `~0`); typed slashes always mean nesting. A stored pointer whose node is not an ancestor shows a "Missing node" option selected (and the `invalid_pointer` error). With no ancestors the select is disabled with the hint "Connect this node first". Changing the node keeps the path.

**Field errors.** Each widget shows the issues of the draft whose `path` equals its own path, under the field: warnings in the warning colour, errors in the danger colour. Errors are always shown.

**Focusing a field.** Every widget's input carries `data-field-path` (the path joined with `.`). When `ui.focusField` matches the open node, the panel scrolls that element into view, focuses it (for a select, its trigger) and calls `clearFocusField`. When the path points into a union variant or array item that does not exist (for example `rules` itself), the nearest rendered ancestor is focused.

### 6. Validation on the canvas

- **Nodes.** `--node-border` becomes `var(--danger)` for `issueLevel: 'error'` and `var(--warning)` for `'warning'` (CSS classes in `canvas/canvas.css`, never colour props). A badge at the node's top-left corner shows a warning icon and `issueCount`, with `aria-label` such as "2 problems".
- **Edges.** `data.invalid` draws the edge with `--xy-edge-stroke` set to the danger colour through a class.
- **Highlight.** A node focused from the problems list pulses its ring once (CSS animation, about 1 s), driven by the focus nonce.
- **Theme.** `--warning` (amber, `#f59e0b`) and `--color-warning` are added next to `--danger` in `src/index.css`.

### 7. Problems list

- **Trigger.** An icon button in the editor header, left of Publish: a `WarningCircle` icon with the error count in the danger colour and the warning count in the warning colour; with no issues, a `CheckCircle` in the success colour and `aria-label="No problems"`. It toggles `ui.problemsOpen`.
- **List.** A popover (new `popover` primitive on `radix-ui`) anchored to the button, titled "Problems", listing `state.issues` in order: icon by severity, the issue `text`, and for warnings the note "Blocks publishing". Empty state: "No problems".
- **Clicking an item** closes the popover and:
  - for a parameter issue: `focusNode(nodeId, { select: true, field: issue.path })`, which centres the node, opens its details panel and focuses the field;
  - for another node issue: `focusNode(nodeId, { select: false })`, which centres and highlights the node without opening the panel;
  - for an edge issue: focuses the edge's source node the same way;
  - graph-level issues (no node, no edge) are not clickable.
- **Failed publish or run.** On `InvalidGraphApiError`, the toast keeps its title, its lines use the editor's issue texts for issues the editor knows (falling back to the server message), and the store's `openProblems()` opens the list. Publish and Run stay enabled; the server remains the authority.

### 8. Autosave debounce (`repository/draft-autosaver.ts`)

The API will be remote, so a request per applied edit is too chatty. `DraftAutosaver.save` stores the newest document and arms a trailing timer (`debounceMs`, default 1000) capped by `maxWaitMs` (default 5000) from the first unsaved change; the request goes out when the timer fires. While a request is in flight, newer documents wait for it and then for the debounce again. `flush()` cancels the timer and sends at once, so Publish, Run and leaving the page keep their guarantee. `hasUnsavedChanges()` stays true from the first `save` until the server confirms, and the status reads `saving` during the wait. A document equal to the confirmed one (after an undo) cancels the timer and settles as `saved`. Conflict and error handling are unchanged.

## Error handling

| Situation | Result |
| --- | --- |
| A schema shape the field model does not understand | That subtree renders as a JSON textarea; the rest of the form works |
| Node type unknown to this build | Read-only parameters; `unknown_node` error |
| Number or JSON text that does not parse | Kept locally, inline message, Apply disabled |
| Unapplied draft when the node is deselected, the panel closes, or undo or redo runs | Discarded without asking |
| Upstream node deleted or disconnected | Pointer shows "Missing node"; `invalid_pointer` error; publish rejected |
| Edits applied while a save is in flight | The autosaver sends the newest document after the current request and the debounce (section 8) |
| Field path from an issue no longer rendered | The nearest rendered ancestor is focused |

## Testing

- **Contracts:** every definition has a `description`; `parameterJsonSchema` carries `widget`, `title`, `default` and `optionLabels` for Condition, Delay and Transform; `.meta()` defaults do not change parsing (`DelayParameters.safeParse({ amount: 1 })` still fails); `JsonPointer` rejects strings without a leading slash.
- **Core, field model:** `describeParameters` for all five definitions (exact trees); union detection, including rejection when discriminator values overlap or a member is not an object; maps; `$ref` resolution and cycles; `unsupported` fallback; `initialParameters` for each definition.
- **Core, `collectPointers`:** pointers inside array items, map values and the matching union variant, with paths.
- **Core, `validateGraph`:** `missing_parameter` with path for an absent key, an absent discriminator and an empty `rules`; `invalid_parameters` for a wrong value, with Zod's message; `invalid_pointer` for a sibling branch, a downstream node and a missing node, none for the trigger or an indirect ancestor; existing tests updated to per-issue reporting.
- **Web model:** `getNodeSpec` from definitions and the unknown fallback; `paletteEntries` and groups; `addNode` version and seeded parameters; `updateParameters` and `renameNode` including rejections; `editorIssues` severity, texts and order; `isParameterIssue`.
- **Web store:** issues and view data recomputed on commit, undo and redo; one history entry and one save request per command; `focusNode` with and without `select`; nonce changes on repeat.
- **Autosaver:** a burst of saves sends one request with the newest document; `maxWaitMs` caps the wait; `flush()` sends at once; a save during a request waits for it and the debounce; a document equal to the confirmed one cancels the timer.
- **Web DOM (happy-dom):** Apply, Revert and Enter apply the draft once; nothing reaches the store before Apply; switching node discards the draft; a blocking widget disables Apply; Delay form (number parsing, unit select, refinement error at the top); Transform map rows (add, rename, duplicate key); Condition (add rule, operator switch keeps the pointer and removes `value`, JSON value tag); pointer select lists only ancestors and shows "Missing node"; the problems button counts, the list opens, clicking a parameter issue opens the panel and focuses the field, clicking `unreachable` does not open the panel; a failed publish opens the list; the palette shows Transform.
- **API:** the invalid-graph test asserts `missing_parameter` with `path` in the 422 body.
- **Manual check:** the "done when" workflow built in the browser; on the way, check the warning and error borders, the problems list, and clicking an issue on a node outside the viewport.

## Docs

- New `docs/adr/0017-parameter-forms-from-json-schema.md` and its row in `docs/adr/README.md`.
- `apps/web/AGENTS.md`: parameter forms come from `describeParameters`, never per-node components; issues are derived in the store on commit; severity rules live in `model/issues.ts`.
- `.cursor/rules/worker-nodes.mdc` and `.cursor/rules/shared-contracts.mdc`: a definition has a `description`; parameter fields use `.meta()` for `title`, `description`, `widget`, `default` and `optionLabels`; pointers use `JsonPointer`; defaults never use `.default()`.
- Notion roadmap, after merge and your confirmation: mark stage 3 done and record the unconnected-nodes decision.

## Changes made while planning

1. **Selects are native `<select>` elements** styled with tokens (`components/ui/select.tsx`), not Radix Select. Radix Select cannot be exercised in happy-dom, every select here has at most seven options, and there is no `checkbox`, `label` or `textarea` primitive beyond a plain styled textarea.
2. **The field model drops numeric constraints** (`minLength`, `minimum`, ...). Zod validates them; the renderer never reads them. `minItems` is kept.
3. **`invalid_pointer` is not reported for nodes the trigger cannot reach.** `unreachable` already explains them, and it avoids a second red error on a node the user has not connected yet.
4. **Local drafts reset on undo and redo.** The store has `historyEpoch`, incremented by `undo` and `redo`; the details panel keys the name field and the parameter form by it, so the local draft never needs to sync from outside.
5. **`ui.pulse`** (`{ nodeId, nonce }`) drives the one-off highlight. `ui.focus` is cleared after the canvas has moved, so it cannot drive the pulse.
6. **Map rows are held in local state** until a key is valid and unique; a row's value is written to the document when the value widget changes. Rows without a value are not stored.
7. **A failed publish or run opens the problems list** (no extra toast action).
8. **Explicit Apply, no undo grouping, debounced autosave (2026-10-15).** The spec section 5 "Save model" and section 8 were added during implementation; `updateParameters` has no `field` property; there is no per-field undo grouping.
