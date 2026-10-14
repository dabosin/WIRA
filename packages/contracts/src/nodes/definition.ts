import { z } from 'zod';
import type { JsonObject } from '../json';

export type NodeKind = 'trigger' | 'action';
export type Incoming = 'none' | 'one' | 'many';
/** `null` is a node's single unnamed output; strings are named outputs such as `'true'`. */
export type OutputHandle = string | null;
export type JsonSchema = Record<string, unknown>;

export interface NodeDefinition {
  type: string;
  version: number;
  kind: NodeKind;
  displayName: string;
  /** One line shown in the palette. */
  description: string;
  incoming: Incoming;
  outgoing: readonly OutputHandle[];
  parameters: z.ZodType<JsonObject>;
  output: z.ZodType<JsonObject>;
}

const parameterSchemas = new WeakMap<NodeDefinition, JsonSchema>();

/** The JSON Schema of a definition's parameters, including `.meta()` hints. Memoized. */
export function parameterJsonSchema(definition: NodeDefinition): JsonSchema {
  let schema = parameterSchemas.get(definition);
  if (!schema) {
    schema = z.toJSONSchema(definition.parameters, {
      io: 'input',
      unrepresentable: 'any',
    }) as JsonSchema;
    parameterSchemas.set(definition, schema);
  }
  return schema;
}
