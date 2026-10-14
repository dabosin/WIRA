import { NodeResult, StartDelayResult } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { parseChild } from './parse-child';

const node = { id: 'contact' };

describe('parseChild', () => {
  it('returns a valid node result', () => {
    const result = { output: { a: 1 }, handle: null };
    expect(parseChild(NodeResult, result, node)).toEqual(result);
  });

  it('throws on a malformed node result so the node fails', () => {
    expect(() => parseChild(NodeResult, { output: {} }, node)).toThrow(/contact/);
  });

  it('throws on a malformed delay start result', () => {
    expect(() => parseChild(StartDelayResult, { seconds: 'x' }, node)).toThrow(/contact/);
  });
});
