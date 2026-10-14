import { describe, expect, it } from 'vitest';
import { DelayOutput, DelayParameters, MAX_DELAY_SECONDS, delaySeconds } from './delay';

describe('Delay', () => {
  it('converts each unit to seconds', () => {
    expect(delaySeconds({ amount: 5, unit: 'seconds' })).toBe(5);
    expect(delaySeconds({ amount: 2, unit: 'minutes' })).toBe(120);
    expect(delaySeconds({ amount: 3, unit: 'hours' })).toBe(10_800);
    expect(delaySeconds({ amount: 1, unit: 'days' })).toBe(86_400);
  });

  it('accepts exactly 7 days', () => {
    expect(DelayParameters.safeParse({ amount: 7, unit: 'days' }).success).toBe(true);
    expect(MAX_DELAY_SECONDS).toBe(604_800);
  });

  it('rejects more than 7 days', () => {
    expect(DelayParameters.safeParse({ amount: 604_801, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 8, unit: 'days' }).success).toBe(false);
  });

  it('rejects zero, fractions, unknown units and extra keys', () => {
    expect(DelayParameters.safeParse({ amount: 0, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1.5, unit: 'seconds' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1, unit: 'weeks' }).success).toBe(false);
    expect(DelayParameters.safeParse({ amount: 1, unit: 'seconds', x: 1 }).success).toBe(false);
  });

  it('rejects extra keys in the output', () => {
    expect(DelayOutput.safeParse({ x: 1 }).success).toBe(false);
  });
});
