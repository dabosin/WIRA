import type { WorkflowGraph } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { keepKnownPositions } from './layout';

const graph: WorkflowGraph = {
  formatVersion: 1,
  nodes: [{ id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} }],
  edges: [],
};

describe('keepKnownPositions', () => {
  it('drops positions of nodes that are not in the graph', () => {
    const layout = { positions: { trigger: { x: 0, y: 0 }, ghost: { x: 12, y: 12 } } };
    expect(keepKnownPositions(graph, layout)).toEqual({ positions: { trigger: { x: 0, y: 0 } } });
  });

  it('allows nodes without a position', () => {
    expect(keepKnownPositions(graph, { positions: {} })).toEqual({ positions: {} });
  });
});
