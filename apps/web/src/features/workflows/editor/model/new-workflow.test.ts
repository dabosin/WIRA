import { describe, expect, it } from 'vitest';
import { newWorkflowDocument } from './new-workflow';

describe('newWorkflowDocument', () => {
  it('holds one manual trigger at the origin', () => {
    expect(newWorkflowDocument(() => 'abc')).toEqual({
      graph: {
        formatVersion: 1,
        nodes: [
          { id: 'manual-trigger-abc', type: 'manual-trigger', typeVersion: 1, parameters: {} },
        ],
        edges: [],
      },
      positions: { 'manual-trigger-abc': { x: 0, y: 0 } },
    });
  });
});
