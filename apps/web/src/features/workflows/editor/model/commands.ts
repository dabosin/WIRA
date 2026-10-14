import type { JsonObject, WorkflowEdge, WorkflowNode } from '@wira/contracts';
import { fieldsOf, initialParameters } from '@wira/core';
import { canConnect } from './connection-rules';
import { snapPosition } from './geometry';
import { TRIGGER_TYPE, getNodeSpec, latestDefinition } from './node-specs';
import { isOpenOutput, openOutputs } from './outputs';
import { attachedPosition, freePosition } from './placement';
import type { AddTarget, ConnectionInput, EditorDocument, XYPosition } from './types';

export type EditorCommand =
  | {
      type: 'addNode';
      nodeType: string;
      position?: XYPosition;
      attachTo?: AddTarget;
      autoConnect?: boolean;
    }
  | { type: 'connect'; connection: ConnectionInput }
  | { type: 'reconnect'; edgeId: string; connection: ConnectionInput }
  | { type: 'deleteEdge'; edgeId: string }
  | { type: 'deleteNode'; nodeId: string }
  | { type: 'moveNode'; nodeId: string; position: XYPosition; attachTo?: AddTarget }
  | { type: 'updateParameters'; nodeId: string; parameters: JsonObject; field: string }
  | { type: 'renameNode'; nodeId: string; name: string };

type CreateId = () => string;

/** Applies one edit. Returns the same object when the command is rejected or changes nothing. */
export function applyCommand(
  document: EditorDocument,
  command: EditorCommand,
  createId: CreateId = () => crypto.randomUUID(),
): EditorDocument {
  switch (command.type) {
    case 'addNode':
      return addNode(document, command, createId);
    case 'connect':
      return connect(document, command.connection, createId);
    case 'reconnect':
      return reconnect(document, command.edgeId, command.connection);
    case 'deleteEdge':
      return deleteEdge(document, command.edgeId);
    case 'deleteNode':
      return deleteNode(document, command.nodeId);
    case 'moveNode':
      return moveNode(document, command, createId);
    case 'updateParameters':
      return updateParameters(document, command);
    case 'renameNode':
      return renameNode(document, command);
  }
}

function addNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'addNode' }>,
  createId: CreateId,
): EditorDocument {
  if (command.nodeType === TRIGGER_TYPE) return document;
  if (command.attachTo && !isOpenOutput(document, command.attachTo)) return document;

  const open = openOutputs(document);
  const target =
    command.attachTo ?? (command.autoConnect && open.length === 1 ? open[0] : undefined);
  const definition = latestDefinition(command.nodeType);
  const node: WorkflowNode = {
    id: `${command.nodeType}-${createId()}`,
    type: command.nodeType,
    typeVersion: definition?.version ?? 1,
    parameters: definition ? initialParameters(fieldsOf(definition)) : {},
  };
  const position = target
    ? attachedPosition(document, target)
    : (command.position ?? freePosition(document));
  const withNode: EditorDocument = {
    graph: { ...document.graph, nodes: [...document.graph.nodes, node] },
    positions: { ...document.positions, [node.id]: snapPosition(position) },
  };
  if (!target) return withNode;

  const connection = {
    source: target.sourceId,
    sourceHandle: target.sourceHandle,
    target: node.id,
  };
  if (!canConnect(withNode, connection)) return document;
  return withEdges(withNode, [...withNode.graph.edges, toEdge(`edge-${createId()}`, connection)]);
}

function connect(
  document: EditorDocument,
  connection: ConnectionInput,
  createId: CreateId,
): EditorDocument {
  if (!canConnect(document, connection)) return document;
  return withEdges(document, [...document.graph.edges, toEdge(`edge-${createId()}`, connection)]);
}

function deleteEdge(document: EditorDocument, edgeId: string): EditorDocument {
  if (!document.graph.edges.some((edge) => edge.id === edgeId)) return document;
  return withEdges(
    document,
    document.graph.edges.filter((edge) => edge.id !== edgeId),
  );
}

function reconnect(
  document: EditorDocument,
  edgeId: string,
  connection: ConnectionInput,
): EditorDocument {
  const current = document.graph.edges.find((edge) => edge.id === edgeId);
  if (!current) return document;
  const replacement = toEdge(edgeId, connection);
  const unchanged =
    current.source === replacement.source &&
    current.target === replacement.target &&
    current.sourceHandle === replacement.sourceHandle;
  if (unchanged || !canConnect(document, connection, edgeId)) return document;
  return withEdges(
    document,
    document.graph.edges.map((edge) => (edge.id === edgeId ? replacement : edge)),
  );
}

function deleteNode(document: EditorDocument, nodeId: string): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === nodeId);
  if (!node || !getNodeSpec(node.type, node.typeVersion).deletable) return document;
  const { [nodeId]: _removed, ...positions } = document.positions;
  return {
    graph: {
      ...document.graph,
      nodes: document.graph.nodes.filter((item) => item.id !== nodeId),
      edges: document.graph.edges.filter(
        (edge) => edge.source !== nodeId && edge.target !== nodeId,
      ),
    },
    positions,
  };
}

function moveNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'moveNode' }>,
  createId: CreateId,
): EditorDocument {
  if (!document.graph.nodes.some((node) => node.id === command.nodeId)) return document;

  const { attachTo } = command;
  if (attachTo) {
    const connection = {
      source: attachTo.sourceId,
      sourceHandle: attachTo.sourceHandle,
      target: command.nodeId,
    };
    if (canConnect(document, connection)) {
      const moved: EditorDocument = {
        ...document,
        positions: {
          ...document.positions,
          [command.nodeId]: snapPosition(attachedPosition(document, attachTo)),
        },
      };
      return withEdges(moved, [...moved.graph.edges, toEdge(`edge-${createId()}`, connection)]);
    }
  }

  const position = snapPosition(command.position);
  // Own-property lookup: a node id such as 'constructor' must not resolve to Object.prototype.
  const current = Object.hasOwn(document.positions, command.nodeId)
    ? document.positions[command.nodeId]
    : undefined;
  if (current && current.x === position.x && current.y === position.y) return document;
  return { ...document, positions: { ...document.positions, [command.nodeId]: position } };
}

function replaceNode(
  document: EditorDocument,
  nodeId: string,
  change: (node: WorkflowNode) => WorkflowNode,
): EditorDocument {
  return {
    ...document,
    graph: {
      ...document.graph,
      nodes: document.graph.nodes.map((item) => (item.id === nodeId ? change(item) : item)),
    },
  };
}

function updateParameters(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'updateParameters' }>,
): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === command.nodeId);
  // Parameters are built by immutable path updates, so equal content has equal key order.
  if (!node || JSON.stringify(node.parameters) === JSON.stringify(command.parameters)) {
    return document;
  }
  return replaceNode(document, command.nodeId, (item) => ({
    ...item,
    parameters: command.parameters,
  }));
}

function renameNode(
  document: EditorDocument,
  command: Extract<EditorCommand, { type: 'renameNode' }>,
): EditorDocument {
  const node = document.graph.nodes.find((item) => item.id === command.nodeId);
  const name = command.name.trim();
  if (!node || (node.name ?? '') === name) return document;
  return replaceNode(document, command.nodeId, ({ name: _previous, ...rest }) =>
    name === '' ? rest : { ...rest, name },
  );
}

function withEdges(document: EditorDocument, edges: WorkflowEdge[]): EditorDocument {
  return { ...document, graph: { ...document.graph, edges } };
}

function toEdge(id: string, connection: ConnectionInput): WorkflowEdge {
  return {
    id,
    source: connection.source,
    target: connection.target,
    ...(connection.sourceHandle ? { sourceHandle: connection.sourceHandle } : {}),
  };
}
