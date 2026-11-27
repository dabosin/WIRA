import { describe, expect, it } from 'vitest';
import { ConditionParameters } from './condition';

describe('ConditionParameters', () => {
  it('accepts value rules and presence rules', () => {
    const parameters = {
      combinator: 'any',
      rules: [
        { pointer: '/trigger/age', operator: 'greaterThan', value: 17 },
        { pointer: '/trigger/email', operator: 'exists' },
      ],
    };
    expect(ConditionParameters.parse(parameters)).toEqual(parameters);
  });

  it('requires a value for value operators', () => {
    const rule = { pointer: '/trigger/age', operator: 'equals' };
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(false);
  });

  it('rejects a value on exists and isEmpty', () => {
    for (const operator of ['exists', 'isEmpty']) {
      const rule = { pointer: '/trigger/age', operator, value: 1 };
      expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(
        false,
      );
    }
  });

  it('requires at least one rule', () => {
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [] }).success).toBe(false);
  });

  it('rejects a pointer that does not start with a slash', () => {
    const rule = { pointer: 'trigger/age', operator: 'exists' };
    expect(ConditionParameters.safeParse({ combinator: 'all', rules: [rule] }).success).toBe(false);
  });

  it('rejects unknown keys', () => {
    const rule = { pointer: '/a', operator: 'exists' };
    expect(
      ConditionParameters.safeParse({ combinator: 'all', rules: [rule], extra: true }).success,
    ).toBe(false);
  });
});
