import { describe, expect, it } from 'vitest';
import { DomainError, NotFoundError } from './errors';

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
