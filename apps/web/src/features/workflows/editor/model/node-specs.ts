import { manualTriggerDefinition } from '@wira/contracts';

export const TRIGGER_TYPE = manualTriggerDefinition.type;

/** `null` is a node's single unnamed output; strings are named outputs such as `true`. */
export type OutputHandle = string | null;

export interface NodeSpec {
  inputs: 0 | 1;
  acceptsManyIncoming: boolean;
  outputs: readonly OutputHandle[];
  deletable: boolean;
}

const NODE_SPECS: Record<string, NodeSpec> = {
  [TRIGGER_TYPE]: { inputs: 0, acceptsManyIncoming: false, outputs: [null], deletable: false },
  condition: { inputs: 1, acceptsManyIncoming: false, outputs: ['true', 'false'], deletable: true },
  merge: { inputs: 1, acceptsManyIncoming: true, outputs: [null], deletable: true },
  delay: { inputs: 1, acceptsManyIncoming: false, outputs: [null], deletable: true },
};

const UNKNOWN_NODE_SPEC: NodeSpec = {
  inputs: 1,
  acceptsManyIncoming: false,
  outputs: [null],
  deletable: true,
};

export function getNodeSpec(type: string): NodeSpec {
  // Own-property lookup: types such as 'constructor' must not resolve to Object.prototype members.
  const spec = Object.hasOwn(NODE_SPECS, type) ? NODE_SPECS[type] : undefined;
  return spec ?? UNKNOWN_NODE_SPEC;
}
