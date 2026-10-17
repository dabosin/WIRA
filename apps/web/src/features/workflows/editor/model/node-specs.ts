import {
  manualTriggerDefinition,
  nodeDefinitions,
  type NodeDefinition,
  type OutputHandle,
  type WorkflowNode,
} from '@wira/contracts';

export const TRIGGER_TYPE = manualTriggerDefinition.type;
export type { OutputHandle };

export interface NodeSpec {
  inputs: 0 | 1;
  acceptsManyIncoming: boolean;
  outputs: readonly OutputHandle[];
  deletable: boolean;
}

const UNKNOWN_NODE_SPEC: NodeSpec = {
  inputs: 1,
  acceptsManyIncoming: false,
  outputs: [null],
  deletable: true,
};

// Array lookups compare strings, so types such as 'constructor' never resolve to Object.prototype members.
export function findDefinition(type: string, typeVersion: number): NodeDefinition | undefined {
  return nodeDefinitions.find((item) => item.type === type && item.version === typeVersion);
}

export function latestDefinition(type: string): NodeDefinition | undefined {
  return nodeDefinitions
    .filter((item) => item.type === type)
    .reduce<NodeDefinition | undefined>(
      (latest, item) => (!latest || item.version > latest.version ? item : latest),
      undefined,
    );
}

export function isUtilityNode(node: WorkflowNode): boolean {
  return findDefinition(node.type, node.typeVersion)?.utility === true;
}

export function nodeLabel(node: WorkflowNode): string {
  return node.name ?? findDefinition(node.type, node.typeVersion)?.displayName ?? node.type;
}

/** Connection rules of a node type. Without a version, the latest definition is used. */
export function getNodeSpec(type: string, typeVersion?: number): NodeSpec {
  const definition =
    typeVersion === undefined ? latestDefinition(type) : findDefinition(type, typeVersion);
  if (!definition) return UNKNOWN_NODE_SPEC;
  return {
    inputs: definition.incoming === 'none' ? 0 : 1,
    acceptsManyIncoming: definition.incoming === 'many',
    outputs: definition.outgoing,
    deletable: definition.kind !== 'trigger',
  };
}
