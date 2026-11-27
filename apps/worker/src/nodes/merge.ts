import { isRecord } from '@wira/core';
import type { JsonObject } from '@wira/contracts';
import type { NodeImplementation } from './types';

/** Passes on the output of the step that ended the branch that ran. Parallel branches pass on nothing. */
export const merge: NodeImplementation = async (_parameters, inputs, ctx) => {
  const [only, ...rest] = ctx.carried;
  const value = only !== undefined && rest.length === 0 ? inputs[only] : undefined;
  return { output: isRecord(value) ? (value as JsonObject) : {}, handle: null };
};
