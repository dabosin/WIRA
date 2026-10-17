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

function issuesFor(over: Partial<WorkflowGraph>) {
  return validateGraph(graph(over), nodeDefinitions);
}

function paths(over: Partial<WorkflowGraph>, code: string): string[] {
  return issuesFor(over)
    .filter((issue) => issue.code === code)
    .map((issue) => (issue.path ?? []).join('.'))
    .sort();
}

describe('parameter issues', () => {
  const withDelay = (parameters: Record<string, unknown>): Partial<WorkflowGraph> => ({
    nodes: [
      trigger,
      { ...delay, parameters: parameters as WorkflowGraph['nodes'][number]['parameters'] },
    ],
    edges: [{ id: 'e1', source: 'trigger', target: 'wait' }],
  });

  it('reports a missing key as missing_parameter with its path', () => {
    expect(issuesFor(withDelay({ unit: 'seconds' }))).toEqual([
      { code: 'missing_parameter', message: 'Required', nodeId: 'wait', path: ['amount'] },
    ]);
  });

  it('reports every missing key, one issue each', () => {
    expect(paths(withDelay({}), 'missing_parameter')).toEqual(['amount', 'unit']);
  });

  it('reports a wrong value as invalid_parameters with Zod message and path', () => {
    const issues = issuesFor(withDelay({ amount: 0, unit: 'seconds' }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'invalid_parameters',
      nodeId: 'wait',
      path: ['amount'],
    });
  });

  it('reports the seven day limit with an empty path', () => {
    const issues = issuesFor(withDelay({ amount: 8, unit: 'days' }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: 'invalid_parameters',
      message: 'A delay can be at most 7 days',
      path: [],
    });
  });

  it('reports an empty rule list as "Add at least one"', () => {
    const issues = issuesFor({
      nodes: [trigger, { ...condition, parameters: { combinator: 'all', rules: [] } }],
      edges: [{ id: 'e1', source: 'trigger', target: 'check' }],
    });
    expect(issues).toEqual([
      { code: 'missing_parameter', message: 'Add at least one', nodeId: 'check', path: ['rules'] },
    ]);
  });

  it('reports a missing operator and a missing value inside a rule', () => {
    const rules = (rule: Record<string, unknown>) =>
      ({
        nodes: [
          trigger,
          { ...condition, parameters: { combinator: 'all', rules: [rule] } },
        ] as WorkflowGraph['nodes'],
        edges: [{ id: 'e1', source: 'trigger', target: 'check' }],
      }) satisfies Partial<WorkflowGraph>;
    expect(paths(rules({ pointer: '/trigger/a' }), 'missing_parameter')).toEqual([
      'rules.0.operator',
    ]);
    expect(
      paths(rules({ pointer: '/trigger/a', operator: 'equals' }), 'missing_parameter'),
    ).toEqual(['rules.0.value']);
  });
});

describe('pointers', () => {
  const transformReading = (id: string, pointer: string) => ({
    id,
    type: 'transform',
    typeVersion: 1,
    parameters: { fields: { a: pointer } },
  });

  it('accepts the trigger and indirect ancestors', () => {
    const first = transformReading('first', '/trigger/x');
    const second = transformReading('second', '/first/a');
    expect(
      codes({
        nodes: [trigger, first, second],
        edges: [
          { id: 'e1', source: 'trigger', target: 'first' },
          { id: 'e2', source: 'first', target: 'second' },
        ],
      }),
    ).toEqual([]);
  });

  it('rejects a pointer to a node on a sibling branch', () => {
    const issues = issuesFor({
      nodes: [trigger, condition, delay, transformReading('bad', '/wait/x')],
      edges: [
        { id: 'e1', source: 'trigger', target: 'check' },
        { id: 'e2', source: 'check', sourceHandle: 'true', target: 'wait' },
        { id: 'e3', source: 'check', sourceHandle: 'false', target: 'bad' },
      ],
    });
    expect(issues).toEqual([
      expect.objectContaining({ code: 'invalid_pointer', nodeId: 'bad', path: ['fields', 'a'] }),
    ]);
  });

  it('rejects a pointer to a downstream node and to a node that does not exist', () => {
    expect(
      codes({
        nodes: [
          trigger,
          transformReading('early', '/late/x'),
          transformReading('late', '/trigger/x'),
        ],
        edges: [
          { id: 'e1', source: 'trigger', target: 'early' },
          { id: 'e2', source: 'early', target: 'late' },
        ],
      }),
    ).toEqual(['invalid_pointer']);
    expect(
      codes({
        nodes: [trigger, transformReading('lost', '/ghost/x')],
        edges: [{ id: 'e1', source: 'trigger', target: 'lost' }],
      }),
    ).toEqual(['invalid_pointer']);
  });

  it('rejects a pointer at a branch step after the Merge, but not inside the branch', () => {
    const branchStep = transformReading('left', '/check/x');
    const edges = [
      { id: 'e1', source: 'trigger', target: 'check' },
      { id: 'e2', source: 'check', sourceHandle: 'true', target: 'left' },
      { id: 'e3', source: 'check', sourceHandle: 'false', target: 'wait' },
      { id: 'e4', source: 'left', target: 'merge' },
      { id: 'e5', source: 'wait', target: 'merge' },
      { id: 'e6', source: 'merge', target: 'after' },
    ];
    const after = (pointer: string) => transformReading('after', pointer);
    const inside = transformReading('inner', '/left/x');

    expect(
      issuesFor({ nodes: [trigger, condition, branchStep, delay, merge, after('/left/x')], edges }),
    ).toEqual([
      expect.objectContaining({
        code: 'pointer_may_not_run',
        nodeId: 'after',
        path: ['fields', 'a'],
      }),
    ]);
    expect(
      codes({ nodes: [trigger, condition, branchStep, delay, merge, after('/merge/x')], edges }),
    ).toEqual([]);
    expect(
      codes({
        nodes: [trigger, condition, branchStep, delay, merge, inside, after('/check/x')],
        edges: [...edges, { id: 'e7', source: 'left', target: 'inner' }],
      }),
    ).toEqual([]);
  });

  it('accepts pointers at parallel branches that no Condition separates', () => {
    const join = transformReading('join', '/name/first');
    expect(
      codes({
        nodes: [trigger, name, { ...name, id: 'contact' }, merge, join],
        edges: [
          { id: 'e1', source: 'trigger', target: 'name' },
          { id: 'e2', source: 'trigger', target: 'contact' },
          { id: 'e3', source: 'name', target: 'merge' },
          { id: 'e4', source: 'contact', target: 'merge' },
          { id: 'e5', source: 'merge', target: 'join' },
        ],
      }),
    ).toEqual([]);
  });

  it('leaves nodes the trigger cannot reach to the unreachable issue', () => {
    expect(codes({ nodes: [trigger, name, transformReading('orphan', '/ghost/x')] })).toEqual([
      'unreachable',
    ]);
  });

  it('does not report pointers of a node whose parameters are invalid', () => {
    expect(
      codes({
        nodes: [trigger, { ...name, parameters: { fields: { a: '/ghost/x', b: '' } } }],
      }),
    ).toEqual(['invalid_parameters']);
  });
});
