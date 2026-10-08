import { hasZodFastifySchemaValidationErrors } from '@fastify/type-provider-zod';
import type { ErrorResponse, InvalidGraphResponse } from '@wira/contracts';
import { InvalidGraphError, NotFoundError } from '@wira/core';
import type { FastifyInstance } from 'fastify';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const body: ErrorResponse = {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Request does not match the schema',
      };
      return reply.code(400).send(body);
    }

    if (error instanceof NotFoundError) {
      const body: ErrorResponse = { statusCode: 404, error: 'Not Found', message: error.message };
      return reply.code(404).send(body);
    }

    if (error instanceof InvalidGraphError) {
      const body: InvalidGraphResponse = {
        statusCode: 422,
        error: 'Unprocessable Entity',
        message: error.message,
        issues: error.issues,
      };
      return reply.code(422).send(body);
    }

    request.log.error({ err: error }, 'Unhandled error');
    const body: ErrorResponse = {
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    };
    return reply.code(500).send(body);
  });
}
