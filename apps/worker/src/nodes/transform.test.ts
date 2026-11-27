import type { JsonObject } from '@wira/contracts';
import { transformDefinition } from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import type { NodeContext } from './registry';
import { transform } from './transform';

function context(triggerPayload: JsonObject): NodeContext {
  return {
    workspaceId: '00000000-0000-4000-8000-000000000001',
    runId: '00000000-0000-4000-8000-000000000002',
    stepId: '00000000-0000-4000-8000-000000000003',
    triggerPayload,
    carried: [],
  };
}

describe('transform', () => {
  it('maps pointers into the inputs', async () => {
    const output = await transform(
      { fields: { email: '/trigger/email', first: '/name/first' } },
      { trigger: { email: 'ada@example.com' }, name: { first: 'Ada' } },
      context({}),
    );
    expect(output).toEqual({ output: { email: 'ada@example.com', first: 'Ada' }, handle: null });
  });

  it('fails permanently when a pointer resolves to nothing', async () => {
    await expect(
      transform({ fields: { email: '/trigger/phone' } }, { trigger: {} }, context({})),
    ).rejects.toBeInstanceOf(PermanentNodeError);
  });

  it('rejects parameters without fields', () => {
    expect(transformDefinition.parameters.safeParse({}).success).toBe(false);
  });
});
