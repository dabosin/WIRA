import { Principal } from '@wira/contracts';

export interface LocalPrincipalInput {
  userId: string;
  workspaceId: string;
}

export function createLocalPrincipal(input: LocalPrincipalInput): Principal {
  return Principal.parse({
    userId: input.userId,
    workspaceId: input.workspaceId,
    roles: ['owner'],
  });
}
