import { nodeDefinitions, type WorkflowGraph } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { validateGraph } from './validate';

const trigger = { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} };
const name = {
  id: 'name',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/trigger/firstName' } },
};
const condition = {
  id: 'check',
  type: 'condition',
  typeVersion: 1,
  parameters: { combinator: 'all', rules: [{ pointer: '/trigger/age', operator: 'exists' }] },
};
const merge = { id: 'merge', type: 'merge', typeVersion: 1, parameters: {} };
const delay = {
  id: 'wait',
  type: 'delay',
  typeVersion: 1,
  parameters: { amount: 1, unit: 'seconds' },
};

function graph(over: Partial<WorkflowGraph> = {}): WorkflowGraph {
  return {
    formatVersion: 1,
    nodes: [trigger, name],
    edges: [{ id: 'e1', source: 'trigger', target: 'name' }],
    ...over,
  };
}

function codes(over: Partial<WorkflowGraph>): string[] {
  return validateGraph(graph(over), nodeDefinitions).map((issue) => issue.code);
}

describe('validateGraph', () => {
  it('accepts a trigger connected to a transform', () => {
    expect(validateGraph(graph(), nodeDefinitions)).toEqual([]);
  });

  it('rejects an empty graph', () => {
    expect(codes({ nodes: [], edges: [] })).toContain('trigger_count');
  });

  it('rejects two triggers', () => {
    expect(codes({ nodes: [trigger, { ...trigger, id: 'other' }] })).toContain('trigger_count');
  });

  it('rejects a cycle', () => {
    const loop = { id: 'loop', type: 'transform', typeVersion: 1, parameters: { fields: {} } };
    expect(
      codes({
        nodes: [trigger, loop],
        edges: [
          { id: 'e1', source: 'trigger', target: 'loop' },
          { id: 'e2', source: 'loop', target: 'loop' },
        ],
      }),
    ).toContain('cycle');
  });

  it('rejects a dangling edge', () => {
    expect(codes({ edges: [{ id: 'e1', source: 'trigger', target: 'missing' }] })).toContain(
      'dangling_edge',
    );
  });

  it('rejects an unknown node type', () => {
    expect(codes({ nodes: [{ ...trigger, type: 'nope' }] })).toContain('unknown_node');
  });

  it('rejects parameters that miss the schema', () => {
    expect(
      codes({
        nodes: [trigger, { ...name, parameters: { fields: { first: '' } } }],
      }),
    ).toContain('invalid_parameters');
  });

  it('rejects a node the trigger cannot reach', () => {
    const orphan = { ...name, id: 'orphan' };
    expect(codes({ nodes: [trigger, name, orphan] })).toContain('unreachable');
  });

  it('rejects a duplicate node id', () => {
    expect(codes({ nodes: [trigger, trigger] })).toContain('duplicate_id');
  });

  it('accepts edges from two handles of one node to the same target', () => {
    expect(
      codes({
        nodes: [trigger, condition, merge],
        edges: [
          { id: 'e0', source: 'trigger', target: 'check' },
          { id: 'e1', source: 'check', sourceHandle: 'true', target: 'merge' },
          { id: 'e2', source: 'check', sourceHandle: 'false', target: 'merge' },
        ],
      }),
    ).not.toContain('duplicate_edge');
  });

  it('rejects a duplicate edge from the same handle', () => {
    expect(
      codes({
        edges: [
          { id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' },
          { id: 'e2', source: 'trigger', sourceHandle: 'true', target: 'name' },
        ],
      }),
    ).toContain('duplicate_edge');
  });

  it('accepts a branching graph with a merge and a delay', () => {
    const issues = validateGraph(
      graph({
        nodes: [trigger, condition, delay, name, merge],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'wait' },
          { id: 'e3', source: 'check', sourceHandle: 'false', target: 'name' },
          { id: 'e4', source: 'wait', target: 'merge' },
          { id: 'e5', source: 'name', target: 'merge' },
        ],
      }),
      nodeDefinitions,
    );
    expect(issues).toEqual([]);
  });

  it('rejects a named handle on a node with one unnamed output', () => {
    expect(
      codes({ edges: [{ id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' }] }),
    ).toContain('invalid_handle');
  });

  it('rejects an edge without a handle from a condition', () => {
    expect(
      codes({
        nodes: [trigger, condition, name],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', target: 'name' },
        ],
      }),
    ).toContain('invalid_handle');
  });

  it('rejects a second input on a node that accepts one', () => {
    expect(
      codes({
        nodes: [trigger, condition, name],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'name' },
          { id: 'e3', source: 'trigger', target: 'name' },
        ],
      }),
    ).toContain('too_many_inputs');
  });

  it('accepts several inputs on a merge', () => {
    expect(
      codes({
        nodes: [trigger, condition, merge],
        edges: [
          { id: 'e1', source: 'trigger', target: 'check' },
          { id: 'e2', source: 'check', sourceHandle: 'true', target: 'merge' },
          { id: 'e3', source: 'check', sourceHandle: 'false', target: 'merge' },
        ],
      }),
    ).not.toContain('too_many_inputs');
  });

  describe('delay_too_long', () => {
    const days = (id: string, amount: number) => ({
      id,
      type: 'delay',
      typeVersion: 1,
      parameters: { amount, unit: 'days' },
    });

    it('rejects chained delays that add up to more than 7 days', () => {
      expect(
        codes({
          nodes: [trigger, days('a', 4), days('b', 4)],
          edges: [
            { id: 'e1', source: 'trigger', target: 'a' },
            { id: 'e2', source: 'a', target: 'b' },
          ],
        }),
      ).toContain('delay_too_long');
    });

    it('accepts chained delays that add up to exactly 7 days', () => {
      expect(
        codes({
          nodes: [trigger, days('a', 3), days('b', 4)],
          edges: [
            { id: 'e1', source: 'trigger', target: 'a' },
            { id: 'e2', source: 'a', target: 'b' },
          ],
        }),
      ).not.toContain('delay_too_long');
    });

    it('does not add delays on parallel branches', () => {
      expect(
        codes({
          nodes: [trigger, condition, days('a', 5), days('b', 5)],
          edges: [
            { id: 'e1', source: 'trigger', target: 'check' },
            { id: 'e2', source: 'check', sourceHandle: 'true', target: 'a' },
            { id: 'e3', source: 'check', sourceHandle: 'false', target: 'b' },
          ],
        }),
      ).not.toContain('delay_too_long');
    });
  });

  it('rejects an incoming edge on the trigger', () => {
    expect(
      codes({
        edges: [
          { id: 'e1', source: 'trigger', target: 'name' },
          { id: 'e2', source: 'name', target: 'trigger' },
        ],
      }),
    ).toContain('trigger_incoming');
  });
});
