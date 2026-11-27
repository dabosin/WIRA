// packages/core/src/engine/always-run.ts
import type { WorkflowEdge, WorkflowGraph } from '@wira/contracts';

/** Above this many outcome combinations the exact answer is replaced by a stricter, cheaper one. */
export const MAX_ASSIGNMENTS = 1024;

/** The outcome of a branching node that matches none of its connected handles. */
const OTHER = '\u0000other';

const handleOf = (edge: WorkflowEdge): string | null => edge.sourceHandle ?? null;

/**
 * The upstream nodes that have run whenever `nodeId` runs, whatever way each Condition goes.
 * Only branching nodes (a node with an outgoing named handle) can skip a step, so every combination
 * of their outcomes is tried. Ids come back in `graph.nodes` order.
 */
export function alwaysRunBefore(
  graph: WorkflowGraph,
  nodeId: string,
  limit: number = MAX_ASSIGNMENTS,
): string[] {
  const outgoing = new Map<string, WorkflowEdge[]>();
  const incoming = new Map<string, WorkflowEdge[]>();
  for (const node of graph.nodes) {
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!incoming.has(edge.source) || !incoming.has(edge.target)) continue;
    outgoing.get(edge.source)?.push(edge);
    incoming.get(edge.target)?.push(edge);
  }
  if (!incoming.has(nodeId)) return [];

  const roots = graph.nodes
    .filter((node) => (incoming.get(node.id) ?? []).length === 0)
    .map((node) => node.id);

  /** Nodes reached from the roots over the edges `active` accepts, never entering `blocked`. */
  function reach(active: (edge: WorkflowEdge) => boolean, blocked?: string): Set<string> {
    const seen = new Set(roots.filter((id) => id !== blocked));
    const queue = [...seen];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      for (const edge of outgoing.get(next) ?? []) {
        if (edge.target === blocked || seen.has(edge.target) || !active(edge)) continue;
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
    return seen;
  }

  if (!reach(() => true).has(nodeId)) return [];

  const ancestors = new Set<string>();
  const stack = (incoming.get(nodeId) ?? []).map((edge) => edge.source);
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (next === nodeId || ancestors.has(next)) continue;
    ancestors.add(next);
    for (const edge of incoming.get(next) ?? []) stack.push(edge.source);
  }
  const inOrder = (ids: Set<string>) =>
    graph.nodes.map((node) => node.id).filter((id) => ids.has(id));

  const branching = inOrder(ancestors).filter((id) =>
    (outgoing.get(id) ?? []).some((edge) => handleOf(edge) !== null),
  );
  const outcomes = branching.map((id) => [
    ...new Set(
      (outgoing.get(id) ?? []).map(handleOf).filter((handle): handle is string => handle !== null),
    ),
    OTHER,
  ]);

  let combinations = 1;
  for (const options of outcomes) {
    combinations *= options.length;
    if (combinations > limit) break;
  }
  if (combinations > limit) {
    // Stricter than the exact answer: the ancestors that lie on every path to the node.
    return inOrder(ancestors).filter((candidate) => !reach(() => true, candidate).has(nodeId));
  }

  const chosen = outcomes.map(() => 0);
  let certain = new Set(ancestors);
  let nodeRan = false;
  for (let step = 0; step < combinations; step += 1) {
    const picked = new Map(
      branching.map((id, index) => [id, outcomes[index]?.[chosen[index] ?? 0] ?? OTHER]),
    );
    const ran = reach((edge) => {
      const outcome = picked.get(edge.source);
      return outcome === undefined || handleOf(edge) === outcome;
    });
    if (ran.has(nodeId)) {
      nodeRan = true;
      certain = new Set([...certain].filter((id) => ran.has(id)));
    }
    for (let index = 0; index < chosen.length; index += 1) {
      chosen[index] = (chosen[index] ?? 0) + 1;
      if ((chosen[index] ?? 0) < (outcomes[index]?.length ?? 1)) break;
      chosen[index] = 0;
    }
  }
  return nodeRan ? inOrder(certain) : [];
}
