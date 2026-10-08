import { describe, expect, it } from 'vitest';
import { emptyGraph } from '../workflow/graph';
import { FinishRunTaskInput, InterpreterInput, RunNodeInput, START_RUN_TASK } from './tasks';

const ids = {
  workspaceId: '00000000-0000-4000-8000-000000000002',
  runId: '00000000-0000-4000-8000-000000000010',
};

describe('task contracts', () => {
  it('parses an interpreter input', () => {
    const input = { ...ids, graph: emptyGraph, triggerPayload: { email: 'ada@example.com' } };
    expect(InterpreterInput.parse(input)).toEqual(input);
  });

  it('rejects a run-node input whose payload is not an object', () => {
    const input = {
      ...ids,
      node: { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
      inputs: {},
      triggerPayload: 'ada',
    };
    expect(RunNodeInput.safeParse(input).success).toBe(false);
  });

  it('parses a failed finish with the failed node ids', () => {
    const input = {
      ...ids,
      outcome: 'failed',
      error: { message: 'nodes failed: contact', failedNodes: ['contact'] },
    };
    expect(FinishRunTaskInput.parse(input)).toEqual(input);
  });

  it('names the start-run task', () => {
    expect(START_RUN_TASK).toBe('wira-start-run');
  });
});
