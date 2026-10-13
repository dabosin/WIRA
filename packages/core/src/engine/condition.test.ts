import type { ConditionParameters, ConditionRule } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { evaluateCondition } from './condition';

const inputs = {
  trigger: {
    age: 36,
    name: 'Ada',
    email: null,
    tags: ['vip', { id: 1, kind: 'x' }],
    address: { city: 'London', zip: 'N1' },
    blank: '',
    none: [],
    nothing: {},
  },
};

function check(rule: ConditionRule): boolean {
  return evaluateCondition({ combinator: 'all', rules: [rule] }, inputs);
}

describe('evaluateCondition', () => {
  it.each<[ConditionRule, boolean]>([
    [{ pointer: '/trigger/age', operator: 'equals', value: 36 }, true],
    [{ pointer: '/trigger/age', operator: 'equals', value: '36' }, false],
    [
      { pointer: '/trigger/address', operator: 'equals', value: { zip: 'N1', city: 'London' } },
      true,
    ],
    [{ pointer: '/trigger/missing', operator: 'equals', value: null }, false],
    [{ pointer: '/trigger/age', operator: 'notEquals', value: 35 }, true],
    [{ pointer: '/trigger/age', operator: 'notEquals', value: 36 }, false],
    [{ pointer: '/trigger/missing', operator: 'notEquals', value: 5 }, true],
    [{ pointer: '/trigger/age', operator: 'greaterThan', value: 17 }, true],
    [{ pointer: '/trigger/age', operator: 'greaterThan', value: 36 }, false],
    [{ pointer: '/trigger/name', operator: 'greaterThan', value: 1 }, false],
    [{ pointer: '/trigger/missing', operator: 'greaterThan', value: 1 }, false],
    [{ pointer: '/trigger/age', operator: 'lessThan', value: 40 }, true],
    [{ pointer: '/trigger/age', operator: 'lessThan', value: 36 }, false],
    [{ pointer: '/trigger/missing', operator: 'lessThan', value: 1 }, false],
    [{ pointer: '/trigger/name', operator: 'contains', value: 'd' }, true],
    [{ pointer: '/trigger/name', operator: 'contains', value: 'z' }, false],
    [{ pointer: '/trigger/tags', operator: 'contains', value: 'vip' }, true],
    [{ pointer: '/trigger/tags', operator: 'contains', value: { kind: 'x', id: 1 } }, true],
    [{ pointer: '/trigger/tags', operator: 'contains', value: 'new' }, false],
    [{ pointer: '/trigger/age', operator: 'contains', value: 3 }, false],
    [{ pointer: '/trigger/missing', operator: 'contains', value: 'a' }, false],
    [{ pointer: '/trigger/email', operator: 'exists' }, true],
    [{ pointer: '/trigger/missing', operator: 'exists' }, false],
    [{ pointer: '/trigger/missing', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/email', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/blank', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/none', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/nothing', operator: 'isEmpty' }, true],
    [{ pointer: '/trigger/name', operator: 'isEmpty' }, false],
    [{ pointer: '/trigger/age', operator: 'isEmpty' }, false],
  ])('%j is %s', (rule, expected) => {
    expect(check(rule)).toBe(expected);
  });

  const yes: ConditionRule = { pointer: '/trigger/age', operator: 'exists' };
  const no: ConditionRule = { pointer: '/trigger/missing', operator: 'exists' };

  it('requires every rule for all', () => {
    const all = (rules: ConditionRule[]): ConditionParameters => ({ combinator: 'all', rules });
    expect(evaluateCondition(all([yes, yes]), inputs)).toBe(true);
    expect(evaluateCondition(all([yes, no]), inputs)).toBe(false);
  });

  it('requires one rule for any', () => {
    const any = (rules: ConditionRule[]): ConditionParameters => ({ combinator: 'any', rules });
    expect(evaluateCondition(any([no, yes]), inputs)).toBe(true);
    expect(evaluateCondition(any([no, no]), inputs)).toBe(false);
  });
});
