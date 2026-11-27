import { describe, expect, it } from 'vitest';
import { nodeDefinitions } from './registry';

describe('nodeDefinitions', () => {
  it('lists every node type once', () => {
    expect(nodeDefinitions.map((definition) => definition.type)).toEqual([
      'manual-trigger',
      'transform',
      'condition',
      'merge',
      'delay',
    ]);
  });

  it('declares the connections of every node', () => {
    const connections = Object.fromEntries(
      nodeDefinitions.map((definition) => [
        definition.type,
        { incoming: definition.incoming, outgoing: definition.outgoing },
      ]),
    );
    expect(connections).toEqual({
      'manual-trigger': { incoming: 'none', outgoing: [null] },
      transform: { incoming: 'one', outgoing: [null] },
      condition: { incoming: 'one', outgoing: ['true', 'false'] },
      merge: { incoming: 'many', outgoing: [null] },
      delay: { incoming: 'one', outgoing: [null] },
    });
  });

  it('describes every node for the palette', () => {
    for (const definition of nodeDefinitions) {
      expect(definition.description.length).toBeGreaterThan(0);
    }
  });
});
