import { InvalidInputError } from '@wira/core';
import type { RunListCursor } from '@wira/db';
import { z } from 'zod';

const Payload = z.object({ t: z.iso.datetime(), i: z.uuid() });

export function encodeRunCursor(cursor: RunListCursor): string {
  const payload: z.infer<typeof Payload> = { t: cursor.createdAt.toISOString(), i: cursor.id };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

export function decodeRunCursor(text: string): RunListCursor {
  try {
    const payload = Payload.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
    return { createdAt: new Date(payload.t), id: payload.i };
  } catch {
    throw new InvalidInputError('The cursor is not valid');
  }
}
