import { describe, expect, it } from 'vitest';
import { merge } from './merge';
import type { NodeContext } from './registry';

const ctx: NodeContext = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  runId: '00000000-0000-4000-8000-000000000002',
  stepId: '00000000-0000-4000-8000-000000000003',
  triggerPayload: {},
};

describe('merge', () => {
  it('outputs an empty object on the unnamed handle', async () => {
    expect(await merge({}, { a: { x: 1 }, b: { y: 2 } }, ctx)).toEqual({
      output: {},
      handle: null,
    });
  });
});
