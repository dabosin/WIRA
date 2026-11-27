import { describe, expect, it } from 'vitest';
import { emptyGraph } from '../workflow/graph';
import {
  FINISH_DELAY_TASK,
  FinishRunTaskInput,
  InterpreterInput,
  NodeResult,
  RunNodeInput,
  SKIP_NODE_TASK,
  START_DELAY_TASK,
  START_RUN_TASK,
  SkipNodeTaskInput,
  StartDelayResult,
} from './tasks';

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

  it('defaults the carried steps of a run-node input to none', () => {
    const input = {
      ...ids,
      node: { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} },
      inputs: {},
      triggerPayload: {},
    };
    expect(RunNodeInput.parse(input).carried).toEqual([]);
    expect(RunNodeInput.parse({ ...input, carried: ['a'] }).carried).toEqual(['a']);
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

describe('control-flow task contracts', () => {
  it('names the delay and skip tasks', () => {
    expect(START_DELAY_TASK).toBe('wira-start-delay');
    expect(FINISH_DELAY_TASK).toBe('wira-finish-delay');
    expect(SKIP_NODE_TASK).toBe('wira-skip-node');
  });

  it('parses node results with a named or unnamed handle', () => {
    expect(NodeResult.parse({ output: { result: true }, handle: 'true' })).toEqual({
      output: { result: true },
      handle: 'true',
    });
    expect(NodeResult.parse({ output: {}, handle: null })).toEqual({ output: {}, handle: null });
    expect(NodeResult.safeParse({ output: {} }).success).toBe(false);
  });

  it('parses a skip input and a delay start result', () => {
    const node = { id: 'contact', type: 'transform', typeVersion: 1, parameters: {} };
    expect(SkipNodeTaskInput.parse({ ...ids, node })).toEqual({ ...ids, node });
    const started = { stepId: '00000000-0000-4000-8000-000000000020', seconds: 2 };
    expect(StartDelayResult.parse(started)).toEqual(started);
  });
});
