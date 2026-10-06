import { describe, expect, it } from 'vitest';
import { createLocalPrincipal } from './local-principal';

const userId = '00000000-0000-4000-8000-000000000001';
const workspaceId = '00000000-0000-4000-8000-000000000002';

describe('createLocalPrincipal', () => {
  it('builds the local owner for one workspace', () => {
    expect(createLocalPrincipal({ userId, workspaceId })).toEqual({
      userId,
      workspaceId,
      roles: ['owner'],
    });
  });

  it('rejects ids that are not uuids', () => {
    expect(() => createLocalPrincipal({ userId, workspaceId: 'local' })).toThrow();
  });
});
