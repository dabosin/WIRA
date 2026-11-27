import type { NodeImplementation } from './types';

export const manualTrigger: NodeImplementation = async (_parameters, _inputs, ctx) => ({
  output: ctx.triggerPayload,
  handle: null,
});
