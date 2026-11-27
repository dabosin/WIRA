import type { JsonObject } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import type { NodeContext } from './registry';
import { manualTrigger } from './manual-trigger';

function context(triggerPayload: JsonObject): NodeContext {
  return {
    workspaceId: '00000000-0000-4000-8000-000000000001',
    runId: '00000000-0000-4000-8000-000000000002',
    stepId: '00000000-0000-4000-8000-000000000003',
    triggerPayload,
    carried: [],
  };
}

describe('manualTrigger', () => {
  it('returns the trigger payload', async () => {
    const output = await manualTrigger({}, {}, context({ email: 'ada@example.com' }));
    expect(output).toEqual({ output: { email: 'ada@example.com' }, handle: null });
  });
});
