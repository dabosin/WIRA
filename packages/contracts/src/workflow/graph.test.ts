import { describe, expect, it } from 'vitest';
import { toJSONSchema } from 'zod';
import { manualTriggerDefinition } from '../nodes/manual-trigger';
import { transformDefinition } from '../nodes/transform';
import { WorkflowGraph } from './graph';

const graph = {
  formatVersion: 1,
  nodes: [
    { id: 'trigger', type: 'manual-trigger', typeVersion: 1, parameters: {} },
    {
      id: 'name',
      type: 'transform',
      typeVersion: 1,
      parameters: { fields: { first: '/trigger/firstName' } },
    },
  ],
  edges: [{ id: 'e1', source: 'trigger', target: 'name' }],
};

describe('WorkflowGraph', () => {
  it('parses a graph and derives JSON Schema from the same object', () => {
    expect(WorkflowGraph.parse(graph)).toEqual(graph);
    expect(toJSONSchema(WorkflowGraph)).toMatchObject({ type: 'object' });
  });

  it('rejects a graph without formatVersion 1', () => {
    expect(WorkflowGraph.safeParse({ ...graph, formatVersion: 2 }).success).toBe(false);
  });

  it('rejects a transform with an empty pointer', () => {
    const fields = { first: '' };
    const parameters = transformDefinition.parameters.safeParse({ fields });
    expect(parameters.success).toBe(false);
  });

  it('rejects manual-trigger parameters', () => {
    expect(manualTriggerDefinition.parameters.safeParse({ extra: true }).success).toBe(false);
  });

  it('parses edges with and without handles', () => {
    const branching = {
      ...graph,
      edges: [{ id: 'e1', source: 'trigger', target: 'name', sourceHandle: 'true' }],
    };
    expect(WorkflowGraph.parse(branching)).toEqual(branching);
    expect(WorkflowGraph.parse(graph).edges[0]).not.toHaveProperty('sourceHandle');
  });

  it('rejects an empty handle', () => {
    const edges = [{ id: 'e1', source: 'trigger', target: 'name', sourceHandle: '' }];
    expect(WorkflowGraph.safeParse({ ...graph, edges }).success).toBe(false);
  });
});
