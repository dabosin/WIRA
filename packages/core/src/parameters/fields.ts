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

  const members = Array.isArray(node.oneOf)
    ? node.oneOf
    : Array.isArray(node.anyOf)
      ? node.anyOf
      : undefined;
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
export function initialValue(field: ParameterField, pointerSeed?: string): JsonValue | undefined {
  if (field.default !== undefined) return field.default;
  switch (field.kind) {
    case 'pointer':
      return pointerSeed;
    case 'object':
      return initialParameters(field, pointerSeed);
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
export function initialParameters(field: ParameterField, pointerSeed?: string): JsonObject {
  const result: JsonObject = {};
  if (field.kind !== 'object') return result;
  for (const property of field.properties) {
    const value = property.required
      ? initialValue(property.field, pointerSeed)
      : property.field.default;
    if (value !== undefined) result[property.key] = value;
  }
  return result;
}

export interface PointerRef {
  path: FieldPath;
  pointer: string;
}

/** Every pointer string in `value`, with its path, found by walking the field model. */
export function collectPointers(
  field: ParameterField,
  value: unknown,
  path: FieldPath = [],
): PointerRef[] {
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
