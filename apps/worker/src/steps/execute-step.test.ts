import type { JsonObject, RunNodeInput } from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry, type NodeContext, type NodeRegistry } from '../nodes/registry';
import { executeStep, type StepStore } from './execute-step';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';
const stepId = '00000000-0000-4000-8000-000000000003';

type StoreCall =
  | { method: 'startStep'; input: RunNodeInput }
  | { method: 'succeedStep'; workspaceId: string; stepId: string; output: JsonObject }
  | { method: 'failStep'; workspaceId: string; stepId: string; message: string };

function recordingStore(): StepStore & { calls: StoreCall[] } {
  const calls: StoreCall[] = [];
  return {
    calls,
    async startRun() {},
    async startStep(input) {
      calls.push({ method: 'startStep', input });
      return { stepId };
    },
    async succeedStep(id, finishedStepId, output) {
      calls.push({ method: 'succeedStep', workspaceId: id, stepId: finishedStepId, output });
    },
    async failStep(id, failedStepId, message) {
      calls.push({ method: 'failStep', workspaceId: id, stepId: failedStepId, message });
    },
    async finishRun() {},
  };
}

function registry(): NodeRegistry & { seenStepId?: string } {
  const seen: { stepId?: string } = {};
  return {
    get seenStepId() {
      return seen.stepId;
    },
    get(type, version) {
      const registered = workerNodeRegistry.get(type, version);
      if (!registered) return undefined;
      return {
        definition: registered.definition,
        implementation: async (parameters, inputs, ctx: NodeContext) => {
          seen.stepId = ctx.stepId;
          return registered.implementation(parameters, inputs, ctx);
        },
      };
    },
  };
}

function nodeInput(overrides: Partial<RunNodeInput> = {}): RunNodeInput {
  return {
    workspaceId,
    runId,
    node: {
      id: 'contact',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { email: '/trigger/email' } },
    },
    inputs: { trigger: { email: 'ada@example.com' } },
    triggerPayload: {},
    ...overrides,
  };
}

describe('executeStep', () => {
  it('starts the step, writes the transform output, and returns it', async () => {
    const store = recordingStore();
    const nodes = registry();

    const output = await executeStep(store, nodes, nodeInput());

    expect(output).toEqual({ email: 'ada@example.com' });
    expect(store.calls).toEqual([
      { method: 'startStep', input: nodeInput() },
      {
        method: 'succeedStep',
        workspaceId,
        stepId,
        output: { email: 'ada@example.com' },
      },
    ]);
    expect(nodes.seenStepId).toBe(stepId);
  });

  it('fails the step when a pointer resolves to nothing', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: {
        id: 'contact',
        type: 'transform',
        typeVersion: 1,
        parameters: { fields: { email: '/trigger/phone' } },
      },
      inputs: { trigger: {} },
    });

    await expect(executeStep(store, registry(), input)).rejects.toBeInstanceOf(PermanentNodeError);

    expect(store.calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
    const failure = store.calls[1];
    expect(failure).toMatchObject({ method: 'failStep', workspaceId, stepId });
    if (failure?.method === 'failStep') expect(failure.message).toContain('/trigger/phone');
  });

  it('fails the step when the node type is unknown', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: { id: 'missing', type: 'not-a-node', typeVersion: 1, parameters: {} },
    });

    await expect(executeStep(store, registry(), input)).rejects.toBeInstanceOf(PermanentNodeError);
    expect(store.calls[0]).toEqual({ method: 'startStep', input });
    expect(store.calls[1]).toMatchObject({ method: 'failStep', workspaceId, stepId });
  });
});
