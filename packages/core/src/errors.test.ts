import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  DomainError,
  InvalidGraphError,
  LaunchError,
  NotFoundError,
  PermanentNodeError,
  RetryableNodeError,
} from './errors';

describe('NotFoundError', () => {
  it('is a DomainError carrying the resource and id', () => {
    const error = new NotFoundError('Workspace', 'abc');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('not_found');
    expect(error.resource).toBe('Workspace');
    expect(error.id).toBe('abc');
    expect(error.message).toBe('Workspace abc not found');
  });
});

describe('engine errors', () => {
  it('carries graph issues', () => {
    const issues = [{ code: 'cycle', message: 'cycle' }];
    const error = new InvalidGraphError(issues);
    expect(error.code).toBe('invalid_graph');
    expect(error.issues).toEqual(issues);
  });

  it('distinguishes permanent and retryable node failures', () => {
    expect(new PermanentNodeError('bad pointer').code).toBe('permanent_node_error');
    expect(new RetryableNodeError('rate limit').code).toBe('retryable_node_error');
    expect(new LaunchError().code).toBe('launch_failed');
  });
});

describe('ConflictError', () => {
  it('is a DomainError with the conflict code', () => {
    const error = new ConflictError('Workflow abc was changed by another save');
    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('conflict');
    expect(error.message).toBe('Workflow abc was changed by another save');
  });
});
