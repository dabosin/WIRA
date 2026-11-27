import { describe, expect, it } from 'vitest';
import { canConnect } from './connection-rules';
import { doc, edge, node } from './test-fixtures';

const trigger = node('trigger', 'manual-trigger');
const condition = node('condition', 'condition');
const delay = node('delay', 'delay');
const other = node('other', 'delay');
const merge = node('merge', 'merge');

describe('canConnect', () => {
  it('connects the trigger to a delay', () => {
    expect(canConnect(doc([trigger, delay]), { source: 'trigger', target: 'delay' })).toBe(true);
  });

  it('rejects a self-loop', () => {
    expect(canConnect(doc([delay]), { source: 'delay', target: 'delay' })).toBe(false);
  });

  it('rejects an edge into the trigger', () => {
    expect(canConnect(doc([trigger, delay]), { source: 'delay', target: 'trigger' })).toBe(false);
  });

  it('rejects a missing node', () => {
    expect(canConnect(doc([trigger]), { source: 'trigger', target: 'missing' })).toBe(false);
  });

  it('rejects a handle the source does not have', () => {
    expect(
      canConnect(doc([trigger, delay]), {
        source: 'trigger',
        sourceHandle: 'true',
        target: 'delay',
      }),
    ).toBe(false);
    expect(canConnect(doc([condition, delay]), { source: 'condition', target: 'delay' })).toBe(
      false,
    );
  });

  it('allows one edge per output', () => {
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'trigger', target: 'other' })).toBe(false);
  });

  it('treats the two condition outputs separately', () => {
    const document = doc([condition, delay, other], [edge('condition', 'delay', 'true')]);
    expect(
      canConnect(document, { source: 'condition', sourceHandle: 'false', target: 'other' }),
    ).toBe(true);
    expect(
      canConnect(document, { source: 'condition', sourceHandle: 'true', target: 'other' }),
    ).toBe(false);
  });

  it('allows one incoming edge, except on merge', () => {
    const intoDelay = doc(
      [trigger, condition, delay],
      [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
    );
    expect(
      canConnect(intoDelay, { source: 'condition', sourceHandle: 'false', target: 'delay' }),
    ).toBe(false);

    const intoMerge = doc(
      [trigger, condition, merge],
      [edge('trigger', 'condition'), edge('condition', 'merge', 'true')],
    );
    expect(
      canConnect(intoMerge, { source: 'condition', sourceHandle: 'false', target: 'merge' }),
    ).toBe(true);
  });

  it('rejects a cycle', () => {
    const document = doc([delay, other], [edge('delay', 'other')]);
    expect(canConnect(document, { source: 'other', target: 'delay' })).toBe(false);
  });

  it('ignores the edge being reconnected', () => {
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'trigger', target: 'other' }, 'trigger->delay')).toBe(
      true,
    );
  });

  it('rejects a missing source node', () => {
    expect(canConnect(doc([delay]), { source: 'missing', target: 'delay' })).toBe(false);
  });

  it('rejects a three-node cycle', () => {
    const c = node('c', 'delay');
    const a = node('a', 'delay');
    const b = node('b', 'delay');
    const document = doc([a, b, c], [edge('a', 'b'), edge('b', 'c')]);
    expect(canConnect(document, { source: 'c', target: 'a' })).toBe(false);
  });

  it('rejects a cycle through a merge when only the cycle rule applies', () => {
    // merge accepts many incoming edges and 'other' has a free output, so only the cycle rejects it.
    const document = doc([merge, delay, other], [edge('merge', 'delay'), edge('delay', 'other')]);
    expect(canConnect(document, { source: 'other', target: 'merge' })).toBe(false);
  });

  it('allows reconnecting an edge to the same target', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'trigger', target: 'delay' }, 'trigger->delay')).toBe(
      true,
    );
  });

  it('frees the target single incoming slot when its edge is ignored', () => {
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    expect(canConnect(document, { source: 'other', target: 'delay' })).toBe(false);
    expect(canConnect(document, { source: 'other', target: 'delay' }, 'trigger->delay')).toBe(true);
  });
});
