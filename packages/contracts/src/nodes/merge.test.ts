import { describe, expect, it } from 'vitest';
import { MergeOutput, MergeParameters } from './merge';

describe('Merge', () => {
  it('has empty strict parameters and output', () => {
    expect(MergeParameters.safeParse({}).success).toBe(true);
    expect(MergeParameters.safeParse({ x: 1 }).success).toBe(false);
    expect(MergeOutput.safeParse({ x: 1 }).success).toBe(false);
  });
});
