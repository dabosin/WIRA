import { describe, expect, it } from 'vitest';
import { merge } from './merge';
import type { NodeContext } from './registry';

const ctx: NodeContext = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  runId: '00000000-0000-4000-8000-000000000002',
  stepId: '00000000-0000-4000-8000-000000000003',
  triggerPayload: {},
  carried: [],
};

describe('merge', () => {
  const inputs = { a: { x: 1 }, b: { y: 2 } };

  it('outputs the carried step on the unnamed handle', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['b'] })).toEqual({
      output: { y: 2 },
      handle: null,
    });
  });

  it('outputs an empty object when nothing is carried', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: [] })).toEqual({ output: {}, handle: null });
  });

  it('outputs an empty object when parallel branches are carried', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['a', 'b'] })).toEqual({
      output: {},
      handle: null,
    });
  });

  it('outputs an empty object when the carried step has no stored output', async () => {
    expect(await merge({}, inputs, { ...ctx, carried: ['gone'] })).toEqual({
      output: {},
      handle: null,
    });
  });
});
