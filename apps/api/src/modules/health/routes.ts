import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { HealthResponse } from '@wira/contracts';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/health', { schema: { response: { 200: HealthResponse } } }, async () => ({
    status: 'ok' as const,
  }));
};
