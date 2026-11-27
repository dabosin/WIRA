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
      at(
        parameterJsonSchema(conditionDefinition),
        'properties',
        'rules',
        'items',
        'oneOf',
        index,
        'properties',
        key,
      );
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
