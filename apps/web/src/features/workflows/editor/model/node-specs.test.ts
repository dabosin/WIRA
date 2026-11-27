import { describe, expect, it } from 'vitest';
import { canConnect } from './connection-rules';
import { findDefinition, getNodeSpec, latestDefinition, nodeLabel } from './node-specs';
import { openOutputs } from './outputs';
import { doc, node } from './test-fixtures';

describe('getNodeSpec', () => {
  it('maps the connections of each definition', () => {
    expect(getNodeSpec('manual-trigger', 1)).toEqual({
      inputs: 0,
      acceptsManyIncoming: false,
      outputs: [null],
      deletable: false,
    });
    expect(getNodeSpec('condition', 1)).toEqual({
      inputs: 1,
      acceptsManyIncoming: false,
      outputs: ['true', 'false'],
      deletable: true,
    });
    expect(getNodeSpec('merge')).toEqual({
      inputs: 1,
      acceptsManyIncoming: true,
      outputs: [null],
      deletable: true,
    });
  });

  it('treats an unknown version as an unknown node', () => {
    expect(getNodeSpec('delay', 99)).toEqual({
      inputs: 1,
      acceptsManyIncoming: false,
      outputs: [null],
      deletable: true,
    });
  });

  it.each(['constructor', 'toString', 'valueOf', '__proto__'])(
    'treats the type %s as unknown, not as an inherited member',
    (type) => {
      expect(getNodeSpec(type)).toEqual({
        inputs: 1,
        acceptsManyIncoming: false,
        outputs: [null],
        deletable: true,
      });
    },
  );

  it('does not throw for a node whose type is an Object.prototype name', () => {
    const document = doc([node('trigger', 'manual-trigger'), node('odd', 'constructor')]);
    expect(openOutputs(document)).toEqual([{ sourceId: 'trigger' }, { sourceId: 'odd' }]);
    expect(canConnect(document, { source: 'trigger', target: 'odd' })).toBe(true);
  });
});

describe('definitions', () => {
  it('finds a definition by type and version', () => {
    expect(findDefinition('delay', 1)?.displayName).toBe('Delay');
    expect(findDefinition('delay', 2)).toBeUndefined();
    expect(latestDefinition('delay')?.version).toBe(1);
    expect(latestDefinition('constructor')).toBeUndefined();
  });

  it('labels a node by name, then by type', () => {
    expect(nodeLabel({ ...node('a', 'delay'), name: 'Wait a bit' })).toBe('Wait a bit');
    expect(nodeLabel(node('a', 'delay'))).toBe('Delay');
    expect(nodeLabel(node('a', 'mystery'))).toBe('mystery');
  });
});
