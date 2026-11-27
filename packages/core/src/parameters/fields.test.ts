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
    expect(item.variants[0]?.properties.map((property) => property.key)).toEqual([
      'pointer',
      'value',
    ]);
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

  it('seeds a pointer field with the given pointer and leaves other kinds alone', () => {
    expect(initialValue({ kind: 'pointer' })).toBeUndefined();
    expect(initialValue({ kind: 'pointer' }, '/trigger')).toBe('/trigger');
    expect(initialValue({ kind: 'string' }, '/trigger')).toBeUndefined();
  });

  it('seeds required pointer properties of an object, not containers', () => {
    const field: ParameterField = {
      kind: 'object',
      properties: [
        { key: 'source', required: true, field: { kind: 'pointer' } },
        { key: 'maybe', required: false, field: { kind: 'pointer' } },
      ],
    };
    expect(initialParameters(field, '/trigger')).toEqual({ source: '/trigger' });
    expect(initialParameters(fieldsOf(transformDefinition), '/trigger')).toEqual({ fields: {} });
    expect(initialParameters(fieldsOf(conditionDefinition), '/trigger')).toEqual(
      initialParameters(fieldsOf(conditionDefinition)),
    );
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
