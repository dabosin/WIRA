import { describe, expect, it } from 'vitest';
import { getNodePresentation, paletteEntries } from './catalog';

describe('getNodePresentation', () => {
  it('takes label and description from the definition', () => {
    expect(getNodePresentation('condition')).toMatchObject({
      label: 'Condition',
      description: 'Branch on a true or false check',
    });
    expect(getNodePresentation('manual-trigger').label).toBe('Manual trigger');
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

describe('paletteEntries', () => {
  it('groups every non-trigger definition once', () => {
    expect(
      paletteEntries().map((group) => [group.name, group.entries.map((entry) => entry.type)]),
    ).toEqual([
      ['Flow', ['condition', 'merge', 'delay']],
      ['Data', ['transform']],
    ]);
  });

  it('gives each entry a label and a description', () => {
    for (const group of paletteEntries()) {
      for (const entry of group.entries) {
        expect(entry.label.length).toBeGreaterThan(0);
        expect(entry.description).not.toBe('Unknown node type');
      }
    }
  });
});
