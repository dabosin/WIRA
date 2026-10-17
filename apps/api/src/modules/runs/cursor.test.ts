import { InvalidInputError } from '@wira/core';
import { describe, expect, it } from 'vitest';
import { decodeRunCursor, encodeRunCursor } from './cursor';

const cursor = {
  createdAt: new Date('2026-10-17T10:00:00.123Z'),
  id: '00000000-0000-4000-8000-000000000001',
};

describe('run cursor', () => {
  it('round-trips', () => {
    expect(decodeRunCursor(encodeRunCursor(cursor))).toEqual(cursor);
  });

  it.each([
    '',
    'not base64!',
    Buffer.from('{}').toString('base64url'),
    Buffer.from('nope').toString('base64url'),
  ])('rejects %j', (text) => {
    expect(() => decodeRunCursor(text)).toThrow(InvalidInputError);
  });
});
