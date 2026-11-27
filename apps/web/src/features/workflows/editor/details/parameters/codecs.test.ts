import { describe, expect, it } from 'vitest';
import {
  decodePointer,
  encodePointer,
  formatJsonValue,
  jsonTag,
  parseJsonText,
  parseNumberText,
} from './codecs';

describe('pointer codec', () => {
  it('builds /<nodeId>/<path> and drops empty segments', () => {
    expect(encodePointer('trigger-1', 'body/email')).toBe('/trigger-1/body/email');
    expect(encodePointer('trigger-1', '')).toBe('/trigger-1');
    expect(encodePointer('n', 'a//b/')).toBe('/n/a/b');
  });

  it('escapes ~ and / inside segments', () => {
    expect(encodePointer('a/b', 'x~y')).toBe('/a~1b/x~0y');
  });

  it('splits a pointer into node and path', () => {
    expect(decodePointer('/trigger-1/body/email')).toEqual({
      nodeId: 'trigger-1',
      path: 'body/email',
    });
    expect(decodePointer('/a~1b/x~0y')).toEqual({ nodeId: 'a/b', path: 'x~y' });
    expect(decodePointer('/trigger-1')).toEqual({ nodeId: 'trigger-1', path: '' });
  });

  it('treats anything that is not a pointer as empty', () => {
    expect(decodePointer(undefined)).toEqual({ nodeId: '', path: '' });
    expect(decodePointer('nope')).toEqual({ nodeId: '', path: '' });
    expect(decodePointer(3)).toEqual({ nodeId: '', path: '' });
  });
});

describe('pointer codec edge cases', () => {
  it('reads an empty node id from bare or doubled slashes', () => {
    expect(decodePointer('/')).toEqual({ nodeId: '', path: '' });
    expect(decodePointer('//x')).toEqual({ nodeId: '', path: 'x' });
  });

  it('decodes ~1 before ~0 so mixed escapes do not double-decode', () => {
    expect(decodePointer('/n/~01')).toEqual({ nodeId: 'n', path: '~1' });
    expect(decodePointer('/n/~10')).toEqual({ nodeId: 'n', path: '/0' });
    expect(decodePointer('/~0~1')).toEqual({ nodeId: '~/', path: '' });
  });

  it('round-trips ~ and / through encode then decode', () => {
    const encoded = encodePointer('a~/b', 'x~y');
    expect(decodePointer(encoded)).toEqual({ nodeId: 'a~/b', path: 'x~y' });
  });

  it('ignores every non-string input', () => {
    for (const value of [null, {}, [], true, 0]) {
      expect(decodePointer(value)).toEqual({ nodeId: '', path: '' });
    }
  });

  it('is lossy for an escaped slash inside a path segment', () => {
    // The path field is typed text split on `/`, so an escaped slash becomes two segments.
    // The form must only re-encode after the user edits the field, never on load.
    const { nodeId, path } = decodePointer('/n/a~1b');
    expect(path).toBe('a/b');
    expect(encodePointer(nodeId, path)).toBe('/n/a/b');
  });
});

describe('parseNumberText', () => {
  it('reads numbers and ignores surrounding spaces', () => {
    expect(parseNumberText(' 12 ', true)).toEqual({ kind: 'ok', value: 12 });
    expect(parseNumberText('1.5', false)).toEqual({ kind: 'ok', value: 1.5 });
  });

  it('accepts exponent, leading or trailing dot, and negative zero', () => {
    expect(parseNumberText('1e3', false)).toEqual({ kind: 'ok', value: 1000 });
    expect(parseNumberText('.5', false)).toEqual({ kind: 'ok', value: 0.5 });
    expect(parseNumberText('5.', false)).toEqual({ kind: 'ok', value: 5 });
    expect(parseNumberText('-0', true)).toEqual({ kind: 'ok', value: -0 });
  });

  it('currently accepts hex text because it uses Number()', () => {
    expect(parseNumberText('0x10', true)).toEqual({ kind: 'ok', value: 16 });
  });

  it('rejects Infinity and NaN', () => {
    expect(parseNumberText('Infinity', false)).toEqual({
      kind: 'invalid',
      message: 'Enter a number',
    });
    expect(parseNumberText('NaN', false)).toEqual({ kind: 'invalid', message: 'Enter a number' });
  });

  it('reports empty text as empty', () => {
    expect(parseNumberText('  ', true)).toEqual({ kind: 'empty' });
  });

  it('rejects text that is not a number, and fractions for integers', () => {
    expect(parseNumberText('abc', true)).toEqual({
      kind: 'invalid',
      message: 'Enter a whole number',
    });
    expect(parseNumberText('1.5', true)).toEqual({
      kind: 'invalid',
      message: 'Enter a whole number',
    });
    expect(parseNumberText('abc', false)).toEqual({ kind: 'invalid', message: 'Enter a number' });
  });
});

describe('JSON value codec', () => {
  it('stores valid JSON parsed and anything else as text', () => {
    expect(parseJsonText('18')).toBe(18);
    expect(parseJsonText('true')).toBe(true);
    expect(parseJsonText('"18"')).toBe('18');
    expect(parseJsonText('null')).toBeNull();
    expect(parseJsonText('[1]')).toEqual([1]);
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText('hello')).toBe('hello');
    expect(parseJsonText('18abc')).toBe('18abc');
  });

  it('ignores spaces around valid JSON', () => {
    expect(parseJsonText(' 18 ')).toBe(18);
  });

  it('treats empty text as unset', () => {
    expect(parseJsonText('')).toBeUndefined();
    expect(parseJsonText('   ')).toBeUndefined();
  });

  it('formats a stored value so that it reads back the same', () => {
    expect(formatJsonValue(undefined)).toBe('');
    expect(formatJsonValue('hello')).toBe('hello');
    expect(formatJsonValue('18')).toBe('"18"');
    expect(formatJsonValue('')).toBe('""');
    expect(formatJsonValue(18)).toBe('18');
    expect(formatJsonValue({ a: 1 })).toBe('{"a":1}');
    for (const value of ['hello', '18', '', 18, true, null, { a: [1] }]) {
      expect(parseJsonText(formatJsonValue(value))).toEqual(value);
    }
  });

  it('names how the text was read', () => {
    expect(jsonTag(undefined)).toBeNull();
    expect(jsonTag(null)).toBe('empty');
    expect(jsonTag('x')).toBe('text');
    expect(jsonTag(1)).toBe('number');
    expect(jsonTag(true)).toBe('true/false');
    expect(jsonTag([])).toBe('list');
    expect(jsonTag({})).toBe('object');
  });
});
