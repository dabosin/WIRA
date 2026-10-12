import { describe, expect, it } from 'vitest';
import { PatchLayoutInput } from '../api/workflows';
import { WorkflowLayout, emptyLayout } from './layout';

describe('WorkflowLayout', () => {
  it('parses positions keyed by node id', () => {
    const layout = { positions: { trigger: { x: 0, y: 12 } } };
    expect(WorkflowLayout.parse(layout)).toEqual(layout);
  });

  it('accepts the empty layout', () => {
    expect(WorkflowLayout.parse(emptyLayout)).toEqual({ positions: {} });
  });

  it('rejects a position without y', () => {
    expect(WorkflowLayout.safeParse({ positions: { trigger: { x: 1 } } }).success).toBe(false);
  });
});

describe('PatchLayoutInput', () => {
  it('takes a positions map', () => {
    const input = { positions: { delay: { x: 24, y: 0 } } };
    expect(PatchLayoutInput.parse(input)).toEqual(input);
  });
});
