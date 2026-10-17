import { describe, expect, it } from 'vitest';
import { condition } from './condition';
import type { NodeContext } from './registry';

const ctx: NodeContext = {
  workspaceId: '00000000-0000-4000-8000-000000000001',
  runId: '00000000-0000-4000-8000-000000000002',
  stepId: '00000000-0000-4000-8000-000000000003',
  triggerPayload: {},
  carried: [],
};

const adult = {
  combinator: 'all',
  rules: [{ pointer: '/trigger/age', operator: 'greaterThan', value: 17 }],
};

describe('condition', () => {
  it('takes the true handle when the rules match', async () => {
    expect(await condition(adult, { trigger: { age: 36 } }, ctx)).toEqual({
      output: { result: true },
      handle: 'true',
    });
  });

  it('takes the false handle when they do not, including a missing value', async () => {
    expect(await condition(adult, { trigger: { age: 12 } }, ctx)).toEqual({
      output: { result: false },
      handle: 'false',
    });
    expect(await condition(adult, { trigger: {} }, ctx)).toMatchObject({ handle: 'false' });
  });

  it('rejects invalid parameters', async () => {
    await expect(condition({ combinator: 'all', rules: [] }, {}, ctx)).rejects.toThrow();
  });
});
