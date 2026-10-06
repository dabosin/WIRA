import { z } from 'zod';

export const Principal = z.object({
  userId: z.uuid(),
  workspaceId: z.uuid(),
  roles: z.array(z.string().min(1)).min(1),
});
export type Principal = z.infer<typeof Principal>;
