import { z } from 'zod';
import type { NodeDefinition } from './definition';

export const MergeParameters = z.object({}).strict();
export const MergeOutput = z.object({}).strict();

export const mergeDefinition: NodeDefinition = {
  type: 'merge',
  version: 1,
  kind: 'action',
  displayName: 'Merge',
  description: 'Join several branches into one path',
  incoming: 'many',
  outgoing: [null],
  parameters: MergeParameters,
  output: MergeOutput,
};
