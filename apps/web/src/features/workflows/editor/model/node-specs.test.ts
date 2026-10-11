import { describe, expect, it } from 'vitest';
import { canConnect } from './connection-rules';
import { getNodeSpec } from './node-specs';
import { openOutputs } from './outputs';
import { doc, node } from './test-fixtures';

describe('getNodeSpec', () => {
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
