import type { JsonObject, RunNodeInput } from '@wira/contracts';
import { PermanentNodeError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry } from '../nodes/registry';
import { finishDelayStep, startDelayStep } from './delay-step';
import type { StepRef, StepStore } from './execute-step';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';
const stepId = '00000000-0000-4000-8000-000000000003';

function recordingStore() {
  const calls: { method: string; step?: StepRef; output?: JsonObject; message?: string }[] = [];
  const store: StepStore = {
    async startRun() {},
    async startStep() {
      calls.push({ method: 'startStep' });
      return { stepId };
    },
    async succeedStep(step, output) {
      calls.push({ method: 'succeedStep', step, output });
    },
    async failStep(step, message) {
      calls.push({ method: 'failStep', step, message });
    },
    async skipStep() {},
    async finishRun() {},
  };
  return { store, calls };
}

function delayInput(parameters: JsonObject, type = 'delay'): RunNodeInput {
  return {
    workspaceId,
    runId,
    node: { id: 'wait', type, typeVersion: 1, parameters },
    inputs: {},
    triggerPayload: {},
    carried: [],
  };
}

describe('startDelayStep', () => {
  it('starts the step and returns how long to sleep', async () => {
    const { store, calls } = recordingStore();

    const started = await startDelayStep(
      store,
      workerNodeRegistry,
      delayInput({ amount: 2, unit: 'minutes' }),
    );

    expect(started).toEqual({ stepId, seconds: 120 });
    expect(calls.map((call) => call.method)).toEqual(['startStep']);
  });

  it('fails the step for invalid parameters', async () => {
    const { store, calls } = recordingStore();

    await expect(
      startDelayStep(store, workerNodeRegistry, delayInput({ amount: 8, unit: 'days' })),
    ).rejects.toBeInstanceOf(PermanentNodeError);
    expect(calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
    expect(calls[1]?.step).toEqual({ workspaceId, runId, nodeId: 'wait', stepId });
  });

  it('fails the step for a node that is not a sleep node', async () => {
    const { store, calls } = recordingStore();

    await expect(
      startDelayStep(store, workerNodeRegistry, delayInput({}, 'merge')),
    ).rejects.toBeInstanceOf(PermanentNodeError);
    expect(calls.map((call) => call.method)).toEqual(['startStep', 'failStep']);
  });
});

describe('finishDelayStep', () => {
  it('marks the step succeeded with an empty output', async () => {
    const { store, calls } = recordingStore();

    await finishDelayStep(store, { workspaceId, runId, nodeId: 'wait', stepId });

    expect(calls).toEqual([
      {
        method: 'succeedStep',
        step: { workspaceId, runId, nodeId: 'wait', stepId },
        output: {},
      },
    ]);
  });
});
