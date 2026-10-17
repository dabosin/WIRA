import type { JsonObject, RunNodeInput } from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry, type NodeContext, type NodeRegistry } from '../nodes/registry';
import { executeStep, type StepRef, type StepStore } from './execute-step';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';
const stepId = '00000000-0000-4000-8000-000000000003';

type StoreCall =
  | { method: 'startStep'; input: RunNodeInput }
  | { method: 'succeedStep'; workspaceId: string; stepId: string; output: JsonObject }
  | { method: 'failStep'; workspaceId: string; stepId: string; message: string };

function recordingStore(): StepStore & { calls: StoreCall[]; refs: StepRef[] } {
  const calls: StoreCall[] = [];
  const refs: StepRef[] = [];
  return {
    calls,
    refs,
    async startRun() {},
    async startStep(input) {
      calls.push({ method: 'startStep', input });
      return { stepId };
    },
    async succeedStep(step, output) {
      refs.push(step);
      calls.push({
        method: 'succeedStep',
        workspaceId: step.workspaceId,
        stepId: step.stepId,
        output,
      });
    },
    async failStep(step, message) {
      refs.push(step);
      calls.push({
        method: 'failStep',
        workspaceId: step.workspaceId,
        stepId: step.stepId,
        message,
      });
    },
    async skipStep() {},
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
      if (registered?.execution !== 'task') return registered;
      return {
        ...registered,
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
    carried: [],
    ...overrides,
  };
}

describe('executeStep', () => {
  it('starts the step, writes the transform output, and returns it', async () => {
    const store = recordingStore();
    const nodes = registry();

    const result = await executeStep(store, nodes, nodeInput());

    expect(result).toEqual({ output: { email: 'ada@example.com' }, handle: null });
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
    expect(store.refs).toEqual([{ workspaceId, runId, nodeId: 'contact', stepId }]);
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

  it('returns the handle a condition takes', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: {
        id: 'check',
        type: 'condition',
        typeVersion: 1,
        parameters: {
          combinator: 'all',
          rules: [{ pointer: '/trigger/email', operator: 'exists' }],
        },
      },
    });

    expect(await executeStep(store, registry(), input)).toEqual({
      output: { result: true },
      handle: 'true',
    });
    expect(store.calls[1]).toMatchObject({ method: 'succeedStep', output: { result: true } });
  });

  it('fails the step for a node that runs in the interpreter', async () => {
    const store = recordingStore();
    const input = nodeInput({
      node: {
        id: 'wait',
        type: 'delay',
        typeVersion: 1,
        parameters: { amount: 1, unit: 'seconds' },
      },
    });

    await expect(executeStep(store, registry(), input)).rejects.toBeInstanceOf(PermanentNodeError);
    expect(store.calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });

  it('fails the step when an implementation returns a handle its definition lacks', async () => {
    const store = recordingStore();
    const broken: NodeRegistry = {
      get(type, version) {
        const registered = workerNodeRegistry.get(type, version);
        if (registered?.execution !== 'task') return registered;
        return { ...registered, implementation: async () => ({ output: {}, handle: 'maybe' }) };
      },
    };

    await expect(executeStep(store, broken, nodeInput())).rejects.toBeInstanceOf(
      PermanentNodeError,
    );
    expect(store.calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });
});

it('gives the node the steps carried into it', async () => {
  const store = recordingStore();
  const result = await executeStep(
    store,
    workerNodeRegistry,
    nodeInput({
      node: { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} },
      inputs: { contact: { email: 'ada@example.com' } },
      carried: ['contact'],
    }),
  );
  expect(result).toEqual({ output: { email: 'ada@example.com' }, handle: null });
});
