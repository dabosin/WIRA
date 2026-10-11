import { describe, expect, it } from 'vitest';
import { withFallbackPositions } from './fallback-layout';
import { doc, edge, node } from './test-fixtures';

const nodes = [
  node('trigger', 'manual-trigger'),
  node('condition', 'condition'),
  node('delay', 'delay'),
  node('merge', 'merge'),
  node('orphan', 'delay'),
];
const edges = [
  edge('trigger', 'condition'),
  edge('condition', 'delay', 'true'),
  edge('condition', 'merge', 'false'),
];

describe('withFallbackPositions', () => {
  it('lays out columns by depth from the trigger', () => {
    const result = withFallbackPositions({ ...doc(nodes, edges), positions: {} });
    expect(result.positions).toEqual({
      trigger: { x: 0, y: 0 },
      condition: { x: 324, y: 0 },
      delay: { x: 648, y: 0 },
      merge: { x: 648, y: 108 },
      orphan: { x: 972, y: 0 },
    });
  });

  it('keeps stored positions', () => {
    const result = withFallbackPositions({
      ...doc(nodes, edges),
      positions: { trigger: { x: 12, y: 24 } },
    });
    expect(result.positions.trigger).toEqual({ x: 12, y: 24 });
    expect(result.positions.condition).toEqual({ x: 324, y: 0 });
  });

  it('returns the same document when nothing is missing', () => {
    const document = doc(nodes, edges);
    expect(withFallbackPositions(document)).toBe(document);
  });

  it('terminates on a cycle and positions every node', () => {
    const cyclic = [node('trigger', 'manual-trigger'), node('a', 'delay'), node('b', 'delay')];
    const result = withFallbackPositions({
      ...doc(cyclic, [edge('trigger', 'a'), edge('a', 'b'), edge('b', 'a')]),
      positions: {},
    });
    expect(result.positions).toEqual({
      trigger: { x: 0, y: 0 },
      a: { x: 324, y: 0 },
      b: { x: 648, y: 0 },
    });
  });

  it('puts two triggers in column 0 on separate rows', () => {
    const result = withFallbackPositions({
      ...doc([node('t1', 'manual-trigger'), node('t2', 'manual-trigger')]),
      positions: {},
    });
    expect(result.positions).toEqual({ t1: { x: 0, y: 0 }, t2: { x: 0, y: 108 } });
  });

  it('ignores an edge to a node that does not exist', () => {
    const result = withFallbackPositions({
      ...doc([node('trigger', 'manual-trigger'), node('a', 'delay')], [edge('trigger', 'ghost')]),
      positions: {},
    });
    expect(Object.keys(result.positions).sort()).toEqual(['a', 'trigger']);
    expect(result.positions.trigger).toEqual({ x: 0, y: 0 });
  });
});
