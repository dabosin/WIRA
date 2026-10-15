# M2: Configure nodes in the editor — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build, configure and publish `trigger → Condition → (true: Delay / false: Transform) → Merge` from the editor alone, with a definition-driven palette, generated parameter forms, and warnings and errors on the canvas and in a problems list.

**Architecture:** Node definitions in `packages/contracts` carry `description` and `.meta()` hints; `packages/core` turns each parameter schema's JSON Schema into a small field model (used by the forms and by the new `invalid_pointer` check) and reports one issue per Zod problem with a path. The editor store derives issues on every commit and feeds the canvas, a problems popover and a generic form renderer in the details panel.

**Tech Stack:** Zod 4.6.5 (`z.toJSONSchema`, `.meta()`), TypeScript, React 19, Zustand vanilla stores, `@xyflow/react` 12, Tailwind 4 on theme tokens, `radix-ui` (Popover), Vitest (+ happy-dom for DOM tests).

Spec: `docs/specs/2026-10-14-m2-node-configuration-design.md`. Read it first; this plan only adds file paths, code and commands.

## Global Constraints

- Defaults use `.meta({ default })`, never `.default()`. Parsing must not change: `DelayParameters.safeParse({ amount: 1 }).success` stays `false`.
- Form hints are `.meta()` keys `title`, `description`, `widget` (`'pointer' | 'json'`), `default`, `optionLabels`.
- `packages/contracts` depends only on Zod. `packages/core` imports no framework code and no `node:*`. `apps/web/.../editor/model/` imports no React, React Flow or Zustand (and therefore not `catalog.ts`, which imports icons).
- Every node definition stays at `version: 1`; `WorkflowGraph` stays `formatVersion: 1`.
- Zustand selectors return stored values or primitives; never build a new array or object inside a selector.
- Components never use raw colours; use theme tokens. No `var()` in React Flow colour props.
- Draggable palette items stay non-`<button>` elements.
- DOM tests start with `// @vitest-environment happy-dom`, call `mockReactFlow()` (page tests get it from `renderApp`) and use `renderApp(path, repository)` for page tests.
- Library docs: React Flow `setCenter` and `BaseEdge` were checked with Context7 for this plan. Radix `Popover` is used as documented (`Root`, `Trigger`, `Portal`, `Content`).
- Run tests from the repository root: `pnpm vitest run --project unit <path>`. A commit runs Prettier, ESLint and a typecheck of changed packages; fix what it reports instead of using `LEFTHOOK=0`.
- Definition of done: `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:integration` pass; the manual check in Task 11 passes.

## Deviations from the spec (apply to the spec in Task 11)

1. **Selects are native `<select>` elements** styled with tokens (`components/ui/select.tsx`), not Radix Select. Radix Select cannot be exercised in happy-dom, every select here has at most seven options, and there is no `checkbox`, `label` or `textarea` primitive beyond a plain styled textarea.
2. **The field model drops numeric constraints** (`minLength`, `minimum`, ...). Zod validates them; the renderer never reads them. `minItems` is kept.
3. **`invalid_pointer` is not reported for nodes the trigger cannot reach.** `unreachable` already explains them, and it avoids a second red error on a node the user has not connected yet.
4. **Local drafts reset on undo and redo.** The store has `historyEpoch`, incremented by `undo` and `redo`; the details panel keys the name field and the parameter form by it, so the local draft never needs to sync from outside.
5. **`ui.pulse`** (`{ nodeId, nonce }`) drives the one-off highlight. `ui.focus` is cleared after the canvas has moved, so it cannot drive the pulse.
6. **Map rows are held in local state** until a key is valid and unique; a row's value is written to the document when the value widget changes. Rows without a value are not stored.
7. **A failed publish or run opens the problems list** (no extra toast action).

## Revision 2026-10-15: explicit Apply instead of per-keystroke commits

**This revision overrides the task text below wherever they disagree.** Node forms do not dispatch while the user types; they edit a local draft and **Apply** commits it (spec section 5). The autosaver gets a debounce (spec section 8, Task 9b).

- **Tasks 4 and 6 as executed differ from the snippets in this file:** `updateParameters` has no `field` property, and the store has no undo grouping (`groupKey`, `lastGroup`, merged history entries, the `'undo grouping'` tests). Every accepted command is one history entry. `historyEpoch` stays: it resets the draft after undo and redo. Do not re-add either.
- **Task 9 is rewritten by the "Revision" block at its top.** Its code and tests below still dispatch on every change. Keep their field rendering, pointer, union, map and focus logic; change where values go (draft, not store).
- **New Task 9b** (autosaver debounce) runs after Task 9 and before Task 10.

## File structure

| File | Responsibility |
| --- | --- |
| `packages/contracts/src/json.ts` | Adds `JsonValue`. |
| `packages/contracts/src/pointer.ts` (new) | `JsonPointer` schema with `widget: 'pointer'`. |
| `packages/contracts/src/nodes/definition.ts` | `description`, `JsonSchema`, `parameterJsonSchema`. |
| `packages/contracts/src/nodes/{condition,delay,transform,merge,manual-trigger}.ts` | Descriptions and `.meta()` hints. |
| `packages/contracts/src/workflow/graph.ts` | `GraphIssue.path`. |
| `packages/core/src/parameters/paths.ts` (new) | `getAtPath`, `setAtPath`, `samePath`, `pathKey`, `isRecord`. |
| `packages/core/src/parameters/fields.ts` (new) | Field model: `describeParameters`, `fieldsOf`, `initialParameters`, `initialValue`, `collectPointers`, `humanize`, `itemLabel`, `singular`. |
| `packages/core/src/engine/validate.ts` | Per-issue parameter reporting, `missing_parameter`, `invalid_pointer`. |
| `apps/web/.../editor/model/node-specs.ts` | Specs from definitions; `findDefinition`, `latestDefinition`, `nodeLabel`. |
| `apps/web/.../editor/model/commands.ts` | `addNode` from definitions; `updateParameters`; `renameNode`. |
| `apps/web/.../editor/model/issues.ts` (new) | Severity, texts, order, `issueTarget`, `fieldMessage`. |
| `apps/web/.../editor/model/ancestors.ts` (new) | Upstream nodes of a node, for the pointer picker. |
| `apps/web/.../editor/catalog.ts` | Presentation from definitions; `paletteEntries`. |
| `apps/web/.../editor/store/editor-store.ts`, `build-view.ts` | Issues, view data, undo grouping, focus, problems state. |
| `apps/web/.../editor/canvas/*` | Issue borders, badge, invalid edge, pulse, centring. |
| `apps/web/src/components/ui/{select,textarea,popover}.tsx` (new) | Primitives. |
| `apps/web/.../editor/details/parameters/*` (new) | Codecs, context, field renderer, pointer and JSON widgets. |
| `apps/web/.../editor/details/node-details-panel.tsx` | Name field, form, node problems. |
| `apps/web/.../editor/problems/problems-button.tsx` (new) | Header trigger and popover list. |
| `apps/web/.../editor/{editor-header,header-actions,action-errors}.tsx` | Wire the button; failed publish and run. |
| `docs/adr/0017-parameter-forms-from-json-schema.md` (new) and docs | ADR, AGENTS and rule updates. |

---

## Task 1: Contracts — descriptions, hints, `parameterJsonSchema`, issue paths

**Files:**
- Modify: `packages/contracts/src/json.ts`, `src/workflow/graph.ts`, `src/index.ts`
- Create: `packages/contracts/src/pointer.ts`, `packages/contracts/src/pointer.test.ts`, `packages/contracts/src/nodes/definition.test.ts`
- Modify: `packages/contracts/src/nodes/{definition,condition,delay,transform,merge,manual-trigger}.ts`, `packages/contracts/src/nodes/registry.test.ts`

**Interfaces:**
- Produces: `JsonValue` (schema and type); `JsonPointer`; `JsonSchema = Record<string, unknown>`; `parameterJsonSchema(definition: NodeDefinition): JsonSchema` (memoized); `NodeDefinition.description: string`; `GraphIssue.path?: (string | number)[]`.

- [ ] **Step 1: Write the failing tests**

Create `packages/contracts/src/pointer.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { JsonPointer } from './pointer';

describe('JsonPointer', () => {
  it('accepts a pointer that starts with a slash', () => {
    expect(JsonPointer.safeParse('/trigger/email').success).toBe(true);
  });

  it('rejects text without a leading slash', () => {
    expect(JsonPointer.safeParse('trigger/email').success).toBe(false);
  });
});
```

Create `packages/contracts/src/nodes/definition.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { conditionDefinition } from './condition';
import { DelayParameters, delayDefinition } from './delay';
import { parameterJsonSchema } from './definition';
import { transformDefinition } from './transform';

function at(value: unknown, ...path: (string | number)[]): unknown {
  return path.reduce<unknown>(
    (current, key) => (current as Record<string | number, unknown>)[key],
    value,
  );
}

describe('parameterJsonSchema', () => {
  it('carries titles and defaults from .meta()', () => {
    const schema = parameterJsonSchema(delayDefinition);
    expect(at(schema, 'properties', 'amount')).toMatchObject({ title: 'Amount' });
    expect(at(schema, 'properties', 'unit')).toMatchObject({ title: 'Unit', default: 'seconds' });
  });

  it('keeps defaulted fields required, so defaults do not change parsing', () => {
    expect(at(parameterJsonSchema(delayDefinition), 'required')).toEqual(['amount', 'unit']);
    expect(DelayParameters.safeParse({ amount: 1 }).success).toBe(false);
  });

  it('marks condition pointers and values with widgets', () => {
    const rule = (index: number, key: string) =>
      at(parameterJsonSchema(conditionDefinition), 'properties', 'rules', 'items', 'oneOf', index, 'properties', key);
    expect(rule(0, 'pointer')).toMatchObject({ title: 'Field', widget: 'pointer' });
    expect(rule(0, 'value')).toMatchObject({ title: 'Value', widget: 'json' });
    expect(rule(1, 'pointer')).toMatchObject({ widget: 'pointer' });
  });

  it('labels the combinator options', () => {
    expect(at(parameterJsonSchema(conditionDefinition), 'properties', 'combinator')).toMatchObject({
      default: 'all',
      optionLabels: { all: 'All rules', any: 'Any rule' },
    });
  });

  it('marks transform field values as pointers', () => {
    expect(
      at(parameterJsonSchema(transformDefinition), 'properties', 'fields', 'additionalProperties'),
    ).toMatchObject({ widget: 'pointer' });
  });

  it('returns the same object on repeated calls', () => {
    expect(parameterJsonSchema(delayDefinition)).toBe(parameterJsonSchema(delayDefinition));
  });
});
```

Append to `packages/contracts/src/nodes/registry.test.ts` inside the `describe`:

```typescript
  it('describes every node for the palette', () => {
    for (const definition of nodeDefinitions) {
      expect(definition.description.length).toBeGreaterThan(0);
    }
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit packages/contracts`
Expected: FAIL (`./pointer` and `parameterJsonSchema` do not exist; `description` is undefined).

- [ ] **Step 3: Implement**

`packages/contracts/src/json.ts`:

```typescript
import { z } from 'zod';

export const JsonValue = z.json();
export type JsonValue = z.infer<typeof JsonValue>;

export const JsonObject = z.record(z.string(), z.json());
export type JsonObject = z.infer<typeof JsonObject>;
```

`packages/contracts/src/pointer.ts`:

```typescript
import { z } from 'zod';

/** A JSON Pointer into node inputs, such as `/trigger/email`. The editor shows a node picker for it. */
export const JsonPointer = z.string().startsWith('/').meta({ widget: 'pointer' });
export type JsonPointer = z.infer<typeof JsonPointer>;
```

`packages/contracts/src/nodes/definition.ts` (replace the whole file):

```typescript
import { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';
export type Incoming = 'none' | 'one' | 'many';
/** `null` is a node's single unnamed output; strings are named outputs such as `'true'`. */
export type OutputHandle = string | null;
export type JsonSchema = Record<string, unknown>;

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  /** One line shown in the palette. */
  description: string;
  incoming: Incoming;
  outgoing: readonly OutputHandle[];
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}

const parameterSchemas = new WeakMap<NodeDefinition, JsonSchema>();

/** The JSON Schema of a definition's parameters, including `.meta()` hints. Memoized. */
export function parameterJsonSchema(definition: NodeDefinition): JsonSchema {
  let schema = parameterSchemas.get(definition);
  if (!schema) {
    schema = z.toJSONSchema(definition.parameters, {
      io: 'input',
      unrepresentable: 'any',
    }) as JsonSchema;
    parameterSchemas.set(definition, schema);
  }
  return schema;
}
```

`packages/contracts/src/index.ts`: add `export * from './pointer';` after the `./json` line.

`packages/contracts/src/workflow/graph.ts`, in `GraphIssue` add the path:

```typescript
export const GraphIssue = z.object({
  code: z.string(),
  message: z.string(),
  nodeId: z.string().optional(),
  edgeId: z.string().optional(),
  /** Location of a parameter problem inside `node.parameters`. */
  path: z.array(z.union([z.string(), z.number()])).optional(),
});
```

`packages/contracts/src/nodes/condition.ts` (replace the whole file):

```typescript
import { z } from 'zod';
import { JsonValue } from '../json';
import type { NodeDefinition } from './definition';
import { JsonPointer } from '../pointer';

const pointer = JsonPointer.meta({ title: 'Field' });

export const ConditionRule = z.discriminatedUnion('operator', [
  z
    .object({
      pointer,
      operator: z
        .enum(['equals', 'notEquals', 'greaterThan', 'lessThan', 'contains'])
        .meta({ title: 'Operator' }),
      value: JsonValue.meta({ title: 'Value', widget: 'json' }),
    })
    .strict(),
  z
    .object({ pointer, operator: z.enum(['exists', 'isEmpty']).meta({ title: 'Operator' }) })
    .strict(),
]);
export type ConditionRule = z.infer<typeof ConditionRule>;

export const ConditionParameters = z
  .object({
    combinator: z.enum(['all', 'any']).meta({
      title: 'Match',
      default: 'all',
      optionLabels: { all: 'All rules', any: 'Any rule' },
    }),
    rules: z.array(ConditionRule).min(1).meta({ title: 'Rules' }),
  })
  .strict();
export type ConditionParameters = z.infer<typeof ConditionParameters>;

export const ConditionOutput = z.object({ result: z.boolean() }).strict();

export const conditionDefinition: NodeDefinition = {
  type: 'condition',
  version: 1,
  kind: 'action',
  displayName: 'Condition',
  description: 'Branch on a true or false check',
  incoming: 'one',
  outgoing: ['true', 'false'],
  parameters: ConditionParameters,
  output: ConditionOutput,
};
```

`packages/contracts/src/nodes/delay.ts`: add `description: 'Pause before the next step',` after `displayName: 'Delay',`, and change the schema fields:

```typescript
export const DelayParameters = z
  .object({
    amount: z.number().int().positive().meta({ title: 'Amount' }),
    unit: z
      .enum(Object.keys(DELAY_UNITS) as [DelayUnit, ...DelayUnit[]])
      .meta({ title: 'Unit', default: 'seconds' }),
  })
  .strict()
  .refine((parameters) => delaySeconds(parameters) <= MAX_DELAY_SECONDS, {
    message: 'A delay can be at most 7 days',
  });
```

`packages/contracts/src/nodes/transform.ts` (replace the whole file):

```typescript
import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';
import { JsonPointer } from '../pointer';

export const TransformParameters = z
  .object({
    fields: z.record(z.string().min(1), JsonPointer).meta({
      title: 'Fields',
      description: 'Output key and the value it takes',
    }),
  })
  .strict();

export const transformDefinition: NodeDefinition = {
  type: 'transform',
  version: 1,
  kind: 'action',
  displayName: 'Transform',
  description: 'Pick values from earlier steps into new fields',
  incoming: 'one',
  outgoing: [null],
  parameters: TransformParameters,
  output: JsonObject,
};
```

`merge.ts`: add `description: 'Join several branches into one path',` after `displayName`. `manual-trigger.ts`: add `description: 'Start the workflow by hand',` after `displayName`.

- [ ] **Step 4: Run, then fix fallout in the whole repo**

Run: `pnpm vitest run --project unit packages/contracts`
Expected: PASS.

Transform values must now start with `/`. Find tests or fixtures that use other strings:

Run: `pnpm typecheck && pnpm test`
Expected: typecheck passes. If a test fails because a Transform parameter is not a pointer (search with `rg "fields:" apps packages -g "*.ts" -g "*.tsx"`), change the value to a pointer such as `/trigger/x`; do not loosen `JsonPointer`.

- [ ] **Step 5: Commit**

```bash
git add packages/contracts
git commit -m "feat(contracts): describe nodes and add form hints to parameter schemas"
```

---

## Task 2: Core — path helpers and the field model

**Files:**
- Create: `packages/core/src/parameters/paths.ts`, `paths.test.ts`, `fields.ts`, `fields.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: `parameterJsonSchema`, `JsonSchema`, `JsonValue`, `JsonObject`, `NodeDefinition` from `@wira/contracts`.
- Produces (all exported from `@wira/core`):
  - `FieldPath = (string | number)[]`; `isRecord(value): value is Record<string, unknown>`; `getAtPath(root, path): unknown`; `setAtPath(root, path, value): unknown` (immutable; an `undefined` value deletes an object key); `samePath(a, b): boolean`; `pathKey(path): string` (joined with `.`).
  - `ParameterField` (union by `kind`), `Property`, `Option`, `Variant`, `FieldOfKind<K>`; `describeParameters(schema)`; `fieldsOf(definition)` (memoized); `initialParameters(field): JsonObject`; `initialValue(field): JsonValue | undefined`; `collectPointers(field, value, path?): { path: FieldPath; pointer: string }[]`; `humanize(key)`; `singular(title?)`; `itemLabel(title, index)`.

- [ ] **Step 1: Write the failing tests**

`packages/core/src/parameters/paths.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { getAtPath, pathKey, samePath, setAtPath } from './paths';

describe('getAtPath', () => {
  const value = { rules: [{ pointer: '/a' }], 'odd key': 1 };

  it('reads nested objects and arrays', () => {
    expect(getAtPath(value, ['rules', 0, 'pointer'])).toBe('/a');
    expect(getAtPath(value, ['odd key'])).toBe(1);
  });

  it('returns undefined for anything missing', () => {
    expect(getAtPath(value, ['rules', 1])).toBeUndefined();
    expect(getAtPath(value, ['nope', 'deeper'])).toBeUndefined();
    expect(getAtPath(value, ['constructor'])).toBeUndefined();
  });
});

describe('setAtPath', () => {
  it('replaces a value without changing the original', () => {
    const original = { a: { b: 1 }, c: 2 };
    const next = setAtPath(original, ['a', 'b'], 5);
    expect(next).toEqual({ a: { b: 5 }, c: 2 });
    expect(original).toEqual({ a: { b: 1 }, c: 2 });
  });

  it('creates missing objects and arrays', () => {
    expect(setAtPath({}, ['rules', 0, 'operator'], 'exists')).toEqual({
      rules: [{ operator: 'exists' }],
    });
  });

  it('deletes an object key when the value is undefined', () => {
    expect(setAtPath({ a: 1, b: 2 }, ['a'], undefined)).toEqual({ b: 2 });
  });

  it('replaces the root for an empty path', () => {
    expect(setAtPath({ a: 1 }, [], { b: 2 })).toEqual({ b: 2 });
  });

  it('treats __proto__ as an ordinary key', () => {
    const next = setAtPath({}, ['__proto__', 'x'], 1) as Record<string, unknown>;
    expect(Object.keys(next)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('path comparison', () => {
  it('compares and joins paths', () => {
    expect(samePath(['a', 0], ['a', 0])).toBe(true);
    expect(samePath(['a'], ['a', 0])).toBe(false);
    expect(pathKey(['rules', 0, 'pointer'])).toBe('rules.0.pointer');
  });
});
```

`packages/core/src/parameters/fields.test.ts`:

```typescript
import {
  conditionDefinition,
  delayDefinition,
  manualTriggerDefinition,
  mergeDefinition,
  parameterJsonSchema,
  transformDefinition,
  type NodeDefinition,
} from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import {
  collectPointers,
  describeParameters,
  fieldsOf,
  humanize,
  initialParameters,
  initialValue,
  itemLabel,
  type ParameterField,
} from './fields';

function describeDefinition(definition: NodeDefinition): ParameterField {
  return describeParameters(parameterJsonSchema(definition));
}

describe('humanize and itemLabel', () => {
  it('turns keys into labels', () => {
    expect(humanize('amount')).toBe('Amount');
    expect(humanize('notEquals')).toBe('Not equals');
    expect(humanize('greaterThan')).toBe('Greater than');
    expect(humanize('manual-trigger')).toBe('Manual trigger');
  });

  it('names array items from the array title', () => {
    expect(itemLabel('Rules', 0)).toBe('Rule 1');
    expect(itemLabel(undefined, 1)).toBe('Item 2');
  });
});

describe('describeParameters', () => {
  it('describes Delay', () => {
    expect(describeDefinition(delayDefinition)).toEqual({
      kind: 'object',
      properties: [
        { key: 'amount', required: true, field: { kind: 'integer', title: 'Amount' } },
        {
          key: 'unit',
          required: true,
          field: {
            kind: 'enum',
            title: 'Unit',
            default: 'seconds',
            options: [
              { value: 'seconds', label: 'Seconds' },
              { value: 'minutes', label: 'Minutes' },
              { value: 'hours', label: 'Hours' },
              { value: 'days', label: 'Days' },
            ],
          },
        },
      ],
    });
  });

  it('describes nodes without settings as empty objects', () => {
    expect(describeDefinition(mergeDefinition)).toEqual({ kind: 'object', properties: [] });
    expect(describeDefinition(manualTriggerDefinition)).toEqual({ kind: 'object', properties: [] });
  });

  it('describes Transform fields as a map of pointers', () => {
    expect(describeDefinition(transformDefinition)).toEqual({
      kind: 'object',
      properties: [
        {
          key: 'fields',
          required: true,
          field: {
            kind: 'map',
            title: 'Fields',
            description: 'Output key and the value it takes',
            value: { kind: 'pointer' },
          },
        },
      ],
    });
  });

  it('describes Condition rules as a union on the operator', () => {
    const field = describeDefinition(conditionDefinition);
    if (field.kind !== 'object') throw new Error('expected an object');
    const [combinator, rules] = field.properties;
    expect(combinator?.field).toMatchObject({
      kind: 'enum',
      default: 'all',
      options: [
        { value: 'all', label: 'All rules' },
        { value: 'any', label: 'Any rule' },
      ],
    });
    expect(rules?.field).toMatchObject({ kind: 'array', title: 'Rules', minItems: 1 });
    const item = rules?.field.kind === 'array' ? rules.field.item : undefined;
    expect(item).toMatchObject({
      kind: 'union',
      discriminator: 'operator',
      discriminatorTitle: 'Operator',
    });
    if (item?.kind !== 'union') throw new Error('expected a union');
    expect(item.options.map((option) => option.label)).toEqual([
      'Equals',
      'Not equals',
      'Greater than',
      'Less than',
      'Contains',
      'Exists',
      'Is empty',
    ]);
    expect(item.variants).toHaveLength(2);
    expect(item.variants[0]?.properties.map((property) => property.key)).toEqual(['pointer', 'value']);
    expect(item.variants[0]?.properties[0]?.field).toEqual({ kind: 'pointer', title: 'Field' });
    expect(item.variants[0]?.properties[1]?.field).toEqual({ kind: 'json', title: 'Value' });
    expect(item.variants[1]?.values).toEqual(['exists', 'isEmpty']);
    expect(item.variants[1]?.properties.map((property) => property.key)).toEqual(['pointer']);
  });

  it('does not treat overlapping discriminator values as a union', () => {
    const member = (values: string[]) => ({
      type: 'object',
      properties: { kind: { type: 'string', enum: values } },
      required: ['kind'],
    });
    expect(describeParameters({ oneOf: [member(['a', 'b']), member(['b', 'c'])] }).kind).toBe(
      'unsupported',
    );
  });

  it('falls back to unsupported for shapes it does not know', () => {
    expect(describeParameters({ anyOf: [{ type: 'string' }, { type: 'number' }] }).kind).toBe(
      'unsupported',
    );
    expect(describeParameters({ type: 'object' }).kind).toBe('unsupported');
  });

  it('resolves $ref once and stops on a cycle', () => {
    const field = describeParameters({
      $ref: '#/$defs/node',
      $defs: { node: { type: 'object', properties: { self: { $ref: '#/$defs/node' } } } },
    });
    if (field.kind !== 'object') throw new Error('expected an object');
    expect(field.properties[0]?.field.kind).toBe('unsupported');
  });

  it('memoizes the model per definition', () => {
    expect(fieldsOf(delayDefinition)).toBe(fieldsOf(delayDefinition));
  });
});

describe('initialParameters', () => {
  it('seeds defaults and required containers', () => {
    expect(initialParameters(fieldsOf(conditionDefinition))).toEqual({
      combinator: 'all',
      rules: [],
    });
    expect(initialParameters(fieldsOf(delayDefinition))).toEqual({ unit: 'seconds' });
    expect(initialParameters(fieldsOf(transformDefinition))).toEqual({ fields: {} });
    expect(initialParameters(fieldsOf(mergeDefinition))).toEqual({});
  });

  it('seeds a new array item', () => {
    const rules = describeDefinition(conditionDefinition);
    if (rules.kind !== 'object') throw new Error('expected an object');
    const field = rules.properties[1]?.field;
    if (field?.kind !== 'array') throw new Error('expected an array');
    expect(initialValue(field.item)).toEqual({});
    expect(initialValue({ kind: 'pointer' })).toBeUndefined();
  });
});

describe('collectPointers', () => {
  it('finds pointers in array items, map values and the matching union variant', () => {
    expect(
      collectPointers(fieldsOf(conditionDefinition), {
        combinator: 'all',
        rules: [
          { pointer: '/a/x', operator: 'equals', value: '/not/a/pointer' },
          { pointer: '/b', operator: 'exists' },
        ],
      }),
    ).toEqual([
      { path: ['rules', 0, 'pointer'], pointer: '/a/x' },
      { path: ['rules', 1, 'pointer'], pointer: '/b' },
    ]);
    expect(
      collectPointers(fieldsOf(transformDefinition), { fields: { email: '/trigger/email' } }),
    ).toEqual([{ path: ['fields', 'email'], pointer: '/trigger/email' }]);
  });

  it('ignores values of the wrong shape', () => {
    expect(collectPointers(fieldsOf(conditionDefinition), { rules: 'nope' })).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit packages/core/src/parameters`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement**

`packages/core/src/parameters/paths.ts`:

```typescript
export type FieldPath = (string | number)[];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getAtPath(root: unknown, path: readonly (string | number)[]): unknown {
  let current = root;
  for (const key of path) {
    if (Array.isArray(current)) {
      if (typeof key !== 'number') return undefined;
      current = current[key];
    } else if (isRecord(current) && Object.hasOwn(current, String(key))) {
      current = current[String(key)];
    } else {
      return undefined;
    }
  }
  return current;
}

/** Returns a copy of `root` with `value` at `path`. An `undefined` value deletes an object key. */
export function setAtPath(root: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;

  if (Array.isArray(root) || (typeof key === 'number' && root === undefined)) {
    const copy = Array.isArray(root) ? [...root] : [];
    const index = Number(key);
    copy[index] = setAtPath(copy[index], rest, value);
    return copy;
  }

  const base = isRecord(root) ? root : {};
  const name = String(key);
  const next = setAtPath(Object.hasOwn(base, name) ? base[name] : undefined, rest, value);
  const copy: Record<string, unknown> = { ...base };
  if (next === undefined) {
    delete copy[name];
  } else {
    // defineProperty, not assignment: a key such as '__proto__' must stay an own property.
    Object.defineProperty(copy, name, {
      value: next,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}

export function samePath(left: readonly (string | number)[], right: readonly (string | number)[]): boolean {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

export function pathKey(path: readonly (string | number)[]): string {
  return path.join('.');
}
```

`packages/core/src/parameters/fields.ts`:

```typescript
import {
  parameterJsonSchema,
  type JsonObject,
  type JsonSchema,
  type JsonValue,
  type NodeDefinition,
} from '@wira/contracts';
import { isRecord, type FieldPath } from './paths';

interface FieldBase {
  title?: string;
  description?: string;
  default?: JsonValue;
}
export interface Option {
  value: string;
  label: string;
}
export interface Property {
  key: string;
  required: boolean;
  field: ParameterField;
}
export interface Variant {
  values: string[];
  /** Excludes the discriminator. */
  properties: Property[];
}

export type ParameterField = FieldBase &
  (
    | { kind: 'object'; properties: Property[] }
    | { kind: 'string' }
    | { kind: 'number' | 'integer' }
    | { kind: 'boolean' }
    | { kind: 'enum'; options: Option[] }
    | { kind: 'pointer' }
    | { kind: 'json' }
    | { kind: 'array'; item: ParameterField; minItems?: number }
    | { kind: 'map'; value: ParameterField }
    | {
        kind: 'union';
        discriminator: string;
        discriminatorTitle?: string;
        options: Option[];
        variants: Variant[];
      }
    | { kind: 'unsupported'; schema: unknown }
  );
export type FieldOfKind<K extends ParameterField['kind']> = Extract<ParameterField, { kind: K }>;

export function humanize(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Rules" becomes "Rule"; titles that do not end in "s" become "Item". */
export function singular(title: string | undefined): string {
  return title && title.length > 1 && title.endsWith('s') ? title.slice(0, -1) : 'Item';
}

export function itemLabel(title: string | undefined, index: number): string {
  return `${singular(title)} ${index + 1}`;
}

type Schema = Record<string, unknown>;

export function describeParameters(schema: JsonSchema): ParameterField {
  return describe(schema, schema, []);
}

const fieldCache = new WeakMap<NodeDefinition, ParameterField>();

export function fieldsOf(definition: NodeDefinition): ParameterField {
  let field = fieldCache.get(definition);
  if (!field) {
    field = describeParameters(parameterJsonSchema(definition));
    fieldCache.set(definition, field);
  }
  return field;
}

function baseOf(node: Schema): FieldBase {
  const base: FieldBase = {};
  if (typeof node.title === 'string') base.title = node.title;
  if (typeof node.description === 'string') base.description = node.description;
  if (node.default !== undefined) base.default = node.default as JsonValue;
  return base;
}

function resolveRef(ref: string, root: Schema): Schema | undefined {
  const match = /^#\/\$defs\/(.+)$/.exec(ref);
  const defs = root.$defs;
  const name = match?.[1];
  if (name === undefined || !isRecord(defs) || !Object.hasOwn(defs, name)) return undefined;
  const target = defs[name];
  return isRecord(target) ? target : undefined;
}

function describe(node: unknown, root: Schema, seen: readonly string[]): ParameterField {
  if (!isRecord(node)) return { kind: 'unsupported', schema: node };
  const base = baseOf(node);

  if (node.widget === 'pointer') return { ...base, kind: 'pointer' };
  if (node.widget === 'json') return { ...base, kind: 'json' };

  if (typeof node.$ref === 'string') {
    const target = resolveRef(node.$ref, root);
    if (!target || seen.includes(node.$ref)) return { ...base, kind: 'unsupported', schema: node };
    const { $ref, ...siblings } = node;
    return describe({ ...target, ...siblings }, root, [...seen, $ref]);
  }

  if (Array.isArray(node.enum)) {
    const labels = isRecord(node.optionLabels) ? node.optionLabels : {};
    const options = node.enum
      .filter((value): value is string => typeof value === 'string')
      .map((value) => {
        const label = labels[value];
        return { value, label: typeof label === 'string' ? label : humanize(value) };
      });
    return { ...base, kind: 'enum', options };
  }

  switch (node.type) {
    case 'string':
      return { ...base, kind: 'string' };
    case 'number':
    case 'integer':
      return { ...base, kind: node.type === 'integer' ? 'integer' : 'number' };
    case 'boolean':
      return { ...base, kind: 'boolean' };
    case 'array':
      return {
        ...base,
        kind: 'array',
        item: describe(node.items, root, seen),
        ...(typeof node.minItems === 'number' ? { minItems: node.minItems } : {}),
      };
    case 'object':
      return describeObject(node, root, seen, base);
  }

  const members = Array.isArray(node.oneOf) ? node.oneOf : Array.isArray(node.anyOf) ? node.anyOf : undefined;
  if (members) return describeUnion(members, root, seen, base);
  return { ...base, kind: 'unsupported', schema: node };
}

function describeObject(
  node: Schema,
  root: Schema,
  seen: readonly string[],
  base: FieldBase,
): ParameterField {
  if (isRecord(node.properties)) {
    const required = Array.isArray(node.required) ? node.required : [];
    const properties = Object.entries(node.properties).map(([key, child]) => ({
      key,
      required: required.includes(key),
      field: describe(child, root, seen),
    }));
    return { ...base, kind: 'object', properties };
  }
  if (isRecord(node.additionalProperties)) {
    return { ...base, kind: 'map', value: describe(node.additionalProperties, root, seen) };
  }
  return { ...base, kind: 'unsupported', schema: node };
}

function describeUnion(
  members: unknown[],
  root: Schema,
  seen: readonly string[],
  base: FieldBase,
): ParameterField {
  const unsupported: ParameterField = { ...base, kind: 'unsupported', schema: { oneOf: members } };
  const described = members.map((member) => describe(member, root, seen));
  const shapes = described.filter((item): item is FieldOfKind<'object'> => item.kind === 'object');
  if (shapes.length !== described.length || shapes.length < 2) return unsupported;

  for (const candidate of shapes[0]?.properties ?? []) {
    const variants: Variant[] = [];
    const options: Option[] = [];
    let usable = true;
    for (const shape of shapes) {
      const property = shape.properties.find((item) => item.key === candidate.key);
      if (!property || !property.required || property.field.kind !== 'enum') {
        usable = false;
        break;
      }
      variants.push({
        values: property.field.options.map((option) => option.value),
        properties: shape.properties.filter((item) => item.key !== candidate.key),
      });
      options.push(...property.field.options);
    }
    if (!usable || new Set(options.map((option) => option.value)).size !== options.length) continue;
    return {
      ...base,
      kind: 'union',
      discriminator: candidate.key,
      ...(candidate.field.title ? { discriminatorTitle: candidate.field.title } : {}),
      options,
      variants,
    };
  }
  return unsupported;
}

/** The value a new item, map entry or required property starts with. `undefined` means "left unset". */
export function initialValue(field: ParameterField): JsonValue | undefined {
  if (field.default !== undefined) return field.default;
  switch (field.kind) {
    case 'object':
      return initialParameters(field);
    case 'union':
    case 'map':
      return {};
    case 'array':
      return [];
    default:
      return undefined;
  }
}

/** Parameters for a freshly added node: defaults, plus empty containers for required ones. */
export function initialParameters(field: ParameterField): JsonObject {
  const result: JsonObject = {};
  if (field.kind !== 'object') return result;
  for (const property of field.properties) {
    const value = property.required ? initialValue(property.field) : property.field.default;
    if (value !== undefined) result[property.key] = value;
  }
  return result;
}

export interface PointerRef {
  path: FieldPath;
  pointer: string;
}

/** Every pointer string in `value`, with its path, found by walking the field model. */
export function collectPointers(field: ParameterField, value: unknown, path: FieldPath = []): PointerRef[] {
  switch (field.kind) {
    case 'pointer':
      return typeof value === 'string' ? [{ path, pointer: value }] : [];
    case 'object':
      return isRecord(value)
        ? field.properties.flatMap((property) =>
            Object.hasOwn(value, property.key)
              ? collectPointers(property.field, value[property.key], [...path, property.key])
              : [],
          )
        : [];
    case 'array':
      return Array.isArray(value)
        ? value.flatMap((item, index) => collectPointers(field.item, item, [...path, index]))
        : [];
    case 'map':
      return isRecord(value)
        ? Object.entries(value).flatMap(([key, item]) =>
            collectPointers(field.value, item, [...path, key]),
          )
        : [];
    case 'union': {
      if (!isRecord(value)) return [];
      const chosen = value[field.discriminator];
      const variant = field.variants.find((item) => item.values.includes(String(chosen)));
      return (variant?.properties ?? []).flatMap((property) =>
        Object.hasOwn(value, property.key)
          ? collectPointers(property.field, value[property.key], [...path, property.key])
          : [],
      );
    }
    default:
      return [];
  }
}
```

`packages/core/src/index.ts` (sorted, add two lines):

```typescript
export * from './auth/local-principal';
export * from './engine/condition';
export * from './engine/execute';
export * from './engine/fixtures';
export * from './engine/pointer';
export * from './engine/validate';
export * from './errors';
export * from './parameters/fields';
export * from './parameters/paths';
export * from './workflow/layout';
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit packages/core/src/parameters && pnpm --filter @wira/core typecheck`
Expected: PASS. If the Condition tree assertion fails on option order or labels, print `describeDefinition(conditionDefinition)` and fix the code, not the expectation, unless the schema itself differs from Task 1.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat(core): describe parameter schemas as a field model"
```

---

## Task 3: Core — per-issue parameter errors, `missing_parameter`, `invalid_pointer`

**Files:**
- Modify: `packages/core/src/engine/validate.ts`, `packages/core/src/engine/validate.test.ts`
- Modify: `apps/api/src/app.test.ts`

**Interfaces:**
- Consumes: `fieldsOf`, `collectPointers`, `getAtPath` from this package.
- Produces: `validateGraph` issues with these codes: `missing_parameter` (message `Required` or `Add at least one`), `invalid_parameters` (Zod's message), `invalid_pointer`; all three carry `nodeId` and `path`.

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/src/engine/validate.test.ts` (before the final `});` of the file, as new top-level `describe` blocks after the existing one):

```typescript
function issuesFor(over: Partial<WorkflowGraph>) {
  return validateGraph(graph(over), nodeDefinitions);
}

function paths(over: Partial<WorkflowGraph>, code: string): string[] {
  return issuesFor(over)
    .filter((issue) => issue.code === code)
    .map((issue) => (issue.path ?? []).join('.'))
    .sort();
}

describe('parameter issues', () => {
  const withDelay = (parameters: Record<string, unknown>): Partial<WorkflowGraph> => ({
    nodes: [trigger, { ...delay, parameters: parameters as WorkflowGraph['nodes'][number]['parameters'] }],
    edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
  });

  it('reports a missing key as missing_parameter with its path', () => {
    expect(issuesFor(withDelay({ unit: 'seconds' }))).toEqual([
      { code: 'missing_parameter', message: 'Required', nodeId: 'wait', path: ['amount'] },
    ]);
  });

  it('reports every missing key, one issue each', () => {
    expect(paths(withDelay({}), 'missing_parameter')).toEqual(['amount', 'unit']);
  });

  it('reports a wrong value as invalid_parameters with Zod message and path', () => {
    const issues = issuesFor(withDelay({ amount: 0, unit: 'seconds' }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'invalid_parameters', nodeId: 'wait', path: ['amount'] });
  });

  it('reports the seven day limit with an empty path', () => {
    const issues = issuesFor(withDelay({ amount: 8, unit: 'days' }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'invalid_parameters',
      message: 'A delay can be at most 7 days',
      path: [],
    });
  });

  it('reports an empty rule list as "Add at least one"', () => {
    const issues = issuesFor({
      nodes: [trigger, { ...condition, parameters: { combinator: 'all', rules: [] } }],
      edges: [{ id: 'e1', source: 'trigger', target: 'check' }],
    });
    expect(issues).toEqual([
      { code: 'missing_parameter', message: 'Add at least one', nodeId: 'check', path: ['rules'] },
    ]);
  });

  it('reports a missing operator and a missing value inside a rule', () => {
    const rules = (rule: Record<string, unknown>) =>
      ({
        nodes: [
          trigger,
          { ...condition, parameters: { combinator: 'all', rules: [rule] } },
        ] as WorkflowGraph['nodes'],
        edges: [{ id: 'e1', source: 'trigger', target: 'check' }],
      }) satisfies Partial<WorkflowGraph>;
    expect(paths(rules({ pointer: '/trigger/a' }), 'missing_parameter')).toEqual(['rules.0.operator']);
    expect(paths(rules({ pointer: '/trigger/a', operator: 'equals' }), 'missing_parameter')).toEqual([
      'rules.0.value',
    ]);
  });
});

describe('invalid_pointer', () => {
  const transformReading = (id: string, pointer: string) => ({
    id,
    type: 'transform',
    typeVersion: 1,
    parameters: { fields: { a: pointer } },
  });

  it('accepts the trigger and indirect ancestors', () => {
    const first = transformReading('first', '/trigger/x');
    const second = transformReading('second', '/first/a');
    expect(
      codes({
        nodes: [trigger, first, second],
        edges: [
          { id: 'e1', source: 'trigger', target: 'first' },
          { id: 'e2', source: 'first', target: 'second' },
        ],
      }),
    ).toEqual([]);
  });

  it('rejects a pointer to a node on a sibling branch', () => {
    const issues = issuesFor({
      nodes: [trigger, condition, delay, transformReading('bad', '/wait/x')],
      edges: [
        { id: 'e1', source: 'trigger', target: 'check' },
        { id: 'e2', source: 'check', sourceHandle: 'true', target: 'wait' },
        { id: 'e3', source: 'check', sourceHandle: 'false', target: 'bad' },
      ],
    });
    expect(issues).toEqual([
      expect.objectContaining({ code: 'invalid_pointer', nodeId: 'bad', path: ['fields', 'a'] }),
    ]);
  });

  it('rejects a pointer to a downstream node and to a node that does not exist', () => {
    expect(
      codes({
        nodes: [trigger, transformReading('early', '/late/x'), transformReading('late', '/trigger/x')],
        edges: [
          { id: 'e1', source: 'trigger', target: 'early' },
          { id: 'e2', source: 'early', target: 'late' },
        ],
      }),
    ).toEqual(['invalid_pointer']);
    expect(
      codes({ nodes: [trigger, transformReading('lost', '/ghost/x')], edges: [{ id: 'e1', source: 'trigger', target: 'lost' }] }),
    ).toEqual(['invalid_pointer']);
  });

  it('leaves nodes the trigger cannot reach to the unreachable issue', () => {
    expect(codes({ nodes: [trigger, name, transformReading('orphan', '/ghost/x')] })).toEqual([
      'unreachable',
    ]);
  });

  it('does not report pointers of a node whose parameters are invalid', () => {
    expect(
      codes({
        nodes: [trigger, { ...name, parameters: { fields: { a: '/ghost/x', b: '' } } }],
      }),
    ).toEqual(['invalid_parameters']);
  });
});
```

(The `graph()` helper's default nodes are `[trigger, name]` with edge `e1`; `name` is a Transform reading `/trigger/firstName`. In the unreachable test the extra `orphan` has no edge.)

Add to `apps/api/src/app.test.ts`, after the test `'rejects publishing an empty draft'`:

```typescript
  it('reports an unfilled parameter with its path when publishing', async () => {
    app = appWith([localWorkspace]);
    const { id } = await createWorkflow({
      name: 'Delay',
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
          { id: 'wait', type: 'delay', typeVersion: 1, parameters: { unit: 'seconds' } },
        ],
        edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
      },
    });

    const response = await app.inject({ method: 'POST', url: `/workflows/${id}/versions` });

    expect(response.statusCode).toBe(422);
    const body = response.json() as { issues: Array<{ code: string; path?: unknown }> };
    expect(body.issues).toContainEqual(
      expect.objectContaining({ code: 'missing_parameter', path: ['amount'] }),
    );
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit packages/core/src/engine/validate.test.ts apps/api/src/app.test.ts`
Expected: FAIL (`invalid_parameters` with no path; no `missing_parameter`).

- [ ] **Step 3: Implement**

In `packages/core/src/engine/validate.ts`:

1. Add imports at the top:

```typescript
import { collectPointers, fieldsOf } from '../parameters/fields';
import { getAtPath } from '../parameters/paths';
```

2. Replace the parameter-check block (the `if (!definition.parameters.safeParse(node.parameters).success) { ... }` inside the `for (const node of graph.nodes)` loop right after `unknown_node`) with:

```typescript
    const parsed = definition.parameters.safeParse(node.parameters);
    if (parsed.success) {
      validParameters.add(node.id);
    } else {
      for (const problem of parsed.error.issues) {
        issues.push(parameterIssue(node.id, node.parameters, problem));
      }
    }
```

and declare `const validParameters = new Set<string>();` just before that `for` loop (next to `const edgeKey`... any point before the loop).

3. At the end of the function, replace the final unreachable loop's trailing `return issues;` with the pointer check followed by the return:

```typescript
  const parents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = parents.get(edge.target) ?? [];
    list.push(edge.source);
    parents.set(edge.target, list);
  }
  const ancestorsOf = (id: string): Set<string> => {
    const found = new Set<string>();
    const stack = [...(parents.get(id) ?? [])];
    while (stack.length > 0) {
      const next = stack.pop();
      if (next === undefined || found.has(next)) continue;
      found.add(next);
      stack.push(...(parents.get(next) ?? []));
    }
    return found;
  };

  for (const node of graph.nodes) {
    if (!validParameters.has(node.id)) continue;
    // `unreachable` already explains a node the trigger cannot reach.
    if (trigger && !reachable.has(node.id)) continue;
    const definition = findDefinition(definitions, node);
    if (!definition) continue;
    const upstream = ancestorsOf(node.id);
    for (const { path, pointer } of collectPointers(fieldsOf(definition), node.parameters)) {
      if (!upstream.has(firstSegment(pointer))) {
        issues.push({
          code: 'invalid_pointer',
          message: `${node.id}: ${pointer} does not point at an upstream node`,
          nodeId: node.id,
          path,
        });
      }
    }
  }

  return issues;
```

4. Add helpers at the bottom of the file:

```typescript
function firstSegment(pointer: string): string {
  const [, first = ''] = pointer.split('/');
  return first.replaceAll('~1', '/').replaceAll('~0', '~');
}

function parameterIssue(
  nodeId: string,
  parameters: unknown,
  problem: { code: string; path: PropertyKey[]; message: string },
): GraphIssue {
  const path = problem.path.filter((key): key is string | number => typeof key !== 'symbol');
  const value = getAtPath(parameters, path);
  if (value === undefined) {
    return { code: 'missing_parameter', message: 'Required', nodeId, path };
  }
  if (problem.code === 'too_small' && Array.isArray(value) && value.length === 0) {
    return { code: 'missing_parameter', message: 'Add at least one', nodeId, path };
  }
  return { code: 'invalid_parameters', message: problem.message, nodeId, path };
}
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit packages/core apps/api && pnpm typecheck`
Expected: PASS. The existing test `'rejects parameters that miss the schema'` (`fields: { first: '' }`) must still pass: the empty string is present, so it is `invalid_parameters`.

- [ ] **Step 5: Commit**

```bash
git add packages/core apps/api
git commit -m "feat(core): report parameter problems per field and check pointers"
```

---

## Task 4: Web model — specs and palette from definitions, commands

**Files:**
- Modify: `apps/web/src/features/workflows/editor/model/node-specs.ts`, `node-specs.test.ts`, `connection-rules.ts`, `outputs.ts`, `commands.ts`, `commands.test.ts`
- Modify: `apps/web/src/features/workflows/editor/catalog.ts`, `catalog.test.ts`
- Modify: `apps/web/src/features/workflows/editor/palette/node-palette.tsx`, `canvas/workflow-canvas.tsx`

**Interfaces:**
- Produces:
  - `findDefinition(type, typeVersion): NodeDefinition | undefined`; `latestDefinition(type)`; `nodeLabel(node: WorkflowNode): string` (name, else `displayName`, else type); `getNodeSpec(type, typeVersion?): NodeSpec`.
  - `paletteEntries(): PaletteGroup[]` with `PaletteGroup = { name: string; entries: PaletteEntry[] }`, `PaletteEntry = NodePresentation & { type: string }`; `getNodePresentation(type)` as before.
  - Commands `{ type: 'updateParameters'; nodeId: string; parameters: JsonObject; field: string }` and `{ type: 'renameNode'; nodeId: string; name: string }`.

- [ ] **Step 1: Write the failing tests**

Replace `apps/web/src/features/workflows/editor/model/node-specs.test.ts` with:

```typescript
import { describe, expect, it } from 'vitest';
import { canConnect } from './connection-rules';
import { findDefinition, getNodeSpec, latestDefinition, nodeLabel } from './node-specs';
import { openOutputs } from './outputs';
import { doc, node } from './test-fixtures';

describe('getNodeSpec', () => {
  it('maps the connections of each definition', () => {
    expect(getNodeSpec('manual-trigger', 1)).toEqual({
      inputs: 0,
      acceptsManyIncoming: false,
      outputs: [null],
      deletable: false,
    });
    expect(getNodeSpec('condition', 1)).toEqual({
      inputs: 1,
      acceptsManyIncoming: false,
      outputs: ['true', 'false'],
      deletable: true,
    });
    expect(getNodeSpec('merge')).toEqual({
      inputs: 1,
      acceptsManyIncoming: true,
      outputs: [null],
      deletable: true,
    });
  });

  it('treats an unknown version as an unknown node', () => {
    expect(getNodeSpec('delay', 99)).toEqual({
      inputs: 1,
      acceptsManyIncoming: false,
      outputs: [null],
      deletable: true,
    });
  });

  it.each(['constructor', 'toString', 'valueOf', '__proto__'])(
    'treats the type %s as unknown, not as an inherited member',
    (type) => {
      expect(getNodeSpec(type)).toEqual({
        inputs: 1,
        acceptsManyIncoming: false,
        outputs: [null],
        deletable: true,
      });
    },
  );

  it('does not throw for a node whose type is an Object.prototype name', () => {
    const document = doc([node('trigger', 'manual-trigger'), node('odd', 'constructor')]);
    expect(openOutputs(document)).toEqual([{ sourceId: 'trigger' }, { sourceId: 'odd' }]);
    expect(canConnect(document, { source: 'trigger', target: 'odd' })).toBe(true);
  });
});

describe('definitions', () => {
  it('finds a definition by type and version', () => {
    expect(findDefinition('delay', 1)?.displayName).toBe('Delay');
    expect(findDefinition('delay', 2)).toBeUndefined();
    expect(latestDefinition('delay')?.version).toBe(1);
    expect(latestDefinition('constructor')).toBeUndefined();
  });

  it('labels a node by name, then by type', () => {
    expect(nodeLabel({ ...node('a', 'delay'), name: 'Wait a bit' })).toBe('Wait a bit');
    expect(nodeLabel(node('a', 'delay'))).toBe('Delay');
    expect(nodeLabel(node('a', 'mystery'))).toBe('mystery');
  });
});
```

Replace `apps/web/src/features/workflows/editor/catalog.test.ts` with:

```typescript
import { describe, expect, it } from 'vitest';
import { getNodePresentation, paletteEntries } from './catalog';

describe('getNodePresentation', () => {
  it('takes label and description from the definition', () => {
    expect(getNodePresentation('condition')).toMatchObject({
      label: 'Condition',
      description: 'Branch on a true or false check',
    });
    expect(getNodePresentation('manual-trigger').label).toBe('Manual trigger');
  });

  it.each(['constructor', '__proto__', 'toString', 'does-not-exist'])(
    'falls back for the unknown type %s',
    (type) => {
      const presentation = getNodePresentation(type);
      expect(presentation.label).toBe(type);
      expect(presentation.description).toBe('Unknown node type');
    },
  );
});

describe('paletteEntries', () => {
  it('groups every non-trigger definition once', () => {
    expect(paletteEntries().map((group) => [group.name, group.entries.map((entry) => entry.type)])).toEqual([
      ['Flow', ['condition', 'merge', 'delay']],
      ['Data', ['transform']],
    ]);
  });

  it('gives each entry a label and a description', () => {
    for (const group of paletteEntries()) {
      for (const entry of group.entries) {
        expect(entry.label.length).toBeGreaterThan(0);
        expect(entry.description).not.toBe('Unknown node type');
      }
    }
  });
});
```

In `commands.test.ts`, change the first `addNode` test's expected node (`parameters: {}` becomes the seeded defaults) and append tests:

```typescript
    expect(result.graph.nodes.at(-1)).toEqual({
      id: 'delay-id-1',
      type: 'delay',
      typeVersion: 1,
      parameters: { unit: 'seconds' },
    });
```

```typescript
describe('applyCommand addNode parameters', () => {
  it('seeds Condition with its combinator and an empty rule list', () => {
    const result = run(doc([trigger], [], { trigger: origin }), { type: 'addNode', nodeType: 'condition' });
    expect(result.graph.nodes.at(-1)?.parameters).toEqual({ combinator: 'all', rules: [] });
  });

  it('seeds Transform with an empty field map and Merge with nothing', () => {
    const withTransform = run(doc([trigger]), { type: 'addNode', nodeType: 'transform' });
    expect(withTransform.graph.nodes.at(-1)?.parameters).toEqual({ fields: {} });
    const withMerge = run(doc([trigger]), { type: 'addNode', nodeType: 'merge' });
    expect(withMerge.graph.nodes.at(-1)?.parameters).toEqual({});
  });

  it('keeps unknown types at version 1 with no parameters', () => {
    const result = run(doc([trigger]), { type: 'addNode', nodeType: 'mystery' });
    expect(result.graph.nodes.at(-1)).toMatchObject({ typeVersion: 1, parameters: {} });
  });
});

describe('applyCommand updateParameters', () => {
  const document = doc([trigger, delay], [edge('trigger', 'delay')]);

  it('replaces the parameters of one node', () => {
    const result = run(document, {
      type: 'updateParameters',
      nodeId: 'delay',
      parameters: { amount: 2, unit: 'seconds' },
      field: 'amount',
    });
    expect(result.graph.nodes.find((item) => item.id === 'delay')?.parameters).toEqual({
      amount: 2,
      unit: 'seconds',
    });
    expect(result.positions).toBe(document.positions);
  });

  it('rejects an unknown node and unchanged parameters', () => {
    expect(
      run(document, { type: 'updateParameters', nodeId: 'ghost', parameters: {}, field: 'x' }),
    ).toBe(document);
    expect(
      run(document, { type: 'updateParameters', nodeId: 'delay', parameters: {}, field: 'x' }),
    ).toBe(document);
  });
});

describe('applyCommand renameNode', () => {
  const document = doc([trigger, delay], [edge('trigger', 'delay')]);

  it('trims the name and removes it when empty', () => {
    const named = run(document, { type: 'renameNode', nodeId: 'delay', name: '  Wait  ' });
    expect(named.graph.nodes.find((item) => item.id === 'delay')?.name).toBe('Wait');
    const cleared = run(named, { type: 'renameNode', nodeId: 'delay', name: '   ' });
    expect(cleared.graph.nodes.find((item) => item.id === 'delay')).not.toHaveProperty('name');
  });

  it('rejects an unknown node and a repeated name', () => {
    expect(run(document, { type: 'renameNode', nodeId: 'ghost', name: 'x' })).toBe(document);
    expect(run(document, { type: 'renameNode', nodeId: 'delay', name: '' })).toBe(document);
  });
});
```

(`commands.test.ts` already defines `trigger`, `condition`, `delay`, `origin`, `doc`, `edge`, `node`; `delay` there is `node('delay', 'delay')` with `parameters: {}`.)

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/model apps/web/src/features/workflows/editor/catalog.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`model/node-specs.ts` (replace the whole file):

```typescript
import {
  manualTriggerDefinition,
  nodeDefinitions,
  type NodeDefinition,
  type OutputHandle,
  type WorkflowNode,
} from '@wira/contracts';

export const TRIGGER_TYPE = manualTriggerDefinition.type;
export type { OutputHandle };

export interface NodeSpec {
  inputs: 0 | 1;
  acceptsManyIncoming: boolean;
  outputs: readonly OutputHandle[];
  deletable: boolean;
}

const UNKNOWN_NODE_SPEC: NodeSpec = {
  inputs: 1,
  acceptsManyIncoming: false,
  outputs: [null],
  deletable: true,
};

// Array lookups compare strings, so types such as 'constructor' never resolve to Object.prototype members.
export function findDefinition(type: string, typeVersion: number): NodeDefinition | undefined {
  return nodeDefinitions.find((item) => item.type === type && item.version === typeVersion);
}

export function latestDefinition(type: string): NodeDefinition | undefined {
  return nodeDefinitions
    .filter((item) => item.type === type)
    .reduce<NodeDefinition | undefined>(
      (latest, item) => (!latest || item.version > latest.version ? item : latest),
      undefined,
    );
}

export function nodeLabel(node: WorkflowNode): string {
  return node.name ?? findDefinition(node.type, node.typeVersion)?.displayName ?? node.type;
}

/** Connection rules of a node type. Without a version, the latest definition is used. */
export function getNodeSpec(type: string, typeVersion?: number): NodeSpec {
  const definition =
    typeVersion === undefined ? latestDefinition(type) : findDefinition(type, typeVersion);
  if (!definition) return UNKNOWN_NODE_SPEC;
  return {
    inputs: definition.incoming === 'none' ? 0 : 1,
    acceptsManyIncoming: definition.incoming === 'many',
    outputs: definition.outgoing,
    deletable: definition.kind !== 'trigger',
  };
}
```

`model/connection-rules.ts`: change `getNodeSpec(source.type)` to `getNodeSpec(source.type, source.typeVersion)` and `getNodeSpec(target.type)` to `getNodeSpec(target.type, target.typeVersion)`.

`model/outputs.ts`: change `getNodeSpec(node.type)` to `getNodeSpec(node.type, node.typeVersion)`.

`model/commands.ts`:

```typescript
import type { JsonObject, WorkflowEdge, WorkflowNode } from '@wira/contracts';
import { fieldsOf, initialParameters } from '@wira/core';
import { canConnect } from './connection-rules';
import { snapPosition } from './geometry';
import { TRIGGER_TYPE, getNodeSpec, latestDefinition } from './node-specs';
```

Add to `EditorCommand`:

```typescript
  | { type: 'updateParameters'; nodeId: string; parameters: JsonObject; field: string }
  | { type: 'renameNode'; nodeId: string; name: string }
```

Add to the `applyCommand` switch:

```typescript
    case 'updateParameters':
      return updateParameters(document, command);
    case 'renameNode':
      return renameNode(document, command);
```

In `addNode`, replace the node literal:

```typescript
  const definition = latestDefinition(command.nodeType);
  const node: WorkflowNode = {
    id: `${command.nodeType}-${createId()}`,
    type: command.nodeType,
    typeVersion: definition?.version ?? 1,
    parameters: definition ? initialParameters(fieldsOf(definition)) : {},
  };
```

In `deleteNode`, use `getNodeSpec(node.type, node.typeVersion).deletable`.

Add the functions:

```typescript
function replaceNode(
  document: EditorDocument,
  nodeId: string,
  change: (node: WorkflowNode) => WorkflowNode,
): EditorDocument {
  return {
    ...document,
    graph: {
      ...document.graph,
      nodes: document.graph.nodes.map((item) => (item.id === nodeId ? change(item) : item)),
    },
  };
}

function updateParameters(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'updateParameters' }>,
): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === command.nodeId);
  // Parameters are built by immutable path updates, so equal content has equal key order.
  if (!node || JSON.stringify(node.parameters) === JSON.stringify(command.parameters)) {
    return document;
  }
  return replaceNode(document, command.nodeId, (item) => ({
    ...item,
    parameters: command.parameters,
  }));
}

function renameNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'renameNode' }>,
): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === command.nodeId);
  const name = command.name.trim();
  if (!node || (node.name ?? '') === name) return document;
  return replaceNode(document, command.nodeId, ({ name: _previous, ...rest }) =>
    name === '' ? rest : { ...rest, name },
  );
}
```

`catalog.ts` (replace the whole file):

```typescript
import {
  ArrowsLeftRight,
  Clock,
  Cube,
  GitBranch,
  GitMerge,
  Lightning,
  type Icon,
} from '@phosphor-icons/react';
import { nodeDefinitions } from '@wira/contracts';
import { latestDefinition } from './model/node-specs';

export interface NodePresentation {
  label: string;
  description: string;
  icon: Icon;
}

export interface PaletteEntry extends NodePresentation {
  type: string;
}
export interface PaletteGroup {
  name: string;
  entries: PaletteEntry[];
}

// Icons and groups are presentation only. A type missing here still gets a palette entry
// (group "Other", generic icon), so a new definition needs no change in this file.
const ICONS: Record<string, Icon> = {
  'manual-trigger': Lightning,
  condition: GitBranch,
  merge: GitMerge,
  delay: Clock,
  transform: ArrowsLeftRight,
};
const GROUPS: Record<string, string> = {
  condition: 'Flow',
  merge: 'Flow',
  delay: 'Flow',
  transform: 'Data',
};
const GROUP_ORDER = ['Flow', 'Data', 'Other'];

function iconFor(type: string): Icon {
  return (Object.hasOwn(ICONS, type) ? ICONS[type] : undefined) ?? Cube;
}

export function getNodePresentation(type: string): NodePresentation {
  const definition = latestDefinition(type);
  if (!definition) return { label: type, description: 'Unknown node type', icon: Cube };
  return {
    label: definition.displayName,
    description: definition.description,
    icon: iconFor(type),
  };
}

/** The latest version of every definition the user can add, in palette groups. */
export function paletteEntries(): PaletteGroup[] {
  const types = [
    ...new Set(nodeDefinitions.filter((item) => item.kind !== 'trigger').map((item) => item.type)),
  ];
  const groups = new Map<string, PaletteEntry[]>(GROUP_ORDER.map((name) => [name, []]));
  for (const type of types) {
    const name = (Object.hasOwn(GROUPS, type) ? GROUPS[type] : undefined) ?? 'Other';
    groups.get(name)?.push({ type, ...getNodePresentation(type) });
  }
  return [...groups]
    .filter(([, entries]) => entries.length > 0)
    .map(([name, entries]) => ({ name, entries }));
}
```

`palette/node-palette.tsx`: replace the import `PALETTE_NODE_TYPES, getNodePresentation` with `getNodePresentation, paletteEntries`; add `const GROUPS = paletteEntries();` after the imports; replace the single `<section>` (the "Flow" one) with:

```tsx
      {GROUPS.map((group) => (
        <section key={group.name} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-label-tertiary uppercase">{group.name}</h3>
          <ul className="flex flex-col gap-1">
            {group.entries.map(({ type, label, description, icon: Icon }) => (
              <li key={type}>
                {/* Not a <button>: Firefox does not start a drag from a button. */}
                <div
                  role="button"
                  tabIndex={0}
                  draggable
                  onClick={() => addFromPalette(type)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    addFromPalette(type);
                  }}
                  onDragStart={(event) => startDrag(event, type)}
                  className="flex w-full cursor-grab items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none active:cursor-grabbing"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold">{label}</span>
                    <span className="truncate text-xs text-label-secondary">{description}</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
```

and the drag-preview block with:

```tsx
        {GROUPS.flatMap((group) => group.entries).map((entry) => (
          <div key={entry.type} id={dragPreviewId(entry.type)}>
            <NodeCard nodeType={entry.type} />
          </div>
        ))}
```

`canvas/workflow-canvas.tsx` needs no change (it calls `getNodeSpec(dragged.data.nodeType)`, which now uses the latest definition).

Add a palette test to `palette/node-palette.test.tsx`:

```typescript
  it('lists Transform in the Data group', () => {
    renderPalette();
    expect(screen.getByRole('heading', { name: 'Data' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Transform/ })).toBeTruthy();
  });
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web && pnpm --filter @wira/web typecheck`
Expected: PASS. Fix call sites the typechecker reports (for example other `PALETTE_NODE_TYPES` imports: `rg PALETTE_NODE_TYPES apps/web/src`).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): derive node specs and palette from definitions; add parameter commands"
```

---

## Task 5: Web model — issues

**Files:**
- Create: `apps/web/src/features/workflows/editor/model/issues.ts`, `issues.test.ts`

**Interfaces:**
- Consumes: `validateGraph`, `fieldsOf`, `humanize`, `itemLabel`, `FieldPath`, `ParameterField` from `@wira/core`; `nodeDefinitions`, `GraphIssue` from `@wira/contracts`; `findDefinition`, `nodeLabel` from `./node-specs`.
- Produces: `IssueSeverity`, `EditorIssue` (`GraphIssue & { severity; text }`), `severityOf(code)`, `isParameterIssue(issue)`, `editorIssues(document): EditorIssue[]` (errors first, then warnings; graph-level first; then top to bottom, left to right), `describeIssue(issue, document): string`, `fieldMessage(issue): string` (short text under a field), `IssueTarget = { nodeId: string; select: boolean; field?: FieldPath }`, `issueTarget(issue, document): IssueTarget | null`.

- [ ] **Step 1: Write the failing test**

`model/issues.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { editorIssues, fieldMessage, isParameterIssue, issueTarget, severityOf } from './issues';
import { doc, edge, node } from './test-fixtures';

const trigger = node('trigger', 'manual-trigger');
const waitWith = (parameters: Record<string, unknown>, name?: string) => ({
  ...node('wait', 'delay'),
  parameters: parameters as ReturnType<typeof node>['parameters'],
  ...(name ? { name } : {}),
});

describe('severityOf', () => {
  it('treats unreachable and missing parameters as warnings', () => {
    expect(severityOf('unreachable')).toBe('warning');
    expect(severityOf('missing_parameter')).toBe('warning');
    expect(severityOf('invalid_parameters')).toBe('error');
    expect(severityOf('invalid_pointer')).toBe('error');
    expect(severityOf('trigger_count')).toBe('error');
  });

  it('knows which codes belong to a parameter form', () => {
    expect(isParameterIssue({ code: 'missing_parameter', message: '' })).toBe(true);
    expect(isParameterIssue({ code: 'unreachable', message: '' })).toBe(false);
  });
});

describe('editorIssues', () => {
  it('describes a missing parameter with the node and field names', () => {
    const [issue] = editorIssues(doc([trigger, waitWith({ unit: 'seconds' })], [edge('trigger', 'wait')]));
    expect(issue).toMatchObject({
      code: 'missing_parameter',
      severity: 'warning',
      text: 'Delay › Amount is required',
      nodeId: 'wait',
      path: ['amount'],
    });
  });

  it('uses the node name when there is one', () => {
    const [issue] = editorIssues(
      doc([trigger, waitWith({ unit: 'seconds' }, 'Cool off')], [edge('trigger', 'wait')]),
    );
    expect(issue?.text).toBe('Cool off › Amount is required');
  });

  it('names rules by number and describes a pointer to a missing node', () => {
    const condition = {
      ...node('check', 'condition'),
      parameters: { combinator: 'all', rules: [{ pointer: '/ghost/x', operator: 'exists' }] },
    };
    const [issue] = editorIssues(doc([trigger, condition], [edge('trigger', 'check')]));
    expect(issue).toMatchObject({
      code: 'invalid_pointer',
      severity: 'error',
      text: 'Condition › Rule 1 › Field points at a node that is not upstream',
    });
  });

  it('describes an empty rule list and a wrong value', () => {
    const empty = editorIssues(
      doc(
        [trigger, { ...node('check', 'condition'), parameters: { combinator: 'all', rules: [] } }],
        [edge('trigger', 'check')],
      ),
    );
    expect(empty[0]?.text).toBe('Condition › Rules: add at least one');
    const wrong = editorIssues(
      doc([trigger, waitWith({ amount: 0, unit: 'seconds' })], [edge('trigger', 'wait')]),
    );
    expect(wrong[0]?.text).toMatch(/^Delay › Amount: /);
    expect(wrong[0]?.severity).toBe('error');
  });

  it('describes graph and node level problems', () => {
    expect(editorIssues(doc([], []))[0]?.text).toBe('The workflow needs exactly one trigger');
    const orphan = editorIssues(doc([trigger, { ...node('copy', 'transform'), parameters: { fields: {} } }]));
    expect(orphan.map((issue) => issue.text)).toEqual(['Transform is not connected to the trigger']);
    expect(orphan[0]?.severity).toBe('warning');
  });

  it('lists errors before warnings, then top to bottom', () => {
    const issues = editorIssues(
      doc(
        [
          trigger,
          { ...waitWith({ unit: 'seconds' }), id: 'low' },
          { ...waitWith({ unit: 'seconds' }), id: 'high' },
          { ...waitWith({ amount: 0, unit: 'seconds' }), id: 'bad' },
        ],
        [edge('trigger', 'low'), edge('trigger', 'high'), edge('trigger', 'bad')],
        { low: { x: 300, y: 200 }, high: { x: 300, y: 0 }, bad: { x: 300, y: 400 } },
      ),
    );
    expect(issues.map((issue) => [issue.severity, issue.nodeId])).toEqual([
      ['error', 'bad'],
      ['warning', 'high'],
      ['warning', 'low'],
    ]);
  });
});

describe('fieldMessage', () => {
  it('shortens messages for display under a field', () => {
    expect(fieldMessage({ code: 'missing_parameter', message: 'Required' })).toBe('Required');
    expect(fieldMessage({ code: 'missing_parameter', message: 'Add at least one' })).toBe(
      'Add at least one',
    );
    expect(fieldMessage({ code: 'invalid_pointer', message: 'x' })).toBe(
      'Points at a node that is not upstream',
    );
    expect(fieldMessage({ code: 'invalid_parameters', message: 'Too small' })).toBe('Too small');
  });
});

describe('issueTarget', () => {
  const document = doc([trigger, waitWith({ unit: 'seconds' })], [edge('trigger', 'wait')]);

  it('opens the form for parameter issues and only focuses other node issues', () => {
    expect(issueTarget({ code: 'missing_parameter', message: '', nodeId: 'wait', path: ['amount'] }, document)).toEqual({
      nodeId: 'wait',
      select: true,
      field: ['amount'],
    });
    expect(issueTarget({ code: 'unreachable', message: '', nodeId: 'wait' }, document)).toEqual({
      nodeId: 'wait',
      select: false,
    });
  });

  it('focuses the source node of an edge issue and ignores graph issues', () => {
    expect(
      issueTarget({ code: 'invalid_handle', message: '', edgeId: 'trigger->wait' }, document),
    ).toEqual({ nodeId: 'trigger', select: false });
    expect(issueTarget({ code: 'trigger_count', message: '' }, document)).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/model/issues.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement**

`model/issues.ts`:

```typescript
import { nodeDefinitions, type GraphIssue, type WorkflowNode } from '@wira/contracts';
import {
  fieldsOf,
  humanize,
  itemLabel,
  validateGraph,
  type FieldPath,
  type ParameterField,
} from '@wira/core';
import { findDefinition, nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export type IssueSeverity = 'error' | 'warning';
export interface EditorIssue extends GraphIssue {
  severity: IssueSeverity;
  text: string;
}

const WARNING_CODES = new Set(['unreachable', 'missing_parameter']);
const PARAMETER_CODES = new Set(['missing_parameter', 'invalid_parameters', 'invalid_pointer']);

export function severityOf(code: string): IssueSeverity {
  return WARNING_CODES.has(code) ? 'warning' : 'error';
}

export function isParameterIssue(issue: GraphIssue): boolean {
  return PARAMETER_CODES.has(issue.code);
}

/** What a field shows under itself. The node and field names are already on screen. */
export function fieldMessage(issue: GraphIssue): string {
  if (issue.code === 'invalid_pointer') return 'Points at a node that is not upstream';
  return issue.message;
}

interface Step {
  title: string;
  field?: ParameterField;
  /** The title replaces the one before it ("Rules" then "Rule 1" reads "Rule 1"). */
  replacesPrevious?: boolean;
}

function stepInto(field: ParameterField, key: string | number): Step {
  switch (field.kind) {
    case 'object': {
      const property = field.properties.find((item) => item.key === key);
      return property
        ? { title: property.field.title ?? humanize(property.key), field: property.field }
        : { title: String(key) };
    }
    case 'array':
      return { title: itemLabel(field.title, Number(key)), field: field.item, replacesPrevious: true };
    case 'map':
      return { title: String(key), field: field.value };
    case 'union': {
      if (key === field.discriminator) {
        return { title: field.discriminatorTitle ?? humanize(field.discriminator) };
      }
      for (const variant of field.variants) {
        const property = variant.properties.find((item) => item.key === key);
        if (property) {
          return { title: property.field.title ?? humanize(property.key), field: property.field };
        }
      }
      return { title: String(key) };
    }
    default:
      return { title: String(key) };
  }
}

function fieldTrail(node: WorkflowNode | undefined, path: FieldPath): string[] {
  const definition = node && findDefinition(node.type, node.typeVersion);
  if (!definition) return path.map(String);
  const titles: string[] = [];
  let field: ParameterField | undefined = fieldsOf(definition);
  for (const key of path) {
    if (!field) {
      titles.push(String(key));
      continue;
    }
    const step = stepInto(field, key);
    if (step.replacesPrevious) titles.pop();
    titles.push(step.title);
    field = step.field;
  }
  return titles;
}

export function describeIssue(issue: GraphIssue, document: EditorDocument): string {
  const node = issue.nodeId ? document.graph.nodes.find((item) => item.id === issue.nodeId) : undefined;
  const label = node ? nodeLabel(node) : (issue.nodeId ?? '');
  const where = [label, ...fieldTrail(node, issue.path ?? [])].join(' › ');

  switch (issue.code) {
    case 'missing_parameter':
      return issue.message === 'Add at least one'
        ? `${where}: add at least one`
        : `${where} is required`;
    case 'invalid_parameters':
      return `${where}: ${issue.message}`;
    case 'invalid_pointer':
      return `${where} points at a node that is not upstream`;
    case 'unreachable':
      return `${label} is not connected to the trigger`;
    case 'trigger_count':
      return 'The workflow needs exactly one trigger';
    case 'too_many_inputs':
      return `${label} accepts one incoming connection`;
    case 'trigger_incoming':
      return `${label} takes no incoming connection`;
    case 'delay_too_long':
      return 'Delays on one path add up to more than 7 days';
    case 'unknown_node':
      return node ? `Unknown node type ${node.type}@${node.typeVersion}` : issue.message;
    case 'invalid_handle': {
      const edge = document.graph.edges.find((item) => item.id === issue.edgeId);
      const source = edge && document.graph.nodes.find((item) => item.id === edge.source);
      return source
        ? `A connection leaves ${nodeLabel(source)} from an output it does not have`
        : issue.message;
    }
    default:
      return issue.message;
  }
}

function anchorNodeId(issue: GraphIssue, document: EditorDocument): string | undefined {
  if (issue.nodeId) return issue.nodeId;
  return document.graph.edges.find((item) => item.id === issue.edgeId)?.source;
}

/** Errors first, then warnings. Within each: graph-level issues, then top to bottom, left to right. */
export function editorIssues(document: EditorDocument): EditorIssue[] {
  const position = (issue: GraphIssue) => {
    const id = anchorNodeId(issue, document);
    return id ? document.positions[id] : undefined;
  };
  return validateGraph(document.graph, nodeDefinitions)
    .map((issue) => ({
      ...issue,
      severity: severityOf(issue.code),
      text: describeIssue(issue, document),
    }))
    .sort((left, right) => {
      if (left.severity !== right.severity) return left.severity === 'error' ? -1 : 1;
      const a = position(left);
      const b = position(right);
      if (!a || !b) return a ? 1 : b ? -1 : 0;
      return a.y - b.y || a.x - b.x;
    });
}

export interface IssueTarget {
  nodeId: string;
  /** Select the node and open its form (parameter issues only). */
  select: boolean;
  field?: FieldPath;
}

export function issueTarget(issue: GraphIssue, document: EditorDocument): IssueTarget | null {
  if (issue.nodeId) {
    return isParameterIssue(issue)
      ? { nodeId: issue.nodeId, select: true, field: issue.path ?? [] }
      : { nodeId: issue.nodeId, select: false };
  }
  const edge = issue.edgeId
    ? document.graph.edges.find((item) => item.id === issue.edgeId)
    : undefined;
  return edge ? { nodeId: edge.source, select: false } : null;
}
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/model/issues.test.ts && pnpm --filter @wira/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): describe and rank editor issues"
```

---

## Task 6: Editor store — issues, view data, undo grouping, focus, problems state

**Files:**
- Modify: `apps/web/src/features/workflows/editor/store/build-view.ts`, `editor-store.ts`, `editor-store.test.ts`, `build-view.test.ts`
- Create: `apps/web/src/features/workflows/editor/model/ancestors.ts`, `ancestors.test.ts`

**Interfaces:**
- Consumes: `editorIssues`, `EditorIssue`, `IssueSeverity` from `../model/issues`.
- Produces:
  - `EditorState` gains `issues: EditorIssue[]`, `historyEpoch: number`, and actions `focusNode(nodeId, options: { select: boolean; field?: FieldPath })`, `clearFocusField()`, `openProblems()`, `setProblemsOpen(open: boolean)`.
  - `ui.focusNodeId` is replaced by `ui.focus: { nodeId; mode: 'center' | 'reveal'; nonce } | null`; new `ui.focusField: { nodeId; path } | null`, `ui.pulse: { nodeId; nonce } | null`, `ui.problemsOpen: boolean`.
  - `buildView(document, previous?, issues?)`; workflow node data gains `issueLevel?: 'error' | 'warning'` and `issueCount?: number`; workflow edge data gains `invalid?: boolean`.
  - `ancestorsOf(document, nodeId): { id: string; label: string }[]` (upstream nodes ordered left to right).

- [ ] **Step 1: Write the failing tests**

`model/ancestors.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { ancestorsOf } from './ancestors';
import { doc, edge, node } from './test-fixtures';

describe('ancestorsOf', () => {
  const document = doc(
    [
      node('trigger', 'manual-trigger'),
      node('check', 'condition'),
      { ...node('left', 'transform'), name: 'Left branch' },
      node('right', 'delay'),
      node('merge', 'merge'),
    ],
    [
      edge('trigger', 'check'),
      edge('check', 'left', 'true'),
      edge('check', 'right', 'false'),
      edge('left', 'merge'),
      edge('right', 'merge'),
    ],
  );

  it('lists every upstream node, left to right, with labels', () => {
    expect(ancestorsOf(document, 'merge')).toEqual([
      { id: 'trigger', label: 'Manual trigger' },
      { id: 'check', label: 'Condition' },
      { id: 'left', label: 'Left branch' },
      { id: 'right', label: 'Delay' },
    ]);
  });

  it('excludes siblings and downstream nodes', () => {
    expect(ancestorsOf(document, 'left').map((item) => item.id)).toEqual(['trigger', 'check']);
    expect(ancestorsOf(document, 'trigger')).toEqual([]);
  });

  it('survives a cycle', () => {
    const loop = doc([node('a', 'transform'), node('b', 'transform')], [edge('a', 'b'), edge('b', 'a')]);
    expect(ancestorsOf(loop, 'a').map((item) => item.id)).toEqual(['b']);
  });
});
```

Append to `store/editor-store.test.ts` (it already imports `doc`, `edge`, `node`, `createEditorStore`, `vi`; `setup` takes a document):

```typescript
const withDelay = () =>
  setup(
    doc(
      [
        node('trigger', 'manual-trigger'),
        { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
      ],
      [edge('trigger', 'wait')],
    ),
  );

describe('issues', () => {
  it('derives issues on creation and after every change', () => {
    const { store } = withDelay();
    expect(store.getState().issues.map((issue) => issue.code)).toEqual(['missing_parameter']);
    const flagged = store.getState().view.nodes.find((item) => item.id === 'wait');
    expect(flagged?.type === 'workflow' && flagged.data).toMatchObject({
      issueLevel: 'warning',
      issueCount: 1,
    });

    store.getState().dispatch({
      type: 'updateParameters',
      nodeId: 'wait',
      parameters: { amount: 2, unit: 'seconds' },
      field: 'amount',
    });

    expect(store.getState().issues).toEqual([]);
    store.getState().undo();
    expect(store.getState().issues.map((issue) => issue.code)).toEqual(['missing_parameter']);
  });
});

describe('undo grouping', () => {
  const edit = (amount: number, field = 'amount') => ({
    type: 'updateParameters' as const,
    nodeId: 'wait',
    parameters: { amount, unit: 'seconds' },
    field,
  });

  it('merges consecutive edits of one field into one history entry', () => {
    const { store, save } = withDelay();
    store.getState().dispatch(edit(1));
    store.getState().dispatch(edit(12));
    store.getState().dispatch(edit(120));
    expect(store.getState().past).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(3);
    store.getState().undo();
    expect(store.getState().document.graph.nodes[1]?.parameters).toEqual({ unit: 'seconds' });
  });

  it('starts a new entry for another field, another command or a selection change', () => {
    const { store } = withDelay();
    store.getState().dispatch(edit(1));
    store.getState().dispatch(edit(2, 'unit'));
    expect(store.getState().past).toHaveLength(2);

    store.getState().dispatch({ type: 'renameNode', nodeId: 'wait', name: 'W' });
    store.getState().dispatch({ type: 'renameNode', nodeId: 'wait', name: 'Wa' });
    expect(store.getState().past).toHaveLength(3);

    store.getState().selectNode('wait');
    store.getState().dispatch({ type: 'renameNode', nodeId: 'wait', name: 'Wai' });
    expect(store.getState().past).toHaveLength(4);
  });

  it('bumps the history epoch on undo and redo only', () => {
    const { store } = withDelay();
    store.getState().dispatch(edit(1));
    expect(store.getState().historyEpoch).toBe(0);
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().historyEpoch).toBe(2);
  });
});

describe('focusNode and problems', () => {
  it('centres the node, selects it and aims at a field', () => {
    const { store } = withDelay();
    store.getState().openProblems();
    expect(store.getState().ui.problemsOpen).toBe(true);

    store.getState().focusNode('wait', { select: true, field: ['amount'] });

    const { ui } = store.getState();
    expect(ui.problemsOpen).toBe(false);
    expect(ui.selectedNodeId).toBe('wait');
    expect(ui.focus).toMatchObject({ nodeId: 'wait', mode: 'center' });
    expect(ui.focusField).toEqual({ nodeId: 'wait', path: ['amount'] });
    expect(ui.pulse?.nodeId).toBe('wait');
    const selected = store.getState().view.nodes.find((item) => item.id === 'wait');
    expect(selected?.selected).toBe(true);
  });

  it('does not select when asked only to focus, and repeats with a new nonce', () => {
    const { store } = withDelay();
    store.getState().focusNode('wait', { select: false });
    const first = store.getState().ui.focus?.nonce;
    expect(store.getState().ui.selectedNodeId).toBeNull();
    expect(store.getState().ui.focusField).toBeNull();
    store.getState().focusNode('wait', { select: false });
    expect(store.getState().ui.focus?.nonce).not.toBe(first);
  });

  it('ignores a node that does not exist and clears the field request', () => {
    const { store } = withDelay();
    store.getState().focusNode('ghost', { select: true, field: ['x'] });
    expect(store.getState().ui.focus).toBeNull();
    store.getState().focusNode('wait', { select: true, field: ['amount'] });
    store.getState().clearFocusField();
    expect(store.getState().ui.focusField).toBeNull();
  });
});
```

In the existing test `'applies a command, records history, focuses the new node and saves once'` replace `expect(state.ui.focusNodeId).toBe('delay-id-1');` with:

```typescript
    expect(state.ui.focus).toMatchObject({ nodeId: 'delay-id-1', mode: 'reveal' });
```

Append to `store/build-view.test.ts`:

```typescript
import { editorIssues } from '../model/issues';

describe('buildView issues', () => {
  it('marks nodes with their worst level and count, and edges with issues', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), { ...node('wait', 'delay'), parameters: { amount: 0, unit: 'seconds' } }],
      [edge('trigger', 'wait')],
    );
    const view = buildView(document, undefined, editorIssues(document));
    const wait = view.nodes.find((item) => item.id === 'wait');
    expect(wait?.type === 'workflow' && wait.data).toMatchObject({ issueLevel: 'error', issueCount: 1 });
    const trigger = view.nodes.find((item) => item.id === 'trigger');
    expect(trigger?.type === 'workflow' && trigger.data).not.toHaveProperty('issueLevel');
  });

  it('draws an edge with an issue as invalid', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('wait', 'delay')],
      [edge('trigger', 'wait', 'true')],
    );
    const view = buildView(document, undefined, editorIssues(document));
    const drawn = view.edges.find((item) => item.type === 'workflow');
    expect(drawn?.type === 'workflow' && drawn.data).toMatchObject({ invalid: true });
  });
});
```

(Check the head of `build-view.test.ts` for existing imports of `doc`, `edge`, `node`, `buildView`, `describe`, `expect`, `it`; add any that are missing instead of duplicating.)

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/store apps/web/src/features/workflows/editor/model/ancestors.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`model/ancestors.ts`:

```typescript
import { nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export interface AncestorOption {
  id: string;
  label: string;
}

/** Every node upstream of `nodeId`, left to right: what a pointer in this node may refer to. */
export function ancestorsOf(document: EditorDocument, nodeId: string): AncestorOption[] {
  const parents = new Map<string, string[]>();
  for (const edge of document.graph.edges) {
    const list = parents.get(edge.target) ?? [];
    list.push(edge.source);
    parents.set(edge.target, list);
  }
  const found = new Set<string>();
  const stack = [...(parents.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || id === nodeId || found.has(id)) continue;
    found.add(id);
    stack.push(...(parents.get(id) ?? []));
  }
  const x = (id: string) => document.positions[id]?.x ?? 0;
  const y = (id: string) => document.positions[id]?.y ?? 0;
  return document.graph.nodes
    .filter((item) => found.has(item.id))
    .sort((a, b) => x(a.id) - x(b.id) || y(a.id) - y(b.id))
    .map((item) => ({ id: item.id, label: nodeLabel(item) }));
}
```

`store/build-view.ts`: change the imports and the first part:

```typescript
import { MarkerType, type Edge, type EdgeMarker, type Node } from '@xyflow/react';
import { ADD_BUTTON_SIZE, NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import type { EditorIssue, IssueSeverity } from '../model/issues';
import { branchLabel, openOutputs } from '../model/outputs';
import { placeholderCenter } from '../model/placement';
import type { AddTarget, EditorDocument, XYPosition } from '../model/types';

export type WorkflowFlowNode = Node<
  { nodeType: string; name?: string; issueLevel?: IssueSeverity; issueCount?: number },
  'workflow'
>;
```

and `export type WorkflowFlowEdge = Edge<{ branchLabel?: string; invalid?: boolean }, 'workflow'>;`.

Change the `buildView` signature to `buildView(document: EditorDocument, previous?: EditorView, issues: readonly EditorIssue[] = []): EditorView`. After the `previousEdges` map add:

```typescript
  const byNode = new Map<string, { level: IssueSeverity; count: number }>();
  const invalidEdges = new Set<string>();
  for (const issue of issues) {
    if (issue.edgeId) invalidEdges.add(issue.edgeId);
    if (!issue.nodeId) continue;
    const entry = byNode.get(issue.nodeId);
    byNode.set(issue.nodeId, {
      level: issue.severity === 'error' || entry?.level === 'error' ? 'error' : 'warning',
      count: (entry?.count ?? 0) + 1,
    });
  }
```

In the workflow node mapper, replace the `data:` line with:

```typescript
      data: {
        nodeType: item.type,
        ...(item.name ? { name: item.name } : {}),
        ...issueData(byNode.get(item.id)),
      },
```

and add at module level:

```typescript
function issueData(entry: { level: IssueSeverity; count: number } | undefined) {
  return entry ? { issueLevel: entry.level, issueCount: entry.count } : {};
}
```

In the workflow edge mapper replace `data: label ? { branchLabel: label } : {},` with:

```typescript
      data: {
        ...(label ? { branchLabel: label } : {}),
        ...(invalidEdges.has(item.id) ? { invalid: true } : {}),
      },
```

`store/editor-store.ts` (replace the whole file):

```typescript
import type { WorkflowGraph } from '@wira/contracts';
import type { FieldPath } from '@wira/core';
import {
  applyEdgeChanges,
  applyNodeChanges,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyCommand, type EditorCommand } from '../model/commands';
import { withFallbackPositions } from '../model/fallback-layout';
import { editorIssues, type EditorIssue } from '../model/issues';
import { isOpenOutput } from '../model/outputs';
import type { AddTarget, EditorDocument, XYPosition } from '../model/types';
import {
  buildView,
  movePlaceholders,
  type EditorFlowEdge,
  type EditorFlowNode,
  type EditorView,
} from './build-view';

export const HISTORY_LIMIT = 50;

export interface EditorSnapshot {
  id: string;
  graph: WorkflowGraph;
  positions: Record<string, XYPosition>;
}

export interface EditorDeps {
  /** Called after every accepted change, undo and redo; must not throw. */
  save: (document: EditorDocument) => void;
  createId?: () => string;
}

/** Asks the canvas to move: `reveal` pans only when the node is off screen, `center` always centres. */
export interface FocusRequest {
  nodeId: string;
  mode: 'center' | 'reveal';
  nonce: number;
}

export interface FocusFieldRequest {
  nodeId: string;
  path: FieldPath;
}

export interface EditorUiState {
  selectedNodeId: string | null;
  palette: { open: boolean; target: AddTarget | null };
  pendingDeleteNodeId: string | null;
  focus: FocusRequest | null;
  focusField: FocusFieldRequest | null;
  /** The node to highlight once; never cleared, only replaced (the nonce restarts the animation). */
  pulse: { nodeId: string; nonce: number } | null;
  problemsOpen: boolean;
}

export interface EditorState {
  workflowId: string;
  document: EditorDocument;
  past: EditorDocument[];
  future: EditorDocument[];
  view: EditorView;
  issues: EditorIssue[];
  /** Incremented by undo and redo; keys local form drafts so they reset. */
  historyEpoch: number;
  ui: EditorUiState;
  dispatch: (command: EditorCommand) => boolean;
  undo: () => void;
  redo: () => void;
  onNodesChange: (changes: NodeChange<EditorFlowNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<EditorFlowEdge>[]) => void;
  selectNode: (nodeId: string | null) => void;
  openPalette: (target?: AddTarget | null) => void;
  closePalette: () => void;
  addFromPalette: (nodeType: string) => void;
  requestDelete: (nodeId: string) => void;
  cancelDelete: () => void;
  confirmDelete: () => void;
  clearFocus: () => void;
  focusNode: (nodeId: string, options: { select: boolean; field?: FieldPath }) => void;
  clearFocusField: () => void;
  openProblems: () => void;
  setProblemsOpen: (open: boolean) => void;
}

export type EditorStore = StoreApi<EditorState>;

type HistoryState = Pick<EditorState, 'document' | 'past' | 'future'>;

function withSelection(view: EditorView, nodeId: string | null): EditorView {
  return {
    ...view,
    nodes: view.nodes.map((item) =>
      Boolean(item.selected) === (item.id === nodeId)
        ? item
        : { ...item, selected: item.id === nodeId },
    ),
  };
}

/** Consecutive commands with the same key share one history entry (typing in one field). */
function groupKey(command: EditorCommand): string | null {
  switch (command.type) {
    case 'updateParameters':
      return `params:${command.nodeId}:${command.field}`;
    case 'renameNode':
      return `name:${command.nodeId}`;
    default:
      return null;
  }
}

export function createEditorStore(initial: EditorSnapshot, deps: EditorDeps): EditorStore {
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const document = withFallbackPositions({ graph: initial.graph, positions: initial.positions });
  const initialIssues = editorIssues(document);
  let nonce = 0;
  let lastGroup: string | null = null;

  return createStore<EditorState>()((set, get) => {
    /** Applies a new history state, rebuilds the view and issues, drops UI state that points at removed nodes, and saves. */
    function commit(
      next: HistoryState,
      focusNodeId?: string | null,
      bumpEpoch = false,
    ): void {
      const issues = editorIssues(next.document);
      set((state) => {
        const nodeIds = new Set(next.document.graph.nodes.map((item) => item.id));
        const keep = (id: string | null) => (id !== null && nodeIds.has(id) ? id : null);
        const { target } = state.ui.palette;
        const focus: FocusRequest | null =
          focusNodeId === undefined
            ? state.ui.focus && nodeIds.has(state.ui.focus.nodeId)
              ? state.ui.focus
              : null
            : focusNodeId !== null && nodeIds.has(focusNodeId)
              ? { nodeId: focusNodeId, mode: 'reveal', nonce: ++nonce }
              : null;
        return {
          ...next,
          issues,
          historyEpoch: state.historyEpoch + (bumpEpoch ? 1 : 0),
          view: buildView(next.document, state.view, issues),
          ui: {
            ...state.ui,
            selectedNodeId: keep(state.ui.selectedNodeId),
            pendingDeleteNodeId: keep(state.ui.pendingDeleteNodeId),
            focus,
            focusField:
              state.ui.focusField && nodeIds.has(state.ui.focusField.nodeId)
                ? state.ui.focusField
                : null,
            pulse: state.ui.pulse && nodeIds.has(state.ui.pulse.nodeId) ? state.ui.pulse : null,
            palette: {
              open: state.ui.palette.open,
              target: target && isOpenOutput(next.document, target) ? target : null,
            },
          },
        };
      });
      deps.save(next.document);
    }

    return {
      workflowId: initial.id,
      document,
      past: [],
      future: [],
      view: buildView(document, undefined, initialIssues),
      issues: initialIssues,
      historyEpoch: 0,
      ui: {
        selectedNodeId: null,
        palette: { open: true, target: null },
        pendingDeleteNodeId: null,
        focus: null,
        focusField: null,
        pulse: null,
        problemsOpen: false,
      },

      dispatch: (command) => {
        const state = get();
        const next = applyCommand(state.document, command, createId);
        if (next === state.document) {
          // A drag that snaps back to the same cell still moved the view node.
          if (command.type === 'moveNode') set({ view: buildView(state.document, state.view, state.issues) });
          return false;
        }
        const group = groupKey(command);
        const merge = group !== null && group === lastGroup && state.past.length > 0;
        lastGroup = group;
        commit(
          {
            document: next,
            past: merge ? state.past : [...state.past, state.document].slice(-HISTORY_LIMIT),
            future: [],
          },
          command.type === 'addNode' ? (next.graph.nodes.at(-1)?.id ?? null) : undefined,
        );
        return true;
      },

      undo: () => {
        const { past, future, document: current } = get();
        const previous = past.at(-1);
        if (!previous) return;
        lastGroup = null;
        commit({ document: previous, past: past.slice(0, -1), future: [current, ...future] }, undefined, true);
      },

      redo: () => {
        const { past, future, document: current } = get();
        const [next, ...rest] = future;
        if (!next) return;
        lastGroup = null;
        commit(
          { document: next, past: [...past, current].slice(-HISTORY_LIMIT), future: rest },
          undefined,
          true,
        );
      },

      onNodesChange: (changes) => {
        const relevant = changes.filter(
          (change) =>
            change.type === 'position' || change.type === 'dimensions' || change.type === 'select',
        );
        if (relevant.length === 0) return;
        if (relevant.some((change) => change.type === 'select')) lastGroup = null;
        set((state) => {
          let nodes = applyNodeChanges(relevant, state.view.nodes);
          for (const change of relevant) {
            if (change.type === 'position' && change.position) {
              nodes = movePlaceholders(nodes, change.id, change.position);
            }
          }
          const selectionChanged = relevant.some((change) => change.type === 'select');
          const selectedNodeId = selectionChanged
            ? (nodes.find((item) => item.type === 'workflow' && item.selected)?.id ?? null)
            : state.ui.selectedNodeId;
          return { view: { ...state.view, nodes }, ui: { ...state.ui, selectedNodeId } };
        });
      },

      onEdgesChange: (changes) => {
        const relevant = changes.filter((change) => change.type === 'select');
        if (relevant.length === 0) return;
        set((state) => ({
          view: { ...state.view, edges: applyEdgeChanges(relevant, state.view.edges) },
        }));
      },

      selectNode: (nodeId) => {
        lastGroup = null;
        set((state) => ({
          view: withSelection(state.view, nodeId),
          ui: { ...state.ui, selectedNodeId: nodeId },
        }));
      },

      openPalette: (target = null) => {
        lastGroup = null;
        set((state) => ({
          view: withSelection(state.view, null),
          ui: { ...state.ui, selectedNodeId: null, palette: { open: true, target } },
        }));
      },

      closePalette: () =>
        set((state) => ({ ui: { ...state.ui, palette: { open: false, target: null } } })),

      addFromPalette: (nodeType) => {
        const { target } = get().ui.palette;
        get().dispatch(
          target
            ? { type: 'addNode', nodeType, attachTo: target }
            : { type: 'addNode', nodeType, autoConnect: true },
        );
        set((state) => ({ ui: { ...state.ui, palette: { ...state.ui.palette, target: null } } }));
      },

      requestDelete: (nodeId) =>
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: nodeId } })),

      cancelDelete: () => set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } })),

      confirmDelete: () => {
        const nodeId = get().ui.pendingDeleteNodeId;
        set((state) => ({ ui: { ...state.ui, pendingDeleteNodeId: null } }));
        if (nodeId) get().dispatch({ type: 'deleteNode', nodeId });
      },

      clearFocus: () => set((state) => ({ ui: { ...state.ui, focus: null } })),

      focusNode: (nodeId, options) => {
        if (!get().document.graph.nodes.some((item) => item.id === nodeId)) return;
        lastGroup = null;
        nonce += 1;
        set((state) => ({
          view: options.select ? withSelection(state.view, nodeId) : state.view,
          ui: {
            ...state.ui,
            selectedNodeId: options.select ? nodeId : state.ui.selectedNodeId,
            focus: { nodeId, mode: 'center', nonce },
            focusField:
              options.select && options.field ? { nodeId, path: options.field } : null,
            pulse: { nodeId, nonce },
            problemsOpen: false,
          },
        }));
      },

      clearFocusField: () => set((state) => ({ ui: { ...state.ui, focusField: null } })),

      openProblems: () => set((state) => ({ ui: { ...state.ui, problemsOpen: true } })),

      setProblemsOpen: (open) => set((state) => ({ ui: { ...state.ui, problemsOpen: open } })),
    };
  });
}
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web && pnpm --filter @wira/web typecheck`
Expected: unit tests PASS. The typechecker will report `ui.focusNodeId` readers in `canvas/workflow-canvas.tsx` (`FocusNewNode`); leave that error for Task 7, but if `pnpm --filter @wira/web typecheck` is part of the pre-commit hook for this commit, do Task 7 Step 3's `FocusNewNode` replacement now and commit both together.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): derive issues in the editor store and group undo per field"
```

---

## Task 7: Canvas — issue borders, badge, invalid edge, pulse, centring

**Files:**

- Modify: `apps/web/src/index.css`
- Modify: `apps/web/src/features/workflows/editor/canvas/{node-card,workflow-node,workflow-edge,workflow-canvas}.tsx`, `canvas.css`
- Modify (test): `apps/web/src/features/workflows/editor/canvas/workflow-canvas.test.tsx`

**Interfaces:**

- Consumes: `data.issueLevel`, `data.issueCount` (workflow node data), `data.invalid` (workflow edge data), `ui.pulse`, `ui.focus`, `clearFocus` (Task 6).
- Produces: a node with problems shows a coloured border and a count badge (`role="img"`, `aria-label` `"1 problem"` or `"N problems"`); an edge with an issue gets class `edge-invalid`; `FocusNode` implements `ui.focus` (`reveal` pans only when off screen; `center` always centres).

- [ ] **Step 1: Write the failing test**

Add to `describe('WorkflowCanvas', ...)` in `canvas/workflow-canvas.test.tsx`:

```tsx
  it('marks a node that has problems with a count badge', async () => {
    renderCanvas(
      doc(
        [node('trigger', 'manual-trigger'), { ...node('wait', 'delay'), parameters: { unit: 'seconds' } }],
        [edge('trigger', 'wait')],
      ),
    );

    expect(await screen.findByRole('img', { name: '1 problem' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /problems$/ })).toBeNull();
  });

  it('shows no badge on a node without problems', async () => {
    renderCanvas(twoNodes());
    await screen.findByText('Condition');
    // The condition has no rules yet (a warning); the trigger has none.
    expect(screen.getAllByRole('img', { name: /problem/ })).toHaveLength(1);
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/canvas/workflow-canvas.test.tsx`
Expected: FAIL (no element with role `img` and name `1 problem`). If the file does not compile because `FocusNewNode` still reads `ui.focusNodeId`, continue: Step 3 fixes it.

- [ ] **Step 3: Implement**

`apps/web/src/index.css`: next to `--color-danger: var(--danger);` add `--color-warning: var(--warning);`, and next to `--danger: #ef4444;` add `--warning: #f59e0b;`.

`canvas/node-card.tsx` (replace the whole file):

```tsx
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { NODE_HEIGHT, NODE_WIDTH } from '../model/geometry';
import type { IssueSeverity } from '../model/issues';

export function NodeCard({
  nodeType,
  name,
  selected = false,
  issueLevel,
  className,
}: {
  nodeType: string;
  name?: string;
  selected?: boolean;
  issueLevel?: IssueSeverity | undefined;
  className?: string;
}) {
  const { label, icon: Icon } = getNodePresentation(nodeType);
  return (
    <div
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      className={cn(
        'flex items-center gap-3 rounded-card border bg-(image:--node-surface) px-3 text-label-primary shadow-sm',
        issueLevel === 'error'
          ? 'border-danger'
          : issueLevel === 'warning'
            ? 'border-warning'
            : 'border-(--node-border)',
        selected && 'shadow-node',
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name ?? label}</span>
    </div>
  );
}
```

`canvas/workflow-node.tsx`: replace the component body's `NodeCard` line and add the badge and the pulse. Full new body:

```tsx
export function WorkflowNode({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const requestDelete = useEditorStore((state) => state.requestDelete);
  const pulse = useEditorStore((state) =>
    state.ui.pulse?.nodeId === id ? state.ui.pulse.nonce : 0,
  );
  const spec = getNodeSpec(data.nodeType);
  const label = data.name ?? getNodePresentation(data.nodeType).label;
  const count = data.issueCount ?? 1;

  return (
    <div className="group relative">
      {spec.deletable ? (
        <div
          className={cn(
            'absolute right-0 bottom-full pb-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100',
            selected && 'opacity-100',
          )}
        >
          <Button
            variant="secondary"
            size="icon"
            aria-label={`Delete ${label}`}
            className="nodrag nokey size-7"
            onClick={() => requestDelete(id)}
          >
            <Trash className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <NodeCard
        nodeType={data.nodeType}
        name={data.name}
        selected={selected}
        issueLevel={data.issueLevel}
      />

      {pulse > 0 ? (
        // The key restarts the animation for every new request on the same node.
        <span key={pulse} aria-hidden="true" className="node-pulse absolute inset-0 rounded-card" />
      ) : null}

      {data.issueLevel ? (
        <span
          role="img"
          aria-label={`${count} ${count === 1 ? 'problem' : 'problems'}`}
          className={cn(
            'pointer-events-none absolute -top-2 -left-2 flex size-5 items-center justify-center rounded-full text-[11px] font-semibold text-label-inverse',
            data.issueLevel === 'error' ? 'bg-danger' : 'bg-warning',
          )}
        >
          {count}
        </span>
      ) : null}

      {spec.inputs === 1 ? (
        <Handle type="target" position={Position.Left} className="workflow-handle" />
      ) : null}
      {spec.outputs.map((handle) => (
        <Handle
          key={handle ?? 'output'}
          type="source"
          position={Position.Right}
          id={handle ?? undefined}
          style={{ top: `${handleFraction(handle) * 100}%` }}
          className="workflow-handle"
        />
      ))}
    </div>
  );
}
```

The badge sits top-left so it does not cover the delete button, which sits above the top-right corner.

`canvas/workflow-edge.tsx`: change the `BaseEdge` line to

```tsx
        <BaseEdge
          id={id}
          path={path}
          markerEnd={markerEnd}
          className={data?.invalid ? 'edge-invalid' : undefined}
        />
```

`canvas/canvas.css`: append

```css
.workflow-canvas .react-flow__edge-path.edge-invalid {
  stroke: var(--danger);
}

@keyframes node-pulse {
  from {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent);
  }
  to {
    box-shadow: 0 0 0 16px transparent;
  }
}

.workflow-canvas .node-pulse {
  pointer-events: none;
  animation: node-pulse 1s ease-out 1;
}
```

`canvas/workflow-canvas.tsx`:

1. In the `@xyflow/react` import add `useStoreApi,` (after `useReactFlow,`).
2. Replace `<FocusNewNode />` in the JSX with `<FocusNode />`.
3. Above the component functions add the constants

```tsx
/** The details panel opens in the same update and narrows the canvas; wait for the resize. */
const CENTER_DELAY_MS = 60;
const MIN_FOCUS_ZOOM = 0.75;
```

4. Replace the whole `FocusNewNode` function with:

```tsx
/** Moves the viewport for `ui.focus`: pan when a new node is off screen, centre for the problems list. */
function FocusNode() {
  const focus = useEditorStore((state) => state.ui.focus);
  const clearFocus = useEditorStore((state) => state.clearFocus);
  const editor = useEditorStoreApi();
  const flow = useStoreApi();
  const { getViewport, setViewport, setCenter } = useReactFlow();

  useEffect(() => {
    if (!focus) return;
    const apply = () => {
      const position = editor.getState().document.positions[focus.nodeId];
      // Read the size now: opening the details panel changes it after the request.
      const { width, height } = flow.getState();
      if (position && width > 0 && height > 0) {
        if (focus.mode === 'center') {
          void setCenter(position.x + NODE_WIDTH / 2, position.y + NODE_HEIGHT / 2, {
            zoom: Math.max(getViewport().zoom, MIN_FOCUS_ZOOM),
            duration: 300,
          });
        } else {
          const next = bringIntoView(position, getViewport(), { width, height });
          if (next) void setViewport(next, { duration: 200 });
        }
      }
      clearFocus();
    };

    if (focus.mode === 'reveal') {
      apply();
      return;
    }
    const timer = window.setTimeout(apply, CENTER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [clearFocus, editor, flow, focus, getViewport, setCenter, setViewport]);

  return null;
}
```

Update the existing store test mentioned in Task 6 if it was not already changed (`ui.focusNodeId` no longer exists).

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor && pnpm --filter @wira/web typecheck`
Expected: PASS. The second new test relies on the Condition fixture having empty parameters, which produces `missing_parameter` warnings on that node only: exactly one badge. If it renders two badges, the trigger has an issue; check `editorIssues` for the fixture.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): show problems on the canvas and centre the focused node"
```

---

## Task 8: Form building blocks — codecs and UI primitives

**Files:**

- Create: `apps/web/src/features/workflows/editor/details/parameters/codecs.ts`
- Create (test): `apps/web/src/features/workflows/editor/details/parameters/codecs.test.ts`
- Create: `apps/web/src/components/ui/select.tsx`, `apps/web/src/components/ui/textarea.tsx`

**Interfaces:**

- Produces (codecs):
  - `encodePointer(nodeId: string, path: string): string` and `decodePointer(pointer: unknown): { nodeId: string; path: string }`.
  - `parseNumberText(text: string, integer: boolean): { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'ok'; value: number }`.
  - `parseJsonText(text: string): JsonValue | undefined`, `formatJsonValue(value: unknown): string`, `jsonTag(value: JsonValue | undefined): string | null`.
- Produces (primitives): `Select` (native `<select>` with a caret; passes every prop through), `Textarea`.

- [ ] **Step 1: Write the failing test**

`details/parameters/codecs.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import {
  decodePointer,
  encodePointer,
  formatJsonValue,
  jsonTag,
  parseJsonText,
  parseNumberText,
} from './codecs';

describe('pointer codec', () => {
  it('builds /<nodeId>/<path> and drops empty segments', () => {
    expect(encodePointer('trigger-1', 'body/email')).toBe('/trigger-1/body/email');
    expect(encodePointer('trigger-1', '')).toBe('/trigger-1');
    expect(encodePointer('n', 'a//b/')).toBe('/n/a/b');
  });

  it('escapes ~ and / inside segments', () => {
    expect(encodePointer('a/b', 'x~y')).toBe('/a~1b/x~0y');
  });

  it('splits a pointer into node and path', () => {
    expect(decodePointer('/trigger-1/body/email')).toEqual({ nodeId: 'trigger-1', path: 'body/email' });
    expect(decodePointer('/a~1b/x~0y')).toEqual({ nodeId: 'a/b', path: 'x~y' });
    expect(decodePointer('/trigger-1')).toEqual({ nodeId: 'trigger-1', path: '' });
  });

  it('treats anything that is not a pointer as empty', () => {
    expect(decodePointer(undefined)).toEqual({ nodeId: '', path: '' });
    expect(decodePointer('nope')).toEqual({ nodeId: '', path: '' });
    expect(decodePointer(3)).toEqual({ nodeId: '', path: '' });
  });
});

describe('parseNumberText', () => {
  it('reads numbers and ignores surrounding spaces', () => {
    expect(parseNumberText(' 12 ', true)).toEqual({ kind: 'ok', value: 12 });
    expect(parseNumberText('1.5', false)).toEqual({ kind: 'ok', value: 1.5 });
  });

  it('reports empty text as empty', () => {
    expect(parseNumberText('  ', true)).toEqual({ kind: 'empty' });
  });

  it('rejects text that is not a number, and fractions for integers', () => {
    expect(parseNumberText('abc', true)).toEqual({ kind: 'invalid', message: 'Enter a whole number' });
    expect(parseNumberText('1.5', true)).toEqual({ kind: 'invalid', message: 'Enter a whole number' });
    expect(parseNumberText('abc', false)).toEqual({ kind: 'invalid', message: 'Enter a number' });
  });
});

describe('JSON value codec', () => {
  it('stores valid JSON parsed and anything else as text', () => {
    expect(parseJsonText('18')).toBe(18);
    expect(parseJsonText('true')).toBe(true);
    expect(parseJsonText('"18"')).toBe('18');
    expect(parseJsonText('null')).toBeNull();
    expect(parseJsonText('[1]')).toEqual([1]);
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText('hello')).toBe('hello');
    expect(parseJsonText('18abc')).toBe('18abc');
  });

  it('treats empty text as unset', () => {
    expect(parseJsonText('')).toBeUndefined();
    expect(parseJsonText('   ')).toBeUndefined();
  });

  it('formats a stored value so that it reads back the same', () => {
    expect(formatJsonValue(undefined)).toBe('');
    expect(formatJsonValue('hello')).toBe('hello');
    expect(formatJsonValue('18')).toBe('"18"');
    expect(formatJsonValue('')).toBe('""');
    expect(formatJsonValue(18)).toBe('18');
    expect(formatJsonValue({ a: 1 })).toBe('{"a":1}');
    for (const value of ['hello', '18', '', 18, true, null, { a: [1] }]) {
      expect(parseJsonText(formatJsonValue(value))).toEqual(value);
    }
  });

  it('names how the text was read', () => {
    expect(jsonTag(undefined)).toBeNull();
    expect(jsonTag(null)).toBe('empty');
    expect(jsonTag('x')).toBe('text');
    expect(jsonTag(1)).toBe('number');
    expect(jsonTag(true)).toBe('true/false');
    expect(jsonTag([])).toBe('list');
    expect(jsonTag({})).toBe('object');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/details/parameters/codecs.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

`details/parameters/codecs.ts`:

```typescript
import type { JsonValue } from '@wira/contracts';

const escapeSegment = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');
const unescapeSegment = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~');

/** `/<nodeId>/<segments...>`; the path is what the user types, separated by `/`. */
export function encodePointer(nodeId: string, path: string): string {
  const segments = path.split('/').filter((segment) => segment !== '');
  return ['', nodeId, ...segments].map(escapeSegment).join('/');
}

export function decodePointer(pointer: unknown): { nodeId: string; path: string } {
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) return { nodeId: '', path: '' };
  const [nodeId = '', ...rest] = pointer.slice(1).split('/').map(unescapeSegment);
  return { nodeId, path: rest.join('/') };
}

export type NumberText =
  | { kind: 'empty' }
  | { kind: 'invalid'; message: string }
  | { kind: 'ok'; value: number };

export function parseNumberText(text: string, integer: boolean): NumberText {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  const value = Number(trimmed);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    return { kind: 'invalid', message: integer ? 'Enter a whole number' : 'Enter a number' };
  }
  return { kind: 'ok', value };
}

/** Valid JSON is stored parsed; anything else is stored as the text typed. Empty means unset. */
export function parseJsonText(text: string): JsonValue | undefined {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

/** The text that `parseJsonText` turns back into `value`. */
export function formatJsonValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') {
    return parseJsonText(value) === value ? value : JSON.stringify(value);
  }
  return JSON.stringify(value);
}

export function jsonTag(value: JsonValue | undefined): string | null {
  if (value === undefined) return null;
  if (value === null) return 'empty';
  if (Array.isArray(value)) return 'list';
  switch (typeof value) {
    case 'string':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'true/false';
    default:
      return 'object';
  }
}
```

`apps/web/src/components/ui/select.tsx`:

```tsx
import { CaretDown } from '@phosphor-icons/react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/** A native select: it behaves the same in every browser and in tests. */
export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select
        data-slot="select"
        className={cn(
          'h-9 w-full appearance-none rounded-control border border-stroke-strong bg-surface-raised pr-8 pl-3 text-sm text-label-primary',
          'outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20 disabled:opacity-50',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <CaretDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-label-tertiary"
        aria-hidden="true"
      />
    </div>
  );
}
```

`apps/web/src/components/ui/textarea.tsx`:

```tsx
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-9 w-full resize-y rounded-control border border-stroke-strong bg-surface-raised px-3 py-2 text-sm text-label-primary',
        'outline-none placeholder:text-label-tertiary focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20',
        className,
      )}
      {...props}
    />
  );
}
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/details/parameters/codecs.test.ts && pnpm --filter @wira/web typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): add form codecs and select and textarea primitives"
```

---

## Task 9: Parameter forms and the details panel

**Revision 2026-10-15 (read first; it overrides the code and tests below).** Apply instead of per-change commits, per spec section 5 ("Save model"):

- `ParameterContext` carries `change(path, value)` that writes to a **draft** (`setAtPath` on the draft, never `store.dispatch`), the draft-derived `issues`, and `setBlocking(key: string, blocking: boolean)`. Widgets that keep unwritable local text (number parse failure, unsupported-JSON parse failure, duplicate map key) call `setBlocking(pathKey(path), true)` while they hold it and `false` otherwise (also on unmount).
- The panel owns the draft: `useState` initialised from `node.name` and `node.parameters`, inside a component keyed by `${node.id}:${historyEpoch}`, so node switches, closing and undo/redo discard it. `ParameterForm` receives `draft` and `onChange` props instead of reading and dispatching through the store.
- The panel renders a `<form onSubmit>` with a footer: **Apply** (`type="submit"`, disabled when the draft deep-equals the applied name and parameters, or any widget is blocking) and **Revert** (`type="button"`, resets the draft and clears blocking state by remounting through a local key). A small "Unapplied changes" note (`role="status"`) shows while dirty. Unknown node types render no footer.
- Apply dispatches `renameNode` when the trimmed name changed, then `updateParameters { nodeId, parameters }` when the parameters changed. Neither command has a `field` property.
- Field errors inside the form come from `editorIssues` run on `applyCommand(document, { type: 'updateParameters', nodeId, parameters: draft })` (memoized on `[document, draft]`); the panel's node-level problem list uses the store's applied `issues`. Pointer ancestors come from the applied document.
- Tests: replace "dispatches on change" assertions with: typing changes nothing in `getStore().getState().document` until Apply; Apply writes once and an undo reverts the whole Apply; Enter submits; Revert restores; a blocking widget disables Apply and clears when fixed; selecting another node discards the draft; `ui.focusField` still focuses the field. Keep every existing rendering, pointer, union, map and focus test, adding an Apply click where the old test relied on the store changing.

**Files:**

- Create: `apps/web/src/features/workflows/editor/details/parameters/parameter-context.ts`
- Create: `.../details/parameters/inputs.tsx` (scalar widgets), `.../details/parameters/fields.tsx` (field renderer), `.../details/parameters/parameter-form.tsx`
- Modify (replace): `apps/web/src/features/workflows/editor/details/node-details-panel.tsx`
- Create (test): `apps/web/src/features/workflows/editor/details/node-details-panel.test.tsx`

**Interfaces:**

- Consumes: `fieldsOf`, the `ParameterField` model types, `setAtPath`, `initialValue`, `humanize`, `itemLabel`, `singular`, `samePath`, `pathKey`, `isRecord` (`@wira/core`); `ancestorsOf`; `fieldMessage`, `isParameterIssue`; the store's `dispatch`, `issues`, `historyEpoch`, `ui.focusField`, `clearFocusField`.
- Produces: `<ParameterForm node field draft onChange />` (see the revision above), which renders `field` (the definition's object field) against the draft and never dispatches; widgets carry `data-field-path={pathKey(path)}`; the panel focuses the element for `ui.focusField` (falling back to the nearest ancestor path).

- [ ] **Step 1: Write the failing tests**

`details/node-details-panel.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { NodeDetailsPanel } from './node-details-panel';

afterEach(cleanup);

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderPanel(graph: ReturnType<typeof doc>, selected: string) {
  let store: EditorStore | undefined;
  render(
    <EditorStoreProvider initial={{ id: 'workflow-1', ...graph }} deps={{ save: vi.fn() }}>
      <NodeDetailsPanel />
      <StoreProbe
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  const getStore = (): EditorStore => {
    if (!store) throw new Error('store probe has not run');
    return store;
  };
  act(() => getStore().getState().selectNode(selected));
  return {
    getStore,
    parameters: (id: string) =>
      getStore()
        .getState()
        .document.graph.nodes.find((item) => item.id === id)?.parameters,
  };
}

const delayGraph = () =>
  doc(
    [node('trigger', 'manual-trigger'), { ...node('wait', 'delay'), parameters: { unit: 'seconds' } }],
    [edge('trigger', 'wait')],
  );

const transformGraph = () =>
  doc(
    [node('trigger', 'manual-trigger'), { ...node('pick', 'transform'), parameters: { fields: {} } }],
    [edge('trigger', 'pick')],
  );

const conditionGraph = () =>
  doc(
    [
      node('trigger', 'manual-trigger'),
      { ...node('check', 'condition'), parameters: { combinator: 'all', rules: [] } },
    ],
    [edge('trigger', 'check')],
  );

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('NodeDetailsPanel', () => {
  it('shows nothing without a selection', () => {
    render(
      <EditorStoreProvider initial={{ id: 'workflow-1', ...delayGraph() }} deps={{ save: vi.fn() }}>
        <NodeDetailsPanel />
      </EditorStoreProvider>,
    );
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
  });

  it('renames the node and removes the name when it is cleared', () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    change('Name', 'Cool down');
    expect(getStore().getState().document.graph.nodes.find((item) => item.id === 'wait')?.name).toBe(
      'Cool down',
    );
    expect(screen.getByRole('heading', { name: 'Cool down' })).toBeTruthy();
    change('Name', '');
    expect(
      getStore().getState().document.graph.nodes.find((item) => item.id === 'wait'),
    ).not.toHaveProperty('name');
  });

  it('says there are no settings for a node without parameters', () => {
    renderPanel(
      doc(
        [node('trigger', 'manual-trigger'), node('join', 'merge')],
        [edge('trigger', 'join')],
      ),
      'join',
    );
    expect(screen.getByText('No settings')).toBeTruthy();
  });

  it('shows the parameters of an unknown node type read-only', () => {
    renderPanel(
      doc([node('trigger', 'manual-trigger'), { ...node('odd', 'mystery'), parameters: { a: 1 } }], []),
      'odd',
    );
    expect(screen.getByText(/not available in this version/)).toBeTruthy();
    expect(screen.getByText(/"a": 1/)).toBeTruthy();
  });
});

describe('Delay form', () => {
  it('warns about a missing amount, then stores what is typed', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    expect(screen.getByText('Required')).toBeTruthy();

    change('Amount', '12');

    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 12 });
    expect(screen.queryByText('Required')).toBeNull();
  });

  it('keeps the old value and explains text that is not a whole number', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '12');
    change('Amount', '1.5');

    expect(screen.getByText('Enter a whole number')).toBeTruthy();
    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 12 });
  });

  it('unsets the amount when the field is cleared', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '12');
    change('Amount', '');

    expect(parameters('wait')).toEqual({ unit: 'seconds' });
    expect(screen.getByText('Required')).toBeTruthy();
  });

  it('stores the unit and reports a delay that is too long on the form', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '8');
    change('Unit', 'days');

    expect(parameters('wait')).toEqual({ unit: 'days', amount: 8 });
    expect(screen.getByText('A delay can be at most 7 days')).toBeTruthy();
  });

  it('puts the cursor in the field named by a focus request', async () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    act(() => getStore().getState().focusNode('wait', { select: true, field: ['amount'] }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
    expect(getStore().getState().ui.focusField).toBeNull();
  });

  it('falls back to the nearest field that exists', async () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    act(() =>
      getStore().getState().focusNode('wait', { select: true, field: ['amount', 'deeper', 'still'] }),
    );

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
  });
});

describe('Transform form', () => {
  it('adds a named field and picks its source from the upstream nodes', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');

    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    // Nothing is stored until the row has a value.
    expect(parameters('pick')).toEqual({ fields: {} });

    change('email value', 'trigger');
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger' } });

    change('email value path', 'body/email');
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger/body/email' } });
  });

  it('renames a field and keeps its value', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');

    change('Fields name 1', 'mail');

    expect(parameters('pick')).toEqual({ fields: { mail: '/trigger' } });
  });

  it('does not store a name that another row uses', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 2', 'email');

    expect(screen.getByText('Name already used')).toBeTruthy();
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger' } });
  });

  it('removes a field', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');

    fireEvent.click(screen.getByRole('button', { name: 'Remove email' }));

    expect(parameters('pick')).toEqual({ fields: {} });
    expect(screen.queryByLabelText('Fields name 1')).toBeNull();
  });

  it('asks to connect the node when nothing is upstream', () => {
    renderPanel(
      doc(
        [node('trigger', 'manual-trigger'), { ...node('pick', 'transform'), parameters: { fields: {} } }],
        [],
      ),
      'pick',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');

    const select = screen.getByLabelText('email value') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.getByRole('option', { name: 'Connect this node first' })).toBeTruthy();
  });

  it('shows a pointer to a node that no longer exists as a missing node', () => {
    renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('pick', 'transform'), parameters: { fields: { email: '/ghost/x' } } },
        ],
        [edge('trigger', 'pick')],
      ),
      'pick',
    );

    expect(screen.getByRole('option', { name: 'Missing node' })).toBeTruthy();
    expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('ghost');
    expect(screen.getByText('Points at a node that is not upstream')).toBeTruthy();
  });
});

describe('Condition form', () => {
  it('builds a rule step by step and keeps the pointer when the operator changes', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    expect(screen.getByText('Add at least one')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    expect(screen.getByText('Rule 1')).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();

    change('Operator', 'equals');
    expect(parameters('check')).toEqual({ combinator: 'all', rules: [{ operator: 'equals' }] });

    change('Field', 'trigger');
    change('Value', '18');
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'equals', pointer: '/trigger', value: 18 }],
    });
    expect(screen.getByText('Read as number')).toBeTruthy();

    change('Operator', 'exists');
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'exists', pointer: '/trigger' }],
    });
    expect(screen.queryByLabelText('Value')).toBeNull();
  });

  it('removes a rule', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Rule 1' }));

    expect(parameters('check')).toEqual({ combinator: 'all', rules: [] });
  });

  it('stores the match mode with its readable label', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    expect(screen.getByRole('option', { name: 'Any rule' })).toBeTruthy();

    change('Match', 'any');

    expect(parameters('check')).toEqual({ combinator: 'any', rules: [] });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/details`
Expected: FAIL (the panel still shows "Parameters arrive with node definitions.").

- [ ] **Step 3: Implement**

`details/parameters/parameter-context.ts`:

```typescript
import type { FieldPath } from '@wira/core';
import { createContext, useContext } from 'react';
import type { AncestorOption } from '../../model/ancestors';
import type { EditorIssue } from '../../model/issues';

export interface ParameterContextValue {
  nodeId: string;
  /** Nodes upstream of this one: what a pointer may refer to. */
  ancestors: AncestorOption[];
  /** This node's issues that have a path. */
  issues: EditorIssue[];
  /** Writes `value` at `path` of the node's parameters; `undefined` removes the key. */
  change: (path: FieldPath, value: unknown) => void;
}

export const ParameterContext = createContext<ParameterContextValue | null>(null);

export function useParameterContext(): ParameterContextValue {
  const context = useContext(ParameterContext);
  if (!context) throw new Error('useParameterContext must be used inside ParameterForm');
  return context;
}
```

`details/parameters/inputs.tsx`:

```tsx
import type { JsonValue } from '@wira/contracts';
import { pathKey, type FieldPath, type Option } from '@wira/core';
import { useState } from 'react';
import { Input } from '../../../../../components/ui/input';
import { Select } from '../../../../../components/ui/select';
import { Textarea } from '../../../../../components/ui/textarea';
import {
  decodePointer,
  encodePointer,
  formatJsonValue,
  jsonTag,
  parseJsonText,
  parseNumberText,
} from './codecs';
import { useParameterContext } from './parameter-context';

interface InputProps {
  id: string;
  path: FieldPath;
  value: unknown;
}

export function StringInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  return (
    <Input
      id={id}
      data-field-path={pathKey(path)}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => change(path, event.target.value === '' ? undefined : event.target.value)}
    />
  );
}

export function NumberInput({ id, path, value, integer }: InputProps & { integer: boolean }) {
  const { change } = useParameterContext();
  // The text is local so that "1." or "-" can be typed; only a valid number reaches the document.
  const [text, setText] = useState(typeof value === 'number' ? String(value) : '');
  const [error, setError] = useState<string | undefined>();

  function onChange(next: string) {
    setText(next);
    const parsed = parseNumberText(next, integer);
    if (parsed.kind === 'invalid') {
      setError(parsed.message);
      return;
    }
    setError(undefined);
    change(path, parsed.kind === 'empty' ? undefined : parsed.value);
  }

  return (
    <>
      <Input
        id={id}
        data-field-path={pathKey(path)}
        inputMode={integer ? 'numeric' : 'decimal'}
        value={text}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </>
  );
}

export function BooleanInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  return (
    <input
      id={id}
      type="checkbox"
      data-field-path={pathKey(path)}
      className="size-4 self-start accent-accent"
      checked={value === true}
      onChange={(event) => change(path, event.target.checked)}
    />
  );
}

export function EnumInput({ id, path, value, options }: InputProps & { options: Option[] }) {
  const { change } = useParameterContext();
  const known = options.some((option) => option.value === value);
  return (
    <Select
      id={id}
      data-field-path={pathKey(path)}
      value={known ? String(value) : ''}
      onChange={(event) => change(path, event.target.value === '' ? undefined : event.target.value)}
    >
      {known ? null : <option value="">Select…</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/** A step picker plus a path typed after it: `/<nodeId>/<path>` in the document. */
export function PointerInput({ id, path, value, label }: InputProps & { label: string }) {
  const { ancestors, change } = useParameterContext();
  const decoded = decodePointer(value);
  const [pathText, setPathText] = useState(decoded.path);
  const known = ancestors.some((ancestor) => ancestor.id === decoded.nodeId);

  function write(nodeId: string, text: string) {
    change(path, nodeId === '' ? undefined : encodePointer(nodeId, text));
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Select
        id={id}
        data-field-path={pathKey(path)}
        disabled={ancestors.length === 0 && decoded.nodeId === ''}
        value={decoded.nodeId}
        onChange={(event) => write(event.target.value, pathText)}
      >
        {decoded.nodeId === '' ? (
          <option value="">{ancestors.length === 0 ? 'Connect this node first' : 'Select a step…'}</option>
        ) : null}
        {decoded.nodeId !== '' && !known ? <option value={decoded.nodeId}>Missing node</option> : null}
        {ancestors.map((ancestor) => (
          <option key={ancestor.id} value={ancestor.id}>
            {ancestor.label}
          </option>
        ))}
      </Select>
      <Input
        aria-label={`${label} path`}
        placeholder="Path, e.g. body/email"
        disabled={decoded.nodeId === ''}
        value={pathText}
        onChange={(event) => {
          setPathText(event.target.value);
          write(decoded.nodeId, event.target.value);
        }}
      />
    </div>
  );
}

export function JsonInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  const [text, setText] = useState(() => formatJsonValue(value));
  const tag = jsonTag(parseJsonText(text));
  return (
    <>
      <Textarea
        id={id}
        data-field-path={pathKey(path)}
        rows={2}
        className="font-mono"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          change(path, parseJsonText(event.target.value));
        }}
      />
      {tag ? <p className="text-xs text-label-tertiary">Read as {tag}</p> : null}
    </>
  );
}

/** A field the renderer does not know: edit the raw JSON. */
export function UnsupportedInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  const [text, setText] = useState(() => JSON.stringify((value ?? null) as JsonValue, null, 2));
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <Textarea
        id={id}
        data-field-path={pathKey(path)}
        rows={5}
        className="font-mono"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          try {
            change(path, JSON.parse(event.target.value));
            setInvalid(false);
          } catch {
            setInvalid(true);
          }
        }}
      />
      {invalid ? <p className="text-xs text-danger">This is not valid JSON</p> : null}
    </>
  );
}
```

`details/parameters/fields.tsx`:

```tsx
import { Plus, Trash } from '@phosphor-icons/react';
import {
  humanize,
  initialValue,
  isRecord,
  itemLabel,
  pathKey,
  samePath,
  singular,
  type FieldOfKind,
  type FieldPath,
  type ParameterField,
  type Property,
} from '@wira/core';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../../../../../components/ui/button';
import { Input } from '../../../../../components/ui/input';
import { Select } from '../../../../../components/ui/select';
import { cn } from '../../../../../lib/cn';
import { fieldMessage } from '../../model/issues';
import {
  BooleanInput,
  EnumInput,
  JsonInput,
  NumberInput,
  PointerInput,
  StringInput,
  UnsupportedInput,
} from './inputs';
import { useParameterContext } from './parameter-context';

export function FieldIssues({ path }: { path: FieldPath }) {
  const { issues } = useParameterContext();
  return (
    <>
      {issues
        .filter((issue) => samePath(issue.path ?? [], path))
        .map((issue, index) => (
          <p
            key={`${issue.code}:${index}`}
            className={cn('text-xs', issue.severity === 'error' ? 'text-danger' : 'text-warning')}
          >
            {fieldMessage(issue)}
          </p>
        ))}
    </>
  );
}

function FieldShell({
  label,
  hideLabel = false,
  description,
  path,
  children,
}: {
  label: string;
  hideLabel?: boolean;
  description?: string | undefined;
  path: FieldPath;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className={cn('text-xs font-semibold text-label-secondary', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      {children(id)}
      {description ? <p className="text-xs text-label-tertiary">{description}</p> : null}
      <FieldIssues path={path} />
    </div>
  );
}

interface FieldViewProps {
  field: ParameterField;
  path: FieldPath;
  value: unknown;
  label: string;
  /** The label stays for screen readers. */
  hideLabel?: boolean;
}

export function FieldView({ field, path, value, label, hideLabel = false }: FieldViewProps) {
  switch (field.kind) {
    case 'object':
      return (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
          <PropertyList properties={field.properties} path={path} value={value} />
        </fieldset>
      );
    case 'union':
      return <UnionField field={field} path={path} value={value} />;
    case 'array':
      // Items the form cannot seed (a list of plain values has no starting item) are edited as raw JSON.
      return initialValue(field.item) === undefined ? (
        <FieldShell label={label} hideLabel={hideLabel} description={field.description} path={path}>
          {(id) => <UnsupportedInput id={id} path={path} value={value} />}
        </FieldShell>
      ) : (
        <ArrayField field={field} path={path} value={value} label={label} />
      );
    case 'map':
      return <MapField field={field} path={path} value={value} label={label} />;
    default:
      return (
        <FieldShell label={label} hideLabel={hideLabel} description={field.description} path={path}>
          {(id) => <ScalarInput id={id} field={field} path={path} value={value} label={label} />}
        </FieldShell>
      );
  }
}

function ScalarInput({
  id,
  field,
  path,
  value,
  label,
}: {
  id: string;
  field: ParameterField;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  switch (field.kind) {
    case 'string':
      return <StringInput id={id} path={path} value={value} />;
    case 'number':
      return <NumberInput id={id} path={path} value={value} integer={false} />;
    case 'integer':
      return <NumberInput id={id} path={path} value={value} integer />;
    case 'boolean':
      return <BooleanInput id={id} path={path} value={value} />;
    case 'enum':
      return <EnumInput id={id} path={path} value={value} options={field.options} />;
    case 'pointer':
      return <PointerInput id={id} path={path} value={value} label={label} />;
    case 'json':
      return <JsonInput id={id} path={path} value={value} />;
    default:
      return <UnsupportedInput id={id} path={path} value={value} />;
  }
}

export function PropertyList({
  properties,
  path,
  value,
}: {
  properties: Property[];
  path: FieldPath;
  value: unknown;
}) {
  const record = isRecord(value) ? value : {};
  return (
    <div className="flex flex-col gap-3">
      {properties.map((property) => (
        <FieldView
          key={property.key}
          field={property.field}
          path={[...path, property.key]}
          value={Object.hasOwn(record, property.key) ? record[property.key] : undefined}
          label={property.field.title ?? humanize(property.key)}
        />
      ))}
    </div>
  );
}

/** What fills an array item or a map value: no label of its own. */
function FieldBody({ field, path, value }: { field: ParameterField; path: FieldPath; value: unknown }) {
  if (field.kind === 'object') return <PropertyList properties={field.properties} path={path} value={value} />;
  if (field.kind === 'union') return <UnionField field={field} path={path} value={value} />;
  return <FieldView field={field} path={path} value={value} label="Value" hideLabel />;
}

function ArrayField({
  field,
  path,
  value,
  label,
}: {
  field: FieldOfKind<'array'>;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  const { change } = useParameterContext();
  const items: unknown[] = Array.isArray(value) ? value : [];
  // Stable ids: a removed item must not hand its local text drafts to the next one.
  const [ids, setIds] = useState(() => items.map(() => crypto.randomUUID()));

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
      {items.map((item, index) => {
        const name = itemLabel(field.title, index);
        return (
          <div
            key={ids[index] ?? index}
            className="flex flex-col gap-3 rounded-control border border-stroke p-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-label-secondary">{name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${name}`}
                className="size-7"
                onClick={() => {
                  setIds(ids.filter((_, position) => position !== index));
                  change(
                    path,
                    items.filter((_, position) => position !== index),
                  );
                }}
              >
                <Trash className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <FieldBody field={field.item} path={[...path, index]} value={item} />
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => {
          setIds([...ids, crypto.randomUUID()]);
          change(path, [...items, initialValue(field.item)]);
        }}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add {singular(field.title)}
      </Button>
      <FieldIssues path={path} />
    </fieldset>
  );
}

interface Row {
  id: string;
  /** What is typed in the name box. */
  key: string;
  /** The key the value is stored under, once there is one. */
  saved?: string;
}

function MapField({
  field,
  path,
  value,
  label,
}: {
  field: FieldOfKind<'map'>;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  const { change } = useParameterContext();
  const record = isRecord(value) ? value : {};
  const [rows, setRows] = useState<Row[]>(() =>
    Object.keys(record).map((key) => ({ id: crypto.randomUUID(), key, saved: key })),
  );

  const storedKey = (row: Row) =>
    [row.saved, row.key].find(
      (key): key is string => key !== undefined && Object.hasOwn(record, key),
    );
  const clashes = (row: Row, key: string) =>
    key === '' || rows.some((other) => other.id !== row.id && other.key === key);

  function rename(row: Row, next: string) {
    let saved = row.saved;
    if (!clashes(row, next)) {
      const from = storedKey(row);
      if (from !== undefined && from !== next) {
        change(
          path,
          Object.fromEntries(
            Object.entries(record).map(([key, item]) => [key === from ? next : key, item]),
          ),
        );
      }
      saved = from === undefined ? undefined : next;
    }
    setRows(
      rows.map((other) =>
        other.id === row.id
          ? { id: row.id, key: next, ...(saved !== undefined ? { saved } : {}) }
          : other,
      ),
    );
  }

  function remove(row: Row) {
    setRows(rows.filter((other) => other.id !== row.id));
    const from = storedKey(row);
    if (from !== undefined) {
      change(path, Object.fromEntries(Object.entries(record).filter(([key]) => key !== from)));
    }
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
      {field.description ? <p className="text-xs text-label-tertiary">{field.description}</p> : null}
      {rows.map((row, index) => {
        const empty = row.key === '';
        const duplicate = !empty && clashes(row, row.key);
        return (
          <div key={row.id} className="flex flex-col gap-2 rounded-control border border-stroke p-3">
            <div className="flex items-center gap-2">
              <Input
                aria-label={`${label} name ${index + 1}`}
                placeholder="Name"
                value={row.key}
                onChange={(event) => rename(row, event.target.value)}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${row.key || `field ${index + 1}`}`}
                className="size-7 shrink-0"
                onClick={() => remove(row)}
              >
                <Trash className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {empty ? (
              <p className="text-xs text-label-tertiary">Name this field first</p>
            ) : duplicate ? (
              <p className="text-xs text-danger">Name already used</p>
            ) : (
              <FieldView
                field={field.value}
                path={[...path, row.key]}
                value={Object.hasOwn(record, row.key) ? record[row.key] : undefined}
                label={`${row.key} value`}
                hideLabel
              />
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => setRows([...rows, { id: crypto.randomUUID(), key: '' }])}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add field
      </Button>
      <FieldIssues path={path} />
    </fieldset>
  );
}

/** A choice (the discriminator) that decides which other fields the object has. */
function UnionField({
  field,
  path,
  value,
}: {
  field: FieldOfKind<'union'>;
  path: FieldPath;
  value: unknown;
}) {
  const { change } = useParameterContext();
  const record = isRecord(value) ? value : {};
  const raw = record[field.discriminator];
  const chosen = typeof raw === 'string' ? raw : '';
  const variant = field.variants.find((item) => item.values.includes(chosen));
  const discriminatorPath = [...path, field.discriminator];

  function choose(next: string) {
    const target = field.variants.find((item) => item.values.includes(next));
    const kept: Record<string, unknown> = {};
    for (const property of target?.properties ?? []) {
      if (Object.hasOwn(record, property.key)) {
        kept[property.key] = record[property.key];
        continue;
      }
      const seed = property.required ? initialValue(property.field) : property.field.default;
      if (seed !== undefined) kept[property.key] = seed;
    }
    change(path, { [field.discriminator]: next, ...kept });
  }

  return (
    <div className="flex flex-col gap-3">
      <FieldShell
        label={field.discriminatorTitle ?? humanize(field.discriminator)}
        path={discriminatorPath}
      >
        {(id) => (
          <Select
            id={id}
            data-field-path={pathKey(discriminatorPath)}
            value={variant ? chosen : ''}
            onChange={(event) => choose(event.target.value)}
          >
            {variant ? null : <option value="">Select…</option>}
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </FieldShell>
      {variant ? <PropertyList properties={variant.properties} path={path} value={record} /> : null}
    </div>
  );
}
```

No current definition has an array of plain values; the raw JSON fallback only keeps the renderer total.

`details/parameters/parameter-form.tsx`:

```tsx
import type { JsonObject, WorkflowNode } from '@wira/contracts';
import { isRecord, pathKey, setAtPath, type FieldPath, type ParameterField } from '@wira/core';
import { useCallback, useMemo } from 'react';
import { ancestorsOf } from '../../model/ancestors';
import { useEditorStore, useEditorStoreApi } from '../../store/editor-store-context';
import { FieldIssues, PropertyList } from './fields';
import { ParameterContext, type ParameterContextValue } from './parameter-context';

export function ParameterForm({ node, field }: { node: WorkflowNode; field: ParameterField }) {
  const store = useEditorStoreApi();
  const document = useEditorStore((state) => state.document);
  const issues = useEditorStore((state) => state.issues);
  const ancestors = useMemo(() => ancestorsOf(document, node.id), [document, node.id]);
  const nodeIssues = useMemo(
    () => issues.filter((issue) => issue.nodeId === node.id && issue.path !== undefined),
    [issues, node.id],
  );

  const change = useCallback(
    (path: FieldPath, value: unknown) => {
      // Read the node now, not from props: several changes can happen before a re-render.
      const current = store.getState().document.graph.nodes.find((item) => item.id === node.id);
      if (!current) return;
      const next = setAtPath(current.parameters, path, value);
      if (!isRecord(next)) return;
      store.getState().dispatch({
        type: 'updateParameters',
        nodeId: node.id,
        parameters: next as JsonObject,
        field: pathKey(path),
      });
    },
    [node.id, store],
  );

  const context = useMemo<ParameterContextValue>(
    () => ({ nodeId: node.id, ancestors, issues: nodeIssues, change }),
    [ancestors, change, node.id, nodeIssues],
  );

  if (field.kind !== 'object' || field.properties.length === 0) {
    return <p className="text-sm text-label-secondary">No settings</p>;
  }

  return (
    <ParameterContext.Provider value={context}>
      <div className="flex flex-col gap-3">
        <FieldIssues path={[]} />
        <PropertyList properties={field.properties} path={[]} value={node.parameters} />
      </div>
    </ParameterContext.Provider>
  );
}
```

`details/node-details-panel.tsx` (replace the whole file):

```tsx
import { Warning, X } from '@phosphor-icons/react';
import type { NodeDefinition, WorkflowNode } from '@wira/contracts';
import { fieldsOf, pathKey } from '@wira/core';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { isParameterIssue } from '../model/issues';
import { findDefinition } from '../model/node-specs';
import { useEditorStore } from '../store/editor-store-context';
import { ParameterForm } from './parameters/parameter-form';

export function NodeDetailsPanel() {
  const node = useEditorStore((state) =>
    state.document.graph.nodes.find((item) => item.id === state.ui.selectedNodeId),
  );
  return node ? <NodeDetails node={node} /> : null;
}

function NodeDetails({ node }: { node: WorkflowNode }) {
  const selectNode = useEditorStore((state) => state.selectNode);
  const issues = useEditorStore((state) => state.issues);
  // Undo and redo bump the epoch so local text drafts start again from the document.
  const epoch = useEditorStore((state) => state.historyEpoch);
  const nodeIssues = useMemo(
    () => issues.filter((issue) => issue.nodeId === node.id && !isParameterIssue(issue)),
    [issues, node.id],
  );
  const definition = findDefinition(node.type, node.typeVersion);
  const { label, description, icon: Icon } = getNodePresentation(node.type);

  return (
    <aside
      aria-label="Node details"
      className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{node.name ?? label}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={() => selectNode(null)}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <p className="text-sm text-label-secondary">{description}</p>

      {nodeIssues.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {nodeIssues.map((issue, index) => (
            <li
              key={`${issue.code}:${index}`}
              className={cn(
                'flex items-start gap-2 text-xs',
                issue.severity === 'error' ? 'text-danger' : 'text-warning',
              )}
            >
              <Warning className="mt-0.5 size-3.5 shrink-0" weight="fill" aria-hidden="true" />
              {issue.text}
            </li>
          ))}
        </ul>
      ) : null}

      <NameField key={`${node.id}:${epoch}`} node={node} placeholder={label} />

      {definition ? (
        <ParametersSection key={`${node.id}:${epoch}`} node={node} definition={definition} />
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-label-secondary">
            This node type is not available in this version of the editor. Its settings are shown
            read-only.
          </p>
          <pre className="overflow-x-auto rounded-control bg-surface-muted p-3 font-mono text-xs">
            {JSON.stringify(node.parameters, null, 2)}
          </pre>
        </div>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-label-tertiary">Type</dt>
        <dd className="font-mono">{node.type}</dd>
        <dt className="text-label-tertiary">ID</dt>
        <dd className="truncate font-mono">{node.id}</dd>
      </dl>
    </aside>
  );
}

function NameField({ node, placeholder }: { node: WorkflowNode; placeholder: string }) {
  const dispatch = useEditorStore((state) => state.dispatch);
  const id = useId();
  const [draft, setDraft] = useState(node.name ?? '');
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-label-secondary">
        Name
      </label>
      <Input
        id={id}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => {
          setDraft(event.target.value);
          dispatch({ type: 'renameNode', nodeId: node.id, name: event.target.value });
        }}
      />
    </div>
  );
}

function ParametersSection({
  node,
  definition,
}: {
  node: WorkflowNode;
  definition: NodeDefinition;
}) {
  const focusField = useEditorStore((state) => state.ui.focusField);
  const clearFocusField = useEditorStore((state) => state.clearFocusField);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusField || focusField.nodeId !== node.id || !root.current) return;
    const elements = Array.from(root.current.querySelectorAll<HTMLElement>('[data-field-path]'));
    // The exact field if it is drawn, otherwise the closest field above it.
    for (let length = focusField.path.length; length >= 1; length -= 1) {
      const key = pathKey(focusField.path.slice(0, length));
      const target = elements.find((element) => element.dataset.fieldPath === key);
      if (target) {
        target.scrollIntoView?.({ block: 'nearest' });
        target.focus();
        break;
      }
    }
    clearFocusField();
  }, [clearFocusField, focusField, node.id]);

  return (
    <div ref={root}>
      <ParameterForm node={node} field={fieldsOf(definition)} />
    </div>
  );
}
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor/details && pnpm --filter @wira/web typecheck && pnpm --filter @wira/web lint`
Expected: PASS. Likely adjustments:

- If a test cannot find an option by its text, check `describeParameters` (Task 2): enum options come from `optionLabels` or `humanize(value)`; the discriminator options of a union use the same rule.
- `getByText('Required')` failing with "multiple elements" means a field renders its issue twice: `FieldIssues` is rendered by `FieldShell` for scalars and by the container fields, never both for the same path.
- Do not silence the `react-hooks/exhaustive-deps` rule; add the missing dependency.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): generate parameter forms in the node details panel"
```

---

## Task 9b: Debounced draft autosave

**Files:**

- Modify: `apps/web/src/features/workflows/repository/draft-autosaver.ts`, `draft-autosaver.test.ts`

**Interfaces:**

- Consumes: nothing new.
- Produces: `DraftAutosaverOptions` gains `debounceMs?: number` (default `1000`) and `maxWaitMs?: number` (default `5000`). The `DraftAutosaver` interface is unchanged. `save` no longer sends at once; `flush` does.

- [ ] **Step 1: Write the failing tests**

Add to `draft-autosaver.test.ts` (fake timers; `setup` accepts an options override, for example `setup(base, { debounceMs: 1000, maxWaitMs: 5000 })`, and passes it to `createDraftAutosaver`):

- `save` twice within the debounce window sends one `saveDraft` request after the window, with the newest document.
- A `save` every 400 ms for 6 s sends a request at 5 s (`maxWaitMs`), not only at the end.
- `flush()` cancels the timer, sends at once and resolves after the server confirms; `hasUnsavedChanges()` is true between `save` and the confirmation, and `getStatus()` is `'saving'` during the wait.
- A `save` while a request is in flight does not send until that request finishes **and** the debounce has elapsed again.
- `save` of a document equal to the confirmed one while a timer is armed sends nothing and settles as `'saved'`.
- After a failed request, a later `save` arms the timer again and succeeds.

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/repository/draft-autosaver`
Expected: FAIL on the new tests.

- [ ] **Step 2: Implement**

In `createDraftAutosaver`, next to the other state:

```typescript
const { debounceMs = 1000, maxWaitMs = 5000 } = options;
let timer: ReturnType<typeof setTimeout> | null = null;
let firstUnsavedAt: number | null = null;

function disarm(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

/** Waits for the debounce, then sends. Called after every `save` and after every finished request. */
function schedule(): void {
  if (status === 'conflict') return;
  if (pending === null || isNoop(pending) || inFlight) {
    // Nothing to wait for. A request in flight calls `schedule` again when it finishes.
    if (!inFlight) {
      disarm();
      pump();
    } else if (pending !== null) {
      setStatus('saving');
    }
    return;
  }
  setStatus('saving');
  const now = Date.now();
  firstUnsavedAt ??= now;
  disarm();
  const wait = Math.min(debounceMs, Math.max(0, firstUnsavedAt + maxWaitMs - now));
  timer = setTimeout(() => {
    timer = null;
    pump();
  }, wait);
}
```

Then:

- `pump`: after taking `pending` to send, call `disarm()` and set `firstUnsavedAt = null`.
- The success handler of `send(...)` calls `schedule()` instead of `pump()` (a document that arrived during the request waits for the debounce).
- `save(document)`: `pending = document; schedule();`
- `flush()`: after the existing early returns and creating the waiter, call `disarm()` before `if (!inFlight) pump();`.
- `hasUnsavedChanges` stays `inFlight || pending !== null`.

Update existing tests that relied on `save` sending at once: call `await saver.flush()` (already the usual pattern) or advance the fake timers.

- [ ] **Step 3: Run to verify success**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows && pnpm --filter @wira/web typecheck && pnpm --filter @wira/web lint`
Expected: PASS. Check `header-actions.test.tsx` and the editor-page tests: they use a stub saver or `flush()`, so they should not change; if one relied on an immediate request, fix the test, not the autosaver.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): debounce draft autosave"
```

---

## Task 10: Problems list and publish feedback

**Files:**

- Create: `apps/web/src/components/ui/popover.tsx`
- Create: `apps/web/src/features/workflows/editor/problems/problems-button.tsx`
- Create (test): `apps/web/src/features/workflows/editor/problems/problems-button.test.tsx`
- Modify: `apps/web/src/features/workflows/editor/{editor-header,header-actions,action-errors}.tsx`
- Modify (tests): `action-errors.test.ts` (create it if it does not exist), `header-actions.test.tsx`, `flush-order.test.tsx`

**Interfaces:**

- Consumes: `issues`, `ui.problemsOpen`, `focusNode`, `setProblemsOpen`, `openProblems` (store); `issueTarget`, `describeIssue` (Task 5).
- Produces:
  - `<ProblemsButton />`: a header button (icon, error and warning counts; accessible name `No problems` or `Problems: 2 errors, 1 warning`) opening a list. A row with a target is a button: it calls `focusNode(target.nodeId, { select: target.select, field: target.field })`, which closes the list. Rows without a target (graph-level issues) are plain text.
  - `describeActionError(action, error, document?)`: with a document, an issue's text is `describeIssue(issue, document)`.
  - After a failed publish or run with `InvalidGraphApiError`, the problems list opens.

- [ ] **Step 1: Write the failing tests**

`problems/problems-button.test.tsx`:

```tsx
// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockReactFlow } from '../../../../test/react-flow-mock';
import { NodeDetailsPanel } from '../details/node-details-panel';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { ProblemsButton } from './problems-button';

// Radix positions the popover with a ResizeObserver; the React Flow mock installs one.
beforeAll(mockReactFlow);
afterEach(cleanup);

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderButton(graph: ReturnType<typeof doc>) {
  let store: EditorStore | undefined;
  render(
    <EditorStoreProvider initial={{ id: 'workflow-1', ...graph }} deps={{ save: vi.fn() }}>
      <ProblemsButton />
      <NodeDetailsPanel />
      <StoreProbe
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  return (): EditorStore => {
    if (!store) throw new Error('store probe has not run');
    return store;
  };
}

const missingAmount = () =>
  doc(
    [node('trigger', 'manual-trigger'), { ...node('wait', 'delay'), parameters: { unit: 'seconds' } }],
    [edge('trigger', 'wait')],
  );

describe('ProblemsButton', () => {
  it('shows a calm state when there is nothing to fix', () => {
    renderButton(doc([node('trigger', 'manual-trigger')], []));
    expect(screen.getByRole('button', { name: 'No problems' })).toBeTruthy();
  });

  it('counts warnings and errors in its label', () => {
    renderButton(missingAmount());
    expect(screen.getByRole('button', { name: 'Problems: 1 warning' })).toBeTruthy();
  });

  it('lists problems and, for a parameter, selects the node and focuses its field', async () => {
    const getStore = renderButton(missingAmount());

    fireEvent.click(screen.getByRole('button', { name: 'Problems: 1 warning' }));
    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Delay › Amount is required/ }));

    const { ui } = getStore().getState();
    expect(ui.selectedNodeId).toBe('wait');
    expect(ui.pulse?.nodeId).toBe('wait');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
  });

  it('only centres the node for a problem that is not a parameter', async () => {
    const getStore = renderButton(
      doc(
        [node('trigger', 'manual-trigger'), node('stray', 'merge')],
        [],
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Merge is not connected to the trigger/ }));

    expect(getStore().getState().ui.selectedNodeId).toBeNull();
    expect(getStore().getState().ui.focus?.nodeId).toBe('stray');
  });

  it('lists errors before warnings', async () => {
    renderButton(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
          node('odd', 'mystery'),
        ],
        [edge('trigger', 'wait'), edge('trigger', 'odd')],
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    await screen.findByRole('heading', { name: 'Problems' });

    const rows = screen.getAllByRole('listitem').map((item) => item.textContent ?? '');
    // The unknown node type is an error, the missing amount a warning.
    expect(rows[0]).toMatch(/Unknown node type mystery/);
    expect(rows[1]).toMatch(/Amount is required/);
  });

  it('does not make a problem about the whole workflow clickable', async () => {
    renderButton(doc([], []));
    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));

    const row = await screen.findByText('The workflow needs exactly one trigger');
    expect(row.closest('button')).toBeNull();
  });

  it('opens when the store asks for it', async () => {
    const getStore = renderButton(missingAmount());
    act(() => getStore().getState().openProblems());
    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
  });
});
```

Notes: `Merge is not connected to the trigger` is the `unreachable` text from `describeIssue` for a node whose label is `Merge`. It is a warning, so the button label is `Problems: 1 warning` (or more), which `/^Problems:/` matches. If the `merge` fixture also reports another issue (for example a join with no inputs), the row still exists; only the regex for the row matters.

Add to `header-actions.test.tsx` (inside `describe('header actions')`) and change the existing validation test:

```tsx
  it('lists graph issues when publishing fails validation', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });

    fireEvent.click(button('Publish'));

    expect(await screen.findByText("Can't publish")).toBeTruthy();
    // The toast and the problems list both say it.
    expect((await screen.findAllByText(/needs exactly one trigger/)).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Not published')).toBeTruthy();
  });

  it('opens the problems list when publishing fails validation', async () => {
    const repository = createFakeWorkflowRepository();
    const created = await repository.create({ name: 'Empty' });
    renderApp(`/workflows/${created.id}`, repository);
    await screen.findByRole('heading', { name: 'Empty' });
    expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull();

    fireEvent.click(button('Publish'));

    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
  });
```

`action-errors.test.ts` (add this case to the existing file if there is one; otherwise create it with the imports):

```typescript
import { describe, expect, it } from 'vitest';
import { doc, edge, node } from './model/test-fixtures';
import { InvalidGraphApiError } from '../repository/workflow-repository';
import { describeActionError } from './action-errors';

describe('describeActionError', () => {
  it('uses the editor wording when the document is known', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), { ...node('wait', 'delay'), parameters: { unit: 'seconds' } }],
      [edge('trigger', 'wait')],
    );
    const error = new InvalidGraphApiError([
      { code: 'missing_parameter', message: 'Required', nodeId: 'wait', path: ['amount'] },
    ]);

    expect(describeActionError('publish', error, document)).toEqual({
      title: "Can't publish",
      description: 'Delay › Amount is required',
    });
  });

  it('falls back to the server message without a document', () => {
    const error = new InvalidGraphApiError([{ code: 'trigger_count', message: 'expected one trigger' }]);
    expect(describeActionError('run', error)).toEqual({
      title: "Can't run",
      description: 'expected one trigger',
    });
  });
});
```

Check the `InvalidGraphApiError` constructor in `repository/workflow-repository.ts` (it takes the issues array; adjust the call if its signature differs) and whether `action-errors` already has a test file with its own imports.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run --project unit apps/web/src/features/workflows/editor`
Expected: FAIL (`ProblemsButton` does not exist; `describeActionError` ignores the document).

- [ ] **Step 3: Implement**

`apps/web/src/components/ui/popover.tsx`:

```tsx
import { Popover as PopoverPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({
  className,
  align = 'end',
  sideOffset = 8,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-50 w-80 rounded-card border border-stroke bg-surface-raised text-label-primary shadow-overlay outline-none',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
```

`problems/problems-button.tsx`:

```tsx
import { CheckCircle, Warning, WarningCircle } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Button } from '../../../../components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../../../../components/ui/popover';
import { cn } from '../../../../lib/cn';
import { issueTarget } from '../model/issues';
import { useEditorStore } from '../store/editor-store-context';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function ProblemsButton() {
  const issues = useEditorStore((state) => state.issues);
  const document = useEditorStore((state) => state.document);
  const open = useEditorStore((state) => state.ui.problemsOpen);
  const setOpen = useEditorStore((state) => state.setProblemsOpen);
  const focusNode = useEditorStore((state) => state.focusNode);

  const { errors, warnings } = useMemo(
    () => ({
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
    }),
    [issues],
  );
  const label =
    issues.length === 0
      ? 'No problems'
      : `Problems: ${[
          errors > 0 ? plural(errors, 'error', 'errors') : null,
          warnings > 0 ? plural(warnings, 'warning', 'warnings') : null,
        ]
          .filter(Boolean)
          .join(', ')}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label}>
          {issues.length === 0 ? (
            <CheckCircle className="size-4 text-success" weight="fill" aria-hidden="true" />
          ) : (
            <WarningCircle
              className={cn('size-4', errors > 0 ? 'text-danger' : 'text-warning')}
              weight="fill"
              aria-hidden="true"
            />
          )}
          {errors > 0 ? <span className="text-danger">{errors}</span> : null}
          {warnings > 0 ? <span className="text-warning">{warnings}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-96 p-0"
        // Closing hands focus back to the trigger, which would steal it from the field we focus.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="border-b border-stroke px-3 py-2">
          <h2 className="text-sm font-semibold">Problems</h2>
        </div>
        {issues.length === 0 ? (
          <p className="px-3 py-4 text-sm text-label-secondary">No problems</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto py-1">
            {issues.map((issue, index) => {
              const target = issueTarget(issue, document);
              const content = (
                <>
                  <Warning
                    className={cn(
                      'mt-0.5 size-4 shrink-0',
                      issue.severity === 'error' ? 'text-danger' : 'text-warning',
                    )}
                    weight="fill"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{issue.text}</span>
                    {issue.severity === 'warning' ? (
                      <span className="block text-xs text-label-tertiary">Blocks publishing</span>
                    ) : null}
                  </span>
                </>
              );
              return (
                <li key={`${issue.code}:${index}`}>
                  {target ? (
                    <button
                      type="button"
                      className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-muted"
                      onClick={() =>
                        focusNode(target.nodeId, {
                          select: target.select,
                          ...(target.field ? { field: target.field } : {}),
                        })
                      }
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex w-full items-start gap-2 px-3 py-2">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
```

`editor-header.tsx`: add `import { ProblemsButton } from './problems/problems-button';` and render `<ProblemsButton />` right before `<HeaderActions workflowId={workflow.id} />`.

`action-errors.tsx`: change the imports and the two functions:

```tsx
import { toast } from 'sonner';
import { ApiError } from '../../../api';
import { DraftAutosaveError } from '../repository/draft-autosaver';
import { DraftConflictError, InvalidGraphApiError } from '../repository/workflow-repository';
import { describeIssue } from './model/issues';
import type { EditorDocument } from './model/types';

export type HeaderAction = 'publish' | 'run';

const MAX_LISTED_ISSUES = 5;

export function describeActionError(
  action: HeaderAction,
  error: unknown,
  document?: EditorDocument,
): { title: string; description?: string } {
  const title = action === 'publish' ? "Can't publish" : "Can't run";
  if (error instanceof InvalidGraphApiError) {
    const listed = error.issues
      .slice(0, MAX_LISTED_ISSUES)
      .map((issue) => (document ? describeIssue(issue, document) : issue.message));
    const rest = error.issues.length - listed.length;
    return {
      title,
      description: [...listed, ...(rest > 0 ? [`and ${rest} more`] : [])].join('\n'),
    };
  }
  if (error instanceof DraftAutosaveError) {
    return {
      title: `Save the workflow before ${action === 'publish' ? 'publishing' : 'running'}`,
      description: error.message,
    };
  }
  if (error instanceof DraftConflictError) return { title: 'Changed elsewhere' };
  if (action === 'run' && error instanceof ApiError && error.status === 503) {
    return { title: "Couldn't start the run. Is the worker running?" };
  }
  return { title, description: error instanceof Error ? error.message : String(error) };
}

export function showActionError(
  action: HeaderAction,
  error: unknown,
  document?: EditorDocument,
): void {
  const { title, description } = describeActionError(action, error, document);
  toast.error(title, {
    description: description && <span className="whitespace-pre-line">{description}</span>,
  });
}
```

`header-actions.tsx`: import `InvalidGraphApiError` from `'../repository/workflow-repository'` and `useEditorStoreApi` from `'./store/editor-store-context'`; inside the component add

```tsx
  const store = useEditorStoreApi();

  function reportFailure(action: HeaderAction, error: unknown) {
    showActionError(action, error, store.getState().document);
    if (error instanceof InvalidGraphApiError) store.getState().openProblems();
  }
```

(import `type HeaderAction` next to `showActionError`) and use `onError: (error) => reportFailure('publish', error)` and `onError: (error) => reportFailure('run', error)`.

`flush-order.test.tsx`: `HeaderActions` now needs the editor store. Add the imports

```tsx
import { doc, node } from './model/test-fixtures';
import { EditorStoreProvider } from './store/editor-store-context';
```

and wrap the actions:

```tsx
        <DraftAutosaverProvider saver={stubSaver(flush)}>
          <EditorStoreProvider
            initial={{ id: created.id, ...doc([node('trigger', 'manual-trigger')], []) }}
            deps={{ save: () => {} }}
          >
            <HeaderActions workflowId={created.id} />
          </EditorStoreProvider>
        </DraftAutosaverProvider>
```

- [ ] **Step 4: Run to verify success**

Run: `pnpm vitest run --project unit apps/web && pnpm --filter @wira/web typecheck && pnpm --filter @wira/web lint`
Expected: PASS. If the popover tests fail with a `ResizeObserver` error, make sure `mockReactFlow` runs in `beforeAll`; if Radix still cannot position the content in happy-dom, give `react-flow-mock.ts` a minimal `ResizeObserver` stub (observe, unobserve, disconnect) instead of changing the component.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): list problems in a popover and open it when publishing fails"
```

---

## Task 11: Docs, ADR and final verification

**Files:**

- Create: `docs/adr/0017-parameter-forms-from-json-schema.md`
- Modify: `docs/adr/README.md`, `apps/web/AGENTS.md`, `.cursor/rules/worker-nodes.mdc`, `.cursor/rules/shared-contracts.mdc`, `docs/specs/2026-10-14-m2-node-configuration-design.md`

- [ ] **Step 1: Write the ADR**

`docs/adr/0017-parameter-forms-from-json-schema.md`:

```markdown
# ADR-0017: Parameter forms are generated from the node's JSON Schema

- **Status:** Accepted
- **Date:** 2026-10-14

## Context

M2 needs a way to configure every node in the editor. Node parameters are already Zod schemas in `packages/contracts` (ADR-0016 versions them per node type). Writing one React form per node means each new node costs a definition, an implementation, a test and a form, and a client-specific node costs a form that only they can write.

## Decision

- One generic form renderer in `apps/web` turns a node's parameter schema into inputs. It reads the JSON Schema that Zod produces (`z.toJSONSchema` with `io: 'input'`), through a small field model in `packages/core` (`describeParameters`). The same model drives `invalid_pointer` validation.
- Presentation hints are `.meta()` keys on the Zod schema: `title`, `description`, `widget` (`'pointer'` or `'json'`), `default`, `optionLabels`. They are optional and do not change parsing; schemas without hints still get a form.
- Defaults live in `.meta({ default })`, never `.default()`, so a parameter stays required to the validator and a missing value is reported (`missing_parameter`) instead of silently filled in.
- Fields the renderer does not understand fall back to a raw JSON editor, so a new node is never unusable.
- Problems are shown in the editor with a severity: `unreachable` and `missing_parameter` are warnings, everything else is an error. The server rejects every issue at publish and at test run.

## Alternatives considered

- **A React form per node:** best control of each form, but every node and every client node needs UI code.
- **Hand-written UI schema beside the Zod schema (react-jsonschema-form style):** a second source of truth that drifts from the validator.
- **Zod `.default()` for defaults:** the form would look filled in while the stored graph is not; a missing value would never be reported.
- **Radix Select for enums:** nicer styling, but it cannot be exercised in the DOM test environment; native selects are used.

## Consequences

- A new node needs a definition with hints, an implementation and a test; no web code.
- Layout and wording of a form can only be changed through hints; a node that needs a bespoke editor needs a new `widget` value in the renderer.
- `widget` hints are part of the contracts package's public surface; renaming one is a breaking change for client definitions.
- JSON Schema output of Zod is an input to the editor, so a Zod upgrade needs the field-model tests to pass before it lands.
```

`docs/adr/README.md`: append a row after the 0016 row:

```markdown
| [017](0017-parameter-forms-from-json-schema.md) | Parameter forms are generated from the node's JSON Schema with `.meta()` hints | Accepted | 2026-10-14 |
```

- [ ] **Step 2: Update the agent docs**

`apps/web/AGENTS.md`: in the "Graph editor" list add

```markdown
  - Node forms are generated, not written per node: `details/parameters/` renders the field model from `@wira/core` (`fieldsOf(definition)`). Change what a form looks like with `.meta()` hints on the Zod schema (ADR-0017); add a widget to the renderer only when a hint cannot express it. The panel keeps a local draft and Apply commits it with `renameNode` and `updateParameters`; widgets keep unparseable text locally and block Apply; `data-field-path` marks each field for focus requests.
  - Issues are derived by the store on every commit (`model/issues.ts`: severity, text, `issueTarget`). Show a problem through `issues`, never by calling `validateGraph` in a component.
```

`.cursor/rules/worker-nodes.mdc`: in the definition item (1) add at the end of the sentence: "Give it a `description` and `.meta()` hints (`title`, `description`, `widget`, `default`, `optionLabels`) on the parameter schema: the editor builds the node's form from them (ADR-0017). Use `JsonPointer` for values read from earlier steps and `.meta({ default })`, not `.default()`, for defaults."

`.cursor/rules/shared-contracts.mdc`: add the bullet

```markdown
- Parameter schemas are also the editor's forms. Add `.meta()` hints (`title`, `description`, `widget`, `default`, `optionLabels`) rather than a second description of the form; keep defaults in `.meta({ default })`, never `.default()` (ADR-0017).
```

- [ ] **Step 3: Record the deviations in the spec**

Append to `docs/specs/2026-10-14-m2-node-configuration-design.md` a final section `## Changes made while planning` with the seven items of "Deviations from the spec" at the top of the plan, copied verbatim, so the spec matches what was built.

- [ ] **Step 4: Verify everything**

Run each and read the output:

```bash
pnpm typecheck
pnpm lint
pnpm test
docker compose up -d
pnpm db:migrate
pnpm test:integration
```

Expected: all pass. A failure in `apps/api` or `apps/worker` tests usually means a fixture with a Transform value that is not a pointer or a Delay with no `unit` (parameters are now validated per issue); fix the fixture, not the schema.

- [ ] **Step 5: Check the "done when" criterion by hand**

Run `pnpm dev`, open the editor and, without touching the API directly:

1. Add a Condition after the trigger from the palette; the problems button shows 1 warning and the node has an amber border and a `1` badge.
2. Open the problems list and click the problem: the canvas centres the node, it pulses once and the details panel opens with "Add at least one" under Rules.
3. Add a rule: `Operator` = equals, `Field` = trigger, value `ok`. The badge and the problem disappear. Press undo twice and redo once; the form shows the restored values.
4. Add Delay on the `true` branch (5 seconds) and Transform on the `false` branch (`result` = Condition, path `result`), then a Merge connected to both.
5. Leave one required field empty on purpose and press Publish: the toast lists it, the problems list opens, the node is outlined in amber (the warning is now blocking: it appears in the list as "Blocks publishing").
6. Fix it, press Publish: "Published version 1". Press Run: the run succeeds.
7. Disconnect one node: it gets a warning ("not connected to the trigger"), Publish is refused with a red problem, and Run is refused too.
8. Undo and redo a few edits; text fields show the restored values.

Note anything that looks wrong in the PR description instead of fixing it silently.

- [ ] **Step 6: Commit**

```bash
git add docs apps .cursor
git commit -m "docs: record ADR-0017 and document generated node forms"
```

After the branch is merged (and only after the user confirms), update the Notion roadmap: mark M2 stage 3 done and record the decision that nodes not connected to the trigger are a warning in the editor but are rejected at publish and test run.
