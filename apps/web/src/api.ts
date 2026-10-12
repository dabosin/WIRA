import type { z } from 'zod';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function send(method: HttpMethod, path: string, body: unknown): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // keeps the raw text
    }
    throw new ApiError(
      response.status,
      parsed,
      `${method} ${path} failed with status ${response.status}`,
    );
  }
  return response;
}

export async function requestJson<T extends z.ZodType>(
  method: HttpMethod,
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.infer<T>> {
  const response = await send(method, path, body);
  return schema.parse(await response.json());
}

export async function requestVoid(method: HttpMethod, path: string, body?: unknown): Promise<void> {
  await send(method, path, body);
}

export function fetchJson<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  return requestJson('GET', path, schema);
}
