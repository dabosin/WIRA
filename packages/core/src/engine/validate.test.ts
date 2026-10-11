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
        edges: [
          { id: 'e1', source: 'trigger', sourceHandle: 'true', target: 'name' },
          { id: 'e2', source: 'trigger', sourceHandle: 'false', target: 'name' },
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
});
