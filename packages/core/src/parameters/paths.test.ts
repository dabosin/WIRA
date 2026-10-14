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
