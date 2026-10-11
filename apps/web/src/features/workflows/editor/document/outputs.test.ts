import { describe, expect, it } from 'vitest';
import { branchLabel, isOpenOutput, isSameAddTarget, openOutputs } from './outputs';
import { doc, edge, node } from './test-fixtures';

describe('openOutputs', () => {
  it('lists every output without an outgoing edge', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('condition', 'condition'), node('delay', 'delay')],
      [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
    );
    expect(openOutputs(document)).toEqual([
      { sourceId: 'condition', sourceHandle: 'false' },
      { sourceId: 'delay' },
    ]);
  });

  it('lists two open condition outputs in order true, then false', () => {
    expect(openOutputs(doc([node('condition', 'condition')]))).toEqual([
      { sourceId: 'condition', sourceHandle: 'true' },
      { sourceId: 'condition', sourceHandle: 'false' },
    ]);
  });

  it('treats an unknown node type as one input and one output', () => {
    expect(openOutputs(doc([node('name', 'transform')]))).toEqual([{ sourceId: 'name' }]);
  });

  it('checks a single output', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('delay', 'delay')],
      [edge('trigger', 'delay')],
    );
    expect(isOpenOutput(document, { sourceId: 'trigger' })).toBe(false);
    expect(isOpenOutput(document, { sourceId: 'delay' })).toBe(true);
    expect(isOpenOutput(document, { sourceId: 'delay', sourceHandle: 'true' })).toBe(false);
  });
});

describe('isSameAddTarget', () => {
  it('compares node and handle', () => {
    expect(isSameAddTarget({ sourceId: 'a' }, { sourceId: 'a' })).toBe(true);
    expect(isSameAddTarget({ sourceId: 'a', sourceHandle: 'true' }, { sourceId: 'a' })).toBe(false);
  });
});

describe('branchLabel', () => {
  it('labels the condition outputs', () => {
    expect(branchLabel('true')).toBe('True');
    expect(branchLabel('false')).toBe('False');
    expect(branchLabel(null)).toBeUndefined();
  });

  it('ignores names inherited from Object.prototype', () => {
    expect(branchLabel('toString')).toBeUndefined();
    expect(branchLabel('constructor')).toBeUndefined();
  });
});
