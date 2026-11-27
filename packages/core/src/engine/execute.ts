import type {
  JsonObject,
  NodeResult,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
} from '@wira/contracts';

export interface NodeRunContext {
  /** The steps whose output a Merge passes on: one per active branch (see `carriedBy`). */
  carried: string[];
}

export interface GraphCallbacks {
  run(node: WorkflowNode, inputs: JsonObject, context: NodeRunContext): Promise<NodeResult>;
  skip(node: WorkflowNode): Promise<void>;
  /** Nodes that hold nothing a later step should read (Condition, Delay). Default: none. */
  isUtility?(node: WorkflowNode): boolean;
}

export interface GraphRunSuccess {
  status: 'succeeded';
  outputs: Record<string, JsonObject>;
  skippedNodes: string[];
}

export interface GraphRunFailure {
  status: 'failed';
  outputs: Record<string, JsonObject>;
  skippedNodes: string[];
  failedNodes: string[];
}

type Settled = 'succeeded' | 'failed' | 'skipped' | 'blocked';

/** Expects a graph that passed `validateGraph`: one trigger, every node reachable from it. */
export async function executeGraph(
  graph: WorkflowGraph,
  callbacks: GraphCallbacks,
): Promise<GraphRunSuccess | GraphRunFailure> {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, WorkflowEdge[]>();
  for (const node of graph.nodes) incoming.set(node.id, []);
  for (const edge of graph.edges) incoming.get(edge.target)?.push(edge);

  const results = new Map<string, NodeResult>();
  const settled = new Map<string, Promise<Settled>>();

  function isActive(edge: WorkflowEdge): boolean {
    const result = results.get(edge.source);
    return result !== undefined && result.handle === (edge.sourceHandle ?? null);
  }

  function ancestorOutputs(nodeId: string): JsonObject {
    const inputs: JsonObject = {};
    const seen = new Set<string>();
    const stack = (incoming.get(nodeId) ?? []).map((edge) => edge.source);
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const result = results.get(id);
      if (result) inputs[id] = result.output;
      for (const edge of incoming.get(id) ?? []) stack.push(edge.source);
    }
    return inputs;
  }

  /** Walks back from every active edge into `nodeId` to the step whose output the branch ends with. */
  function carriedBy(nodeId: string): string[] {
    const carried: string[] = [];
    for (const edge of incoming.get(nodeId) ?? []) {
      if (!isActive(edge)) continue;
      let current: string | undefined = edge.source;
      const seen = new Set<string>();
      while (current !== undefined && !seen.has(current)) {
        seen.add(current);
        const result = results.get(current);
        const step = nodes.get(current);
        if (!result || !step || result.handle !== null) break;
        if (!callbacks.isUtility?.(step)) {
          if (!carried.includes(current)) carried.push(current);
          break;
        }
        current = (incoming.get(current) ?? []).find(isActive)?.source;
      }
    }
    return carried;
  }

  function settle(nodeId: string): Promise<Settled> {
    const existing = settled.get(nodeId);
    if (existing) return existing;

    const promise = (async (): Promise<Settled> => {
      const node = nodes.get(nodeId);
      if (!node) return 'blocked';
      const edges = incoming.get(nodeId) ?? [];
      const parents = await Promise.all(edges.map((edge) => settle(edge.source)));
      if (parents.some((state) => state === 'failed' || state === 'blocked')) return 'blocked';

      if (edges.length > 0 && !edges.some(isActive)) {
        try {
          await callbacks.skip(node);
          return 'skipped';
        } catch {
          return 'failed';
        }
      }

      try {
        results.set(
          nodeId,
          await callbacks.run(node, ancestorOutputs(nodeId), { carried: carriedBy(nodeId) }),
        );
        return 'succeeded';
      } catch {
        return 'failed';
      }
    })();

    settled.set(nodeId, promise);
    return promise;
  }

  const states = await Promise.all(graph.nodes.map((node) => settle(node.id)));

  const outputs: Record<string, JsonObject> = {};
  const failedNodes: string[] = [];
  const skippedNodes: string[] = [];
  graph.nodes.forEach((node, index) => {
    const result = results.get(node.id);
    if (result) outputs[node.id] = result.output;
    if (states[index] === 'failed') failedNodes.push(node.id);
    if (states[index] === 'skipped') skippedNodes.push(node.id);
  });
  failedNodes.sort();
  skippedNodes.sort();

  if (failedNodes.length > 0) {
    return { status: 'failed', outputs, skippedNodes, failedNodes };
  }
  return { status: 'succeeded', outputs, skippedNodes };
}
