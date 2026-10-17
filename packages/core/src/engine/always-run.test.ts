// packages/core/src/engine/always-run.test.ts
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { alwaysRunBefore } from './always-run';
import { fanOutJoin } from './fixtures';

function node(id: string, type = 'transform'): WorkflowNode {
  return { id, type, typeVersion: 1, parameters: {} };
}

function edge(source: string, target: string, sourceHandle?: string): WorkflowEdge {
  return {
    id: `${source}${sourceHandle ? `:${sourceHandle}` : ''}->${target}`,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
  };
}

function graph(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowGraph {
  return { formatVersion: 1, nodes, edges };
}

/** trigger → check → (true: wait | false: a) → merge → b */
const diamond = graph(
  [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('wait', 'delay'),
    node('a'),
    node('merge', 'merge'),
    node('b'),
  ],
  [
    edge('trigger', 'check'),
    edge('check', 'wait', 'true'),
    edge('check', 'a', 'false'),
    edge('wait', 'merge'),
    edge('a', 'merge'),
    edge('merge', 'b'),
  ],
);

describe('alwaysRunBefore', () => {
  it('lists every earlier node of a chain', () => {
    const chain = graph(
      [node('trigger', 'manual-trigger'), node('first'), node('second')],
      [edge('trigger', 'first'), edge('first', 'second')],
    );
    expect(alwaysRunBefore(chain, 'second')).toEqual(['trigger', 'first']);
    expect(alwaysRunBefore(chain, 'trigger')).toEqual([]);
  });

  it('excludes the branches of a Condition but keeps the Condition and the Merge', () => {
    expect(alwaysRunBefore(diamond, 'wait')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'a')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'merge')).toEqual(['trigger', 'check']);
    expect(alwaysRunBefore(diamond, 'b')).toEqual(['trigger', 'check', 'merge']);
  });

  it('keeps parallel branches that no Condition separates', () => {
    expect(alwaysRunBefore(fanOutJoin, 'join')).toEqual(['trigger', 'name', 'contact', 'merge']);
    expect(alwaysRunBefore(fanOutJoin, 'merge')).toEqual(['trigger', 'name', 'contact']);
  });

  it('drops a step that only one outcome of a Condition reaches', () => {
    const skippable = graph(
      [
        node('trigger', 'manual-trigger'),
        node('check', 'condition'),
        node('a'),
        node('merge', 'merge'),
      ],
      [
        edge('trigger', 'check'),
        edge('check', 'a', 'true'),
        edge('a', 'merge'),
        edge('trigger', 'merge'),
      ],
    );
    expect(alwaysRunBefore(skippable, 'merge')).toEqual(['trigger', 'check']);
  });

  it('handles nested Conditions', () => {
    const nested = graph(
      [
        node('trigger', 'manual-trigger'),
        node('c1', 'condition'),
        node('c2', 'condition'),
        node('x'),
        node('y'),
        node('z'),
        node('m', 'merge'),
      ],
      [
        edge('trigger', 'c1'),
        edge('c1', 'c2', 'true'),
        edge('c1', 'x', 'false'),
        edge('c2', 'y', 'true'),
        edge('c2', 'z', 'false'),
        edge('y', 'm'),
        edge('z', 'm'),
        edge('x', 'm'),
      ],
    );
    expect(alwaysRunBefore(nested, 'm')).toEqual(['trigger', 'c1']);
    expect(alwaysRunBefore(nested, 'y')).toEqual(['trigger', 'c1', 'c2']);
  });

  it('falls back to the nodes on every path above the combination limit', () => {
    expect(alwaysRunBefore(diamond, 'b', 0)).toEqual(['trigger', 'check', 'merge']);
    // Stricter than the exact answer: `name` and `contact` are parallel, not on every path.
    expect(alwaysRunBefore(fanOutJoin, 'join', 0)).toEqual(['trigger', 'merge']);
  });

  it('returns nothing for an unknown node or one nothing reaches', () => {
    expect(alwaysRunBefore(diamond, 'ghost')).toEqual([]);
    const loop = graph([node('a'), node('b')], [edge('a', 'b'), edge('b', 'a')]);
    expect(alwaysRunBefore(loop, 'b')).toEqual([]);
  });
});
