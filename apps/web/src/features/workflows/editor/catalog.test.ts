import { describe, expect, it } from 'vitest';
import { getNodePresentation, PALETTE_NODE_TYPES } from './catalog';

describe('getNodePresentation', () => {
  it('describes the known node types', () => {
    expect(getNodePresentation('condition').label).toBe('Condition');
    expect(getNodePresentation('manual-trigger').label).toBe('Manual trigger');
    for (const type of PALETTE_NODE_TYPES) {
      expect(getNodePresentation(type).description).not.toBe('Unknown node type');
    }
  });

  it.each(['constructor', '__proto__', 'toString', 'does-not-exist'])(
    'falls back for the unknown type %s',
    (type) => {
      const presentation = getNodePresentation(type);
      expect(presentation.label).toBe(type);
      expect(presentation.description).toBe('Unknown node type');
    },
  );
});
