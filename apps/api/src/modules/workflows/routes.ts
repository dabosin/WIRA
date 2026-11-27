import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  CreateWorkflowInput,
  ErrorResponse,
  IdParams,
  InvalidGraphResponse,
  NoContent,
  PatchLayoutInput,
  PublishedVersionDetail,
  SaveDraftInput,
  WorkflowDetail,
  WorkflowList,
  WorkflowVersionDetail,
  WorkflowVersionList,
} from '@wira/contracts';
import type { WorkflowService } from './service';

export function workflowRoutes(service: WorkflowService): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/workflows',
      {
        schema: {
          body: CreateWorkflowInput,
          response: { 201: WorkflowDetail, 400: ErrorResponse },
        },
      },
      async (request, reply) => {
        const workflow = await service.create(request.principal, request.body);
        return reply.code(201).send(workflow);
      },
    );

    app.get('/workflows', { schema: { response: { 200: WorkflowList } } }, async (request) =>
      service.list(request.principal),
    );

    app.get(
      '/workflows/:id',
      { schema: { params: IdParams, response: { 200: WorkflowDetail, 404: ErrorResponse } } },
      async (request) => service.get(request.principal, request.params.id),
    );

    app.put(
      '/workflows/:id/draft',
      {
        schema: {
          params: IdParams,
          body: SaveDraftInput,
          response: {
            200: WorkflowDetail,
            400: ErrorResponse,
            404: ErrorResponse,
            409: ErrorResponse,
          },
        },
      },
      async (request) => service.saveDraft(request.principal, request.params.id, request.body),
    );

    app.patch(
      '/workflows/:id/layout',
      {
        schema: {
          params: IdParams,
          body: PatchLayoutInput,
          response: { 204: NoContent, 400: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request, reply) => {
        await service.patchLayout(request.principal, request.params.id, request.body);
        return reply.code(204).send();
      },
    );

    app.post(
      '/workflows/:id/versions',
      {
        schema: {
          params: IdParams,
          response: {
            201: PublishedVersionDetail,
            404: ErrorResponse,
            422: InvalidGraphResponse,
          },
        },
      },
      async (request, reply) => {
        const version = await service.publish(request.principal, request.params.id);
        return reply.code(201).send(version);
      },
    );

    app.get(
      '/workflows/:id/versions',
      { schema: { params: IdParams, response: { 200: WorkflowVersionList } } },
      async (request) => service.listVersions(request.principal, request.params.id),
    );

    app.get(
      '/workflow-versions/:id',
      {
        schema: { params: IdParams, response: { 200: WorkflowVersionDetail, 404: ErrorResponse } },
      },
      async (request) => service.getVersion(request.principal, request.params.id),
    );
  };
}
