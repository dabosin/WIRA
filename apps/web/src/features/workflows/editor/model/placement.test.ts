import { describe, expect, it } from 'vitest';
import { attachedPosition, findAddTargetAt, freePosition, placeholderCenter } from './placement';
import { doc, node } from './test-fixtures';

const origin = { x: 0, y: 0 };

describe('attachedPosition', () => {
  it('puts the new node one column to the right', () => {
    const document = doc([node('trigger', 'manual-trigger')], [], { trigger: origin });
    expect(attachedPosition(document, { sourceId: 'trigger' })).toEqual({ x: 324, y: 0 });
  });

  it('offsets condition branches up and down', () => {
    const document = doc([node('condition', 'condition')], [], { condition: origin });
    expect(attachedPosition(document, { sourceId: 'condition', sourceHandle: 'true' })).toEqual({
      x: 324,
      y: -60,
    });
    expect(attachedPosition(document, { sourceId: 'condition', sourceHandle: 'false' })).toEqual({
      x: 324,
      y: 60,
    });
  });

  it('treats a handle named like an Object.prototype member as a plain output', () => {
    const document = doc([node('a', 'delay')], [], { a: origin });
    expect(attachedPosition(document, { sourceId: 'a', sourceHandle: 'toString' })).toEqual({
      x: 324,
      y: 0,
    });
  });
});

describe('freePosition', () => {
  it('starts at the origin on an empty canvas', () => {
    expect(freePosition(doc([]))).toEqual(origin);
  });

  it('returns a fresh object on every call', () => {
    const first = freePosition(doc([]));
    first.x = 999;
    first.y = 999;
    expect(freePosition(doc([]))).toEqual({ x: 0, y: 0 });
  });

  it('goes right of the rightmost node, level with the top', () => {
    const document = doc([node('a', 'delay'), node('b', 'delay')], [], {
      a: { x: 0, y: 48 },
      b: { x: 336, y: 120 },
    });
    expect(freePosition(document)).toEqual({ x: 660, y: 48 });
  });
});

describe('placeholderCenter', () => {
  it('sits past the end of the stub edge at the handle height', () => {
    expect(placeholderCenter(origin, null)).toEqual({ x: 292, y: 30 });
    expect(placeholderCenter(origin, 'true')).toEqual({ x: 292, y: 18 });
  });
});

describe('findAddTargetAt', () => {
  const trigger = doc([node('trigger', 'manual-trigger')], [], { trigger: origin });
  const condition = doc([node('condition', 'condition')], [], { condition: origin });

  it('finds the placeholder under the point', () => {
    expect(findAddTargetAt(trigger, { x: 300, y: 36 })).toEqual({ sourceId: 'trigger' });
  });

  it('ignores points out of range and excluded sources', () => {
    expect(findAddTargetAt(trigger, { x: 292, y: 100 })).toBeNull();
    expect(findAddTargetAt(trigger, { x: 292, y: 30 }, 'trigger')).toBeNull();
  });

  it('hits at exactly the radius and misses just beyond it', () => {
    expect(findAddTargetAt(trigger, { x: 332, y: 30 })).toEqual({ sourceId: 'trigger' });
    expect(findAddTargetAt(trigger, { x: 333, y: 30 })).toBeNull();
  });

  it('returns null for an empty document', () => {
    expect(findAddTargetAt(doc([]), { x: 0, y: 0 })).toBeNull();
  });

  it('skips nodes that have no stored position', () => {
    const unpositioned = { ...doc([node('trigger', 'manual-trigger')]), positions: {} };
    expect(findAddTargetAt(unpositioned, { x: 292, y: 30 })).toBeNull();
  });

  it('picks the nearest condition output', () => {
    expect(findAddTargetAt(condition, { x: 292, y: 20 })).toEqual({
      sourceId: 'condition',
      sourceHandle: 'true',
    });
    expect(findAddTargetAt(condition, { x: 292, y: 40 })).toEqual({
      sourceId: 'condition',
      sourceHandle: 'false',
    });
  });
});
