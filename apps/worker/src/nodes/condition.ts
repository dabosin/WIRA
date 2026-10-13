import { ConditionParameters } from '@wira/contracts';
import { evaluateCondition } from '@wira/core';
import type { NodeImplementation } from './types';

export const condition: NodeImplementation = async (parameters, inputs) => {
  const result = evaluateCondition(ConditionParameters.parse(parameters), inputs);
  return { output: { result }, handle: result ? 'true' : 'false' };
};
