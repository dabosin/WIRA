import {
  DelayParameters,
  MAX_DELAY_SECONDS,
  delaySeconds,
  type GraphIssue,
  type NodeDefinition,
  type WorkflowGraph,
} from '@wira/contracts';

export function validateGraph(
  graph: WorkflowGraph,
  definitions: readonly NodeDefinition[],
): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const nodes = new Map<string, WorkflowGraph['nodes'][number]>();

  for (const node of graph.nodes) {
    if (nodes.has(node.id)) {
      issues.push({
        code: 'duplicate_id',
        message: `duplicate node id ${node.id}`,
        nodeId: node.id,
      });
    }
    nodes.set(node.id, node);
  }

  const edgeKey = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.source === edge.target) {
      issues.push({ code: 'cycle', message: `self-loop ${edge.id}`, edgeId: edge.id });
    }
    const key = `${edge.source}:${edge.sourceHandle ?? ''}->${edge.target}`;
    if (edgeKey.has(key)) {
      issues.push({ code: 'duplicate_edge', message: `duplicate edge ${key}`, edgeId: edge.id });
    }
    edgeKey.add(key);
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) {
      issues.push({
        code: 'dangling_edge',
        message: `edge ${edge.id} references a missing node`,
        edgeId: edge.id,
      });
    }
  }

  const triggers = graph.nodes.filter((node) => {
    const definition = findDefinition(definitions, node);
    return definition?.kind === 'trigger';
  });
  if (triggers.length !== 1) {
    issues.push({
      code: 'trigger_count',
      message: `expected exactly one trigger, found ${triggers.length}`,
    });
  }

  for (const node of graph.nodes) {
    const definition = findDefinition(definitions, node);
    if (!definition) {
      issues.push({
        code: 'unknown_node',
        message: `unknown node ${node.type}@${node.typeVersion}`,
        nodeId: node.id,
      });
      continue;
    }
    if (!definition.parameters.safeParse(node.parameters).success) {
      issues.push({
        code: 'invalid_parameters',
        message: `invalid parameters for ${node.id}`,
        nodeId: node.id,
      });
    }
  }

  const incoming = new Map<string, string[]>();
  for (const node of graph.nodes) incoming.set(node.id, []);
  for (const edge of graph.edges) incoming.get(edge.target)?.push(edge.source);

  for (const edge of graph.edges) {
    const source = nodes.get(edge.source);
    const definition = source && findDefinition(definitions, source);
    const handle = edge.sourceHandle ?? null;
    if (definition && !definition.outgoing.includes(handle)) {
      issues.push({
        code: 'invalid_handle',
        message: `${edge.source} has no output ${handle ?? '(default)'}`,
        edgeId: edge.id,
      });
    }
  }

  for (const node of graph.nodes) {
    const definition = findDefinition(definitions, node);
    const count = incoming.get(node.id)?.length ?? 0;
    if (definition?.incoming === 'none' && count > 0) {
      issues.push({
        code: 'trigger_incoming',
        message: `${node.id} takes no input but has an incoming edge`,
        nodeId: node.id,
      });
    }
    if (definition?.incoming === 'one' && count > 1) {
      issues.push({
        code: 'too_many_inputs',
        message: `${node.id} accepts one input but has ${count}`,
        nodeId: node.id,
      });
    }
  }

  const trigger = triggers[0];

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const reachable = new Set<string>();

  function walk(id: string): void {
    if (visiting.has(id)) {
      issues.push({ code: 'cycle', message: `cycle at ${id}`, nodeId: id });
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const edge of graph.edges) {
      if (edge.source === id) walk(edge.target);
    }
    visiting.delete(id);
    visited.add(id);
    reachable.add(id);
  }

  if (trigger) walk(trigger.id);

  const hasCycle = issues.some((issue) => issue.code === 'cycle');
  if (trigger && !hasCycle) {
    const longest = new Map<string, number>();
    const longestFrom = (id: string): number => {
      const known = longest.get(id);
      if (known !== undefined) return known;
      const node = nodes.get(id);
      const parsed = node?.type === 'delay' ? DelayParameters.safeParse(node.parameters) : null;
      const own = parsed?.success ? delaySeconds(parsed.data) : 0;
      let rest = 0;
      for (const edge of graph.edges) {
        if (edge.source === id && nodes.has(edge.target)) {
          rest = Math.max(rest, longestFrom(edge.target));
        }
      }
      longest.set(id, own + rest);
      return own + rest;
    };
    if (longestFrom(trigger.id) > MAX_DELAY_SECONDS) {
      issues.push({
        code: 'delay_too_long',
        message: `delays on one path add up to more than ${MAX_DELAY_SECONDS} seconds`,
      });
    }
  }
  for (const node of graph.nodes) {
    if (trigger && !reachable.has(node.id)) {
      issues.push({ code: 'unreachable', message: `${node.id} is not reachable`, nodeId: node.id });
    }
  }

  return issues;
}

function findDefinition(
  definitions: readonly NodeDefinition[],
  node: WorkflowGraph['nodes'][number],
): NodeDefinition | undefined {
  return definitions.find((item) => item.type === node.type && item.version === node.typeVersion);
}
