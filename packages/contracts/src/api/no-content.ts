import { z } from 'zod';

/** Response schema for 204 replies, which have no body. */
export const NoContent = z.undefined();
