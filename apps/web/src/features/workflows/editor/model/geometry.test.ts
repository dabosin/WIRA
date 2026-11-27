import { describe, expect, it } from 'vitest';
import { handleFraction, snap, snapPosition } from './geometry';

describe('snap', () => {
  it('rounds to the 12 px grid', () => {
    expect(snap(17)).toBe(12);
    expect(snap(18)).toBe(24);
    expect(snapPosition({ x: 5, y: 31 })).toEqual({ x: 0, y: 36 });
  });

  it('never returns negative zero', () => {
    expect(Object.is(snap(-4), 0)).toBe(true);
  });

  it('handles half-grid and negative values', () => {
    expect(snap(6)).toBe(12);
    expect(Object.is(snap(-6), 0)).toBe(true);
    expect(snap(-18)).toBe(-12);
  });
});

describe('handleFraction', () => {
  it('places the condition outputs above and below the middle', () => {
    expect(handleFraction('true')).toBe(0.3);
    expect(handleFraction('false')).toBe(0.7);
    expect(handleFraction(null)).toBe(0.5);
  });

  it('does not resolve handle names to Object.prototype members', () => {
    expect(handleFraction('constructor')).toBe(0.5);
    expect(handleFraction('toString')).toBe(0.5);
  });
});
