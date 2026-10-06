import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { fetchJson } from './api';

const schema = z.object({ status: z.literal('ok') });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchJson', () => {
  it('throws an error that includes the status when the response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 503 })),
    );

    await expect(fetchJson('/health', schema)).rejects.toThrow('status 503');
  });

  it('throws when the body fails the schema', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ status: 'down' })),
    );

    await expect(fetchJson('/health', schema)).rejects.toThrow(z.ZodError);
  });
});
