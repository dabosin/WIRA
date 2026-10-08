import { describe, expect, it } from 'vitest';
import { readJsonPointer } from './pointer';

const document = { trigger: { firstName: 'Ada', tags: ['a', 'b'] }, 'a/b': { '~': 1 } };

describe('readJsonPointer', () => {
  it('reads a nested value', () => {
    expect(readJsonPointer(document, '/trigger/firstName')).toBe('Ada');
  });

  it('reads an array index', () => {
    expect(readJsonPointer(document, '/trigger/tags/1')).toBe('b');
  });

  it('unescapes ~0 and ~1', () => {
    expect(readJsonPointer({ 'a/b': { '~': 1 } }, '/a~1b/~0')).toBe(1);
  });

  it('returns undefined when a token is missing', () => {
    expect(readJsonPointer(document, '/trigger/phone')).toBeUndefined();
  });

  it('returns undefined for a pointer that does not start with /', () => {
    expect(readJsonPointer(document, 'trigger')).toBeUndefined();
  });

  it('returns the whole document for an empty pointer', () => {
    expect(readJsonPointer(document, '')).toBe(document);
  });

  it('returns undefined for a negative array index token', () => {
    expect(readJsonPointer({ items: ['a'] }, '/items/-1')).toBeUndefined();
  });

  it('returns undefined for a non-canonical array index token', () => {
    expect(readJsonPointer({ items: ['a'] }, '/items/01')).toBeUndefined();
  });

  it('unescapes ~0 after ~1 so ~01 becomes the key ~1', () => {
    expect(readJsonPointer({ '~1': 'ok' }, '/~01')).toBe('ok');
  });

  it('returns undefined for inherited object keys', () => {
    expect(readJsonPointer({}, '/toString')).toBeUndefined();
  });
});
