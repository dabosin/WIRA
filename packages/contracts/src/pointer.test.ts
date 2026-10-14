import { describe, expect, it } from 'vitest';
import { JsonPointer } from './pointer';

describe('JsonPointer', () => {
  it('accepts a pointer that starts with a slash', () => {
    expect(JsonPointer.safeParse('/trigger/email').success).toBe(true);
  });

  it('rejects text without a leading slash', () => {
    expect(JsonPointer.safeParse('trigger/email').success).toBe(false);
  });
});
