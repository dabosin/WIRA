import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  ErrorResponse,
  IdParams,
  InvalidGraphResponse,
  MAX_TRIGGER_PAYLOAD_BYTES,
  RunEventList,
  RunEventsQuery,
  RunListQuery,
  RunSummaryPage,
  RunView,
  StartRunRequest,
} from '@wira/contracts';
import type { RunService } from './service';

export function runRoutes(service: RunService): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/workflow-versions/:id/runs',
      {
        bodyLimit: MAX_TRIGGER_PAYLOAD_BYTES,
        schema: {
          params: IdParams,
          body: StartRunRequest,
          response: {
            202: RunView,
            404: ErrorResponse,
            413: ErrorResponse,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const run = await service.start(request.principal, request.params.id, request.body);
        return reply.code(202).send(run);
      },
    );

    app.post(
      '/workflows/:id/test-runs',
      {
        bodyLimit: MAX_TRIGGER_PAYLOAD_BYTES,
        schema: {
          params: IdParams,
          body: StartRunRequest,
          response: {
            202: RunView,
            404: ErrorResponse,
            413: ErrorResponse,
            422: InvalidGraphResponse,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const run = await service.startTest(request.principal, request.params.id, request.body);
        return reply.code(202).send(run);
      },
    );

    app.get(
      '/runs/:id',
      { schema: { params: IdParams, response: { 200: RunView, 404: ErrorResponse } } },
      async (request) => service.get(request.principal, request.params.id),
    );

    app.get(
      '/workflows/:id/runs',
      {
        schema: {
          params: IdParams,
          querystring: RunListQuery,
          response: { 200: RunSummaryPage, 400: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request) =>
        service.listForWorkflow(request.principal, request.params.id, request.query),
    );

    app.get(
      '/runs/:id/events',
      {
        schema: {
          params: IdParams,
          querystring: RunEventsQuery,
          response: { 200: RunEventList, 404: ErrorResponse },
        },
      },
      async (request) =>
        service.listEvents(request.principal, request.params.id, request.query.after),
    );
  };
}
