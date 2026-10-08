import type { NodeImplementation } from './registry';

export const manualTrigger: NodeImplementation = async (_parameters, _inputs, ctx) =>
  ctx.triggerPayload;
