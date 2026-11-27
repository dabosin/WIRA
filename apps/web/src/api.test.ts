import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, fetchJson, requestJson, requestVoid } from './api';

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

describe('requestJson', () => {
  it('sends a JSON body with its content type', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);

    await requestJson('PUT', '/things', schema, { a: 1 });

    expect(fetchMock).toHaveBeenCalledWith('/api/things', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"a":1}',
    });
  });

  it('sends no content type without a body', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);

    await requestJson('POST', '/things', schema);

    expect(fetchMock).toHaveBeenCalledWith('/api/things', {
      method: 'POST',
      headers: undefined,
      body: undefined,
    });
  });

  it('throws an ApiError carrying the status and the parsed body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ message: 'gone' }, { status: 404 })),
    );

    const error = await requestJson('GET', '/things', schema).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, body: { message: 'gone' } });
  });
});

describe('requestVoid', () => {
  it('resolves on 204', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );

    await expect(requestVoid('PATCH', '/things', {})).resolves.toBeUndefined();
  });
});
