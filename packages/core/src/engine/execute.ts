import type { JsonObject, WorkflowGraph, WorkflowNode } from '@wira/contracts';

export interface NodeSpawn {
  (node: WorkflowNode, inputs: JsonObject): Promise<JsonObject>;
}

export interface GraphRunSuccess {
  status: 'succeeded';
  outputs: Record<string, JsonObject>;
}

export interface GraphRunFailure {
  status: 'failed';
  outputs: Record<string, JsonObject>;
  failedNodes: string[];
}

export async function executeGraph(
  graph: WorkflowGraph,
  spawn: NodeSpawn,
): Promise<GraphRunSuccess | GraphRunFailure> {
  const upstream = new Map<string, string[]>();
  for (const node of graph.nodes) upstream.set(node.id, []);
  for (const edge of graph.edges) upstream.get(edge.target)?.push(edge.source);

  const outputs = new Map<string, JsonObject>();
  const failed = new Set<string>();
  const pending = new Map<string, Promise<void>>();

  function run(nodeId: string): Promise<void> {
    const existing = pending.get(nodeId);
    if (existing) return existing;

    const promise = (async () => {
      const parents = upstream.get(nodeId) ?? [];
      await Promise.all(parents.map(run));
      if (parents.some((id) => failed.has(id) || !outputs.has(id))) return;

      const node = graph.nodes.find((item) => item.id === nodeId);
      if (!node) return;
      const inputs: JsonObject = {};
      for (const id of parents) {
        const output = outputs.get(id);
        if (output) inputs[id] = output;
      }
      try {
        outputs.set(nodeId, await spawn(node, inputs));
      } catch {
        failed.add(nodeId);
      }
    })();

    pending.set(nodeId, promise);
    return promise;
  }

  await Promise.all(graph.nodes.map((node) => run(node.id)));

  const collected: Record<string, JsonObject> = {};
  for (const node of graph.nodes) {
    const output = outputs.get(node.id);
    if (output) collected[node.id] = output;
  }

  if (failed.size > 0) {
    return { status: 'failed', outputs: collected, failedNodes: [...failed].sort() };
  }
  return { status: 'succeeded', outputs: collected };
}
