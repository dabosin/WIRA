import { describe, expect, it } from 'vitest';
import { defaultStep, pickableSteps } from './steps';
import { doc, edge, node } from './test-fixtures';

const diamond = doc(
  [
    node('trigger', 'manual-trigger'),
    node('check', 'condition'),
    node('wait', 'delay'),
    { ...node('a', 'transform'), name: 'Transform A' },
    node('merge', 'merge'),
    node('b', 'transform'),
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

describe('pickableSteps', () => {
  it('lists the steps that always run before the node, left to right, with labels', () => {
    expect(pickableSteps(diamond, 'b')).toEqual([
      { id: 'trigger', label: 'Manual trigger' },
      { id: 'check', label: 'Condition' },
      { id: 'merge', label: 'Merge' },
    ]);
    expect(pickableSteps(diamond, 'trigger')).toEqual([]);
  });
});

describe('defaultStep', () => {
  it('skips utility nodes and starts at the trigger', () => {
    expect(defaultStep(diamond, 'a')).toBe('trigger');
    expect(defaultStep(diamond, 'wait')).toBe('trigger');
  });

  it('takes a Merge as the step', () => {
    expect(defaultStep(diamond, 'b')).toBe('merge');
  });

  it('has no default without a parent', () => {
    expect(defaultStep(diamond, 'trigger')).toBeUndefined();
    expect(defaultStep(doc([node('lone', 'transform')]), 'lone')).toBeUndefined();
  });

  it('walks through a chain of utility nodes', () => {
    const chain = doc(
      [
        node('trigger', 'manual-trigger'),
        node('w1', 'delay'),
        node('w2', 'delay'),
        node('t', 'transform'),
      ],
      [edge('trigger', 'w1'), edge('w1', 'w2'), edge('w2', 't')],
    );
    expect(defaultStep(chain, 't')).toBe('trigger');
  });
});
