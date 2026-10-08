import { z } from 'zod';

const ApiConfigSchema = z.object({
  DATABASE_URL: z.url(),
  API_HOST: z
    .enum(['127.0.0.1', 'localhost'], {
      error: 'must be 127.0.0.1 or localhost until auth exists (ADR-014)',
    })
    .default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOCAL_USER_ID: z.uuid(),
  LOCAL_WORKSPACE_ID: z.uuid(),
  HATCHET_CLIENT_TOKEN: z.string().min(1),
  HATCHET_CLIENT_TLS_STRATEGY: z.enum(['tls', 'mtls', 'none']).default('tls'),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export function loadApiConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const result = ApiConfigSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API config: ${issues}`);
  }
  return result.data;
}
