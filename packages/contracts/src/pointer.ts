import { z } from 'zod';

/** A JSON Pointer into node inputs, such as `/trigger/email`. The editor shows a node picker for it. */
export const JsonPointer = z.string().startsWith('/').meta({ widget: 'pointer' });
export type JsonPointer = z.infer<typeof JsonPointer>;
