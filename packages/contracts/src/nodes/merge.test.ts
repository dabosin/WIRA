import { describe, expect, it } from 'vitest';
import { MergeOutput, MergeParameters } from './merge';

describe('Merge', () => {
  it('has empty strict parameters', () => {
    expect(MergeParameters.safeParse({}).success).toBe(true);
    expect(MergeParameters.safeParse({ x: 1 }).success).toBe(false);
  });

  it('accepts any JSON object as output', () => {
    expect(MergeOutput.safeParse({}).success).toBe(true);
    expect(MergeOutput.safeParse({ email: 'ada@example.com' }).success).toBe(true);
    expect(MergeOutput.safeParse([]).success).toBe(false);
  });
});
