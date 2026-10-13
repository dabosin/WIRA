import type { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';
export type Incoming = 'none' | 'one' | 'many';
/** `null` is a node's single unnamed output; strings are named outputs such as `'true'`. */
export type OutputHandle = string | null;

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  incoming: Incoming;
  outgoing: readonly OutputHandle[];
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}
