import { describe, expect, it } from 'vitest';
import { Principal } from './principal';

const valid = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
  roles: ['owner'],
};

describe('Principal', () => {
  it('accepts a user, a workspace and at least one role', () => {
    expect(Principal.parse(valid)).toEqual(valid);
  });

  it('rejects a workspace id that is not a uuid', () => {
    expect(Principal.safeParse({ ...valid, workspaceId: 'local' }).success).toBe(false);
  });

  it('rejects an empty role list', () => {
    expect(Principal.safeParse({ ...valid, roles: [] }).success).toBe(false);
  });
});
