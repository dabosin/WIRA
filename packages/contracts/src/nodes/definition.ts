import type { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}
