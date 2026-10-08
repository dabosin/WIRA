import { describe, expect, it } from 'vitest';
import { newId } from './id';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('newId', () => {
  it('returns a UUIDv7 string', () => {
    const id = newId();
    expect(id).toMatch(UUID_V7);
  });

  it('returns distinct ids on successive calls', () => {
    expect(newId()).not.toBe(newId());
  });
});
