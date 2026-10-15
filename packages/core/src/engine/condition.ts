import type { ConditionParameters, ConditionRule } from '@wira/contracts';
import { readJsonPointer } from './pointer';

export function evaluateCondition(parameters: ConditionParameters, inputs: unknown): boolean {
  const results = parameters.rules.map((rule) =>
    evaluateRule(rule, readJsonPointer(inputs, rule.pointer)),
  );
  return parameters.combinator === 'all' ? results.every(Boolean) : results.some(Boolean);
}

function evaluateRule(rule: ConditionRule, actual: unknown): boolean {
  switch (rule.operator) {
    case 'equals':
      return actual !== undefined && jsonEqual(actual, rule.value);
    case 'notEquals':
      return !(actual !== undefined && jsonEqual(actual, rule.value));
    case 'greaterThan':
      return typeof actual === 'number' && typeof rule.value === 'number' && actual > rule.value;
    case 'lessThan':
      return typeof actual === 'number' && typeof rule.value === 'number' && actual < rule.value;
    case 'contains':
      if (typeof actual === 'string') {
        return typeof rule.value === 'string' && actual.includes(rule.value);
      }
      if (Array.isArray(actual)) return actual.some((item) => jsonEqual(item, rule.value));
      return false;
    case 'exists':
      return actual !== undefined;
    case 'isEmpty':
      return isEmpty(actual);
  }
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

/** Deep equality for JSON values; object key order does not matter. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => jsonEqual(item, b[index]))
    );
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]))
  );
}
