import { z } from 'zod';
import { JsonObject } from '../json';
import type { NodeDefinition } from './definition';

export const MergeParameters = z.object({}).strict();
/** The output of the step that ran on the branch, or `{}` when there is none. */
export const MergeOutput = JsonObject;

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
