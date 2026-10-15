import { describe, expect, it } from 'vitest';
import { ancestorsOf } from './ancestors';
import { doc, edge, node } from './test-fixtures';

describe('ancestorsOf', () => {
  const document = doc(
    [
      node('trigger', 'manual-trigger'),
      node('check', 'condition'),
      { ...node('left', 'transform'), name: 'Left branch' },
      node('right', 'delay'),
      node('merge', 'merge'),
    ],
    [
      edge('trigger', 'check'),
      edge('check', 'left', 'true'),
      edge('check', 'right', 'false'),
      edge('left', 'merge'),
      edge('right', 'merge'),
    ],
  );

  it('lists every upstream node, left to right, with labels', () => {
    expect(ancestorsOf(document, 'merge')).toEqual([
      { id: 'trigger', label: 'Manual trigger' },
      { id: 'check', label: 'Condition' },
      { id: 'left', label: 'Left branch' },
      { id: 'right', label: 'Delay' },
    ]);
  });

  it('excludes siblings and downstream nodes', () => {
    expect(ancestorsOf(document, 'left').map((item) => item.id)).toEqual(['trigger', 'check']);
    expect(ancestorsOf(document, 'trigger')).toEqual([]);
  });

  it('survives a cycle', () => {
    const loop = doc(
      [node('a', 'transform'), node('b', 'transform')],
      [edge('a', 'b'), edge('b', 'a')],
    );
    expect(ancestorsOf(loop, 'a').map((item) => item.id)).toEqual(['b']);
  });
});
