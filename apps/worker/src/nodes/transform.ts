import { TransformParameters } from '@wira/contracts';
import { PermanentNodeError, readJsonPointer } from '@wira/core';
import type { JsonObject } from '@wira/contracts';
import type { NodeImplementation } from './types';

export const transform: NodeImplementation = async (parameters, inputs) => {
  const { fields } = TransformParameters.parse(parameters);
  const output: JsonObject = {};

  for (const [key, pointer] of Object.entries(fields)) {
    const value = readJsonPointer(inputs, pointer);
    if (value === undefined) {
      throw new PermanentNodeError(`pointer ${pointer} resolved to nothing`);
    }
    output[key] = value as JsonObject[string];
  }

  return { output, handle: null };
};
