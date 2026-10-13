import { describe, expect, it } from 'vitest';
import { delaySecondsFor } from './delay';

describe('delaySecondsFor', () => {
  it('converts validated parameters to seconds', () => {
    expect(delaySecondsFor({ amount: 2, unit: 'minutes' })).toBe(120);
  });

  it('rejects invalid parameters', () => {
    expect(() => delaySecondsFor({ amount: 8, unit: 'days' })).toThrow();
    expect(() => delaySecondsFor({})).toThrow();
  });
});
