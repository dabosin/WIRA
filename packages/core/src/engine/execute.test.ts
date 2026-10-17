import type { JsonObject, NodeResult, WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { describe, expect, it, vi } from 'vitest';
import { executeGraph, type GraphCallbacks } from './execute';
import { failingBranch, fanOutJoin, fanOutJoinPayload } from './fixtures';

function hold() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

function node(id: string, type = 'transform'): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

/** trigger → check → (true: yes → after) / (false: no) ; yes and no → merge */
const branching: WorkflowGraph = {
  formatVersion: 1,
  nodes: [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('yes'),
    node('after'),
    node('no'),
    node('merge', 'merge'),
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'check' },
    { id: 'e2', source: 'check', sourceHandle: 'true', target: 'yes' },
    { id: 'e3', source: 'yes', target: 'after' },
    { id: 'e4', source: 'check', sourceHandle: 'false', target: 'no' },
    { id: 'e5', source: 'yes', target: 'merge' },
    { id: 'e6', source: 'no', target: 'merge' },
  ],
};

function recorder(handles: Record<string, string> = {}, fail: string[] = []) {
  const ran: string[] = [];
  const skipped: string[] = [];
  const inputs: Record<string, JsonObject> = {};
  const callbacks: GraphCallbacks = {
    async run(item, received): Promise<NodeResult> {
      ran.push(item.id);
      inputs[item.id] = received;
      if (fail.includes(item.id)) throw new Error(`${item.id} failed`);
      return { output: { from: item.id }, handle: handles[item.id] ?? null };
    },
    async skip(item) {
      skipped.push(item.id);
    },
  };
  return { callbacks, ran, skipped, inputs };
}

function carriedRecorder(handles: Record<string, string> = {}, utility: string[] = []) {
  const carried: Record<string, string[]> = {};
  const callbacks: GraphCallbacks = {
    async run(item, _inputs, context): Promise<NodeResult> {
      carried[item.id] = context.carried;
      return { output: { from: item.id }, handle: handles[item.id] ?? null };
    },
    async skip() {},
    isUtility: (item) => utility.includes(item.id),
  };
  return { callbacks, carried };
}

describe('carried steps', () => {
  it('carries the step of the branch that ran into a Merge', async () => {
    const taken = carriedRecorder({ check: 'true' });
    await executeGraph(branching, taken.callbacks);
    expect(taken.carried.merge).toEqual(['yes']);

    const other = carriedRecorder({ check: 'false' });
    await executeGraph(branching, other.callbacks);
    expect(other.carried.merge).toEqual(['no']);
  });

  it('looks through a utility step and stops at a Condition', async () => {
    const run = carriedRecorder({ check: 'true' }, ['yes']);
    await executeGraph(branching, run.callbacks);
    expect(run.carried.merge).toEqual([]);
  });

  it('carries nothing when a Condition is wired straight to the Merge', async () => {
    const direct: WorkflowGraph = {
      formatVersion: 1,
      nodes: [
        node('trigger', 'manual-trigger'),
        node('check', 'condition'),
        node('other'),
        node('merge', 'merge'),
      ],
      edges: [
        { id: 'e1', source: 'trigger', target: 'check' },
        { id: 'e2', source: 'check', sourceHandle: 'true', target: 'merge' },
        { id: 'e3', source: 'check', sourceHandle: 'false', target: 'other' },
        { id: 'e4', source: 'other', target: 'merge' },
      ],
    };
    const run = carriedRecorder({ check: 'true' });
    await executeGraph(direct, run.callbacks);
    expect(run.carried.merge).toEqual([]);
  });

  it('carries every active branch of a parallel fan-out', async () => {
    const run = carriedRecorder();
    await executeGraph(fanOutJoin, run.callbacks);
    expect(run.carried.merge).toEqual(['name', 'contact']);
    expect(run.carried.join).toEqual(['merge']);
    expect(run.carried.trigger).toEqual([]);
  });
});

describe('executeGraph', () => {
  it('starts both branches before either finishes and gives the join every ancestor', async () => {
    const name = hold();
    const contact = hold();
    const seen: Record<string, JsonObject> = {};
    const started: string[] = [];

    const pending = executeGraph(fanOutJoin, {
      run(item, inputs) {
        started.push(item.id);
        seen[item.id] = inputs;
        const gate =
          item.id === 'name' ? name.gate : item.id === 'contact' ? contact.gate : undefined;
        return Promise.resolve(gate).then(() => ({ output: { from: item.id }, handle: null }));
      },
      skip: async () => {},
    });
    await vi.waitFor(() => {
      expect(started).toContain('name');
      expect(started).toContain('contact');
    });
    expect(started).not.toContain('join');

    name.release();
    contact.release();
    const result = await pending;

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: [] });
    expect(seen.trigger).toEqual({});
    expect(seen.name).toEqual({ trigger: { from: 'trigger' } });
    expect(seen.merge).toEqual({
      trigger: { from: 'trigger' },
      name: { from: 'name' },
      contact: { from: 'contact' },
    });
    expect(seen.join).toEqual({ ...seen.merge, merge: { from: 'merge' } });
  });

  it('blocks the descendants of a failed node and still runs the other branch', async () => {
    const { callbacks, ran, skipped } = recorder({}, ['contact']);
    const result = await executeGraph(failingBranch, callbacks);

    expect(result.status).toBe('failed');
    if (result.status === 'failed') expect(result.failedNodes).toEqual(['contact']);
    expect(ran).toContain('name');
    expect(ran).not.toContain('join');
    expect(skipped).toEqual([]);
  });

  it('runs the taken branch, skips the other, and merges after one finished branch', async () => {
    const { callbacks, ran, skipped, inputs } = recorder({ check: 'true' });
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: ['no'] });
    expect(ran).toEqual(expect.arrayContaining(['trigger', 'check', 'yes', 'after', 'merge']));
    expect(ran).not.toContain('no');
    expect(skipped).toEqual(['no']);
    expect(inputs.merge).toEqual({
      trigger: { from: 'trigger' },
      check: { from: 'check' },
      yes: { from: 'yes' },
    });
  });

  it('skips everything reachable only through the branch not taken', async () => {
    const { callbacks, ran, skipped } = recorder({ check: 'false' });
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'succeeded', skippedNodes: ['after', 'yes'] });
    expect(skipped.sort()).toEqual(['after', 'yes']);
    expect(ran).toContain('no');
    expect(ran).toContain('merge');
  });

  it('skips a merge when all of its branches were skipped', async () => {
    const graph: WorkflowGraph = {
      ...branching,
      nodes: [...branching.nodes, node('outer', 'condition')],
      edges: [
        { id: 'e0', source: 'trigger', target: 'outer' },
        { id: 'e1', source: 'outer', sourceHandle: 'true', target: 'check' },
        ...branching.edges.slice(1),
      ],
    };
    const { callbacks, skipped } = recorder({ outer: 'false', check: 'true' });
    const result = await executeGraph(graph, callbacks);

    expect(result.status).toBe('succeeded');
    expect(skipped.sort()).toEqual(['after', 'check', 'merge', 'no', 'yes']);
  });

  it('blocks a merge when one of its branches failed', async () => {
    const { callbacks, ran } = recorder({ check: 'true' }, ['yes']);
    const result = await executeGraph(branching, callbacks);

    expect(result).toMatchObject({ status: 'failed', failedNodes: ['yes'], skippedNodes: ['no'] });
    expect(ran).not.toContain('merge');
    expect(ran).not.toContain('after');
  });

  it('counts a node whose skip could not be recorded as failed', async () => {
    const { callbacks } = recorder({ check: 'true' });
    const result = await executeGraph(branching, {
      ...callbacks,
      skip: async () => {
        throw new Error('database down');
      },
    });

    expect(result).toMatchObject({ status: 'failed', failedNodes: ['no'], skippedNodes: [] });
  });

  it('builds the fan-out fixture around the sample payload', () => {
    expect(fanOutJoinPayload).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
    });
    expect(fanOutJoin.nodes.map((item) => item.id)).toEqual([
      'trigger',
      'name',
      'contact',
      'merge',
      'join',
    ]);
    expect(failingBranch.nodes.find((item) => item.id === 'contact')?.parameters).toEqual({
      fields: { email: '/trigger/phone' },
    });
  });
});
