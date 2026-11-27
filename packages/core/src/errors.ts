import type { GraphIssue } from '@wira/contracts';

export abstract class DomainError extends Error {
  abstract readonly code: string;
}

export class NotFoundError extends DomainError {
  override readonly code = 'not_found';

  constructor(
    readonly resource: string,
    readonly id: string,
  ) {
    super(`${resource} ${id} not found`);
    this.name = 'NotFoundError';
  }
}

export class InvalidGraphError extends DomainError {
  override readonly code = 'invalid_graph';

  constructor(readonly issues: GraphIssue[]) {
    super('Workflow graph is invalid');
    this.name = 'InvalidGraphError';
  }
}

export class PermanentNodeError extends DomainError {
  override readonly code = 'permanent_node_error';

  constructor(message: string) {
    super(message);
    this.name = 'PermanentNodeError';
  }
}

export class RetryableNodeError extends DomainError {
  override readonly code = 'retryable_node_error';

  constructor(message: string) {
    super(message);
    this.name = 'RetryableNodeError';
  }
}

export class LaunchError extends DomainError {
  override readonly code = 'launch_failed';

  constructor() {
    super('Failed to launch the run');
    this.name = 'LaunchError';
  }
}

export class ConflictError extends DomainError {
  override readonly code = 'conflict';

  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class InvalidInputError extends DomainError {
  override readonly code = 'invalid_input';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidInputError';
  }
}
