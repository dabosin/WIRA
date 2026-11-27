import { describe, expect, it } from 'vitest';
import { editorIssues } from '../model/issues';
import { doc, edge, node } from '../model/test-fixtures';
import {
  EDGE_MARKER,
  INVALID_EDGE_MARKER_ID,
  buildView,
  movePlaceholders,
  type AddFlowNode,
  type EditorFlowEdge,
  type EditorFlowNode,
} from './build-view';

const document = doc(
  [node('trigger', 'manual-trigger'), node('condition', 'condition'), node('delay', 'delay')],
  [edge('trigger', 'condition'), edge('condition', 'delay', 'true')],
);

describe('buildView', () => {
  it('maps workflow nodes with fixed sizes', () => {
    const view = buildView(document);
    expect(view.nodes.find((item) => item.id === 'condition')).toMatchObject({
      type: 'workflow',
      position: { x: 300, y: 0 },
      data: { nodeType: 'condition' },
      width: 228,
      height: 60,
      deletable: false,
    });
  });

  it('maps workflow edges with branch labels', () => {
    const view = buildView(document);
    expect(view.edges.find((item) => item.id === 'condition:true->delay')).toMatchObject({
      type: 'workflow',
      source: 'condition',
      sourceHandle: 'true',
      target: 'delay',
      data: { branchLabel: 'True' },
      markerEnd: EDGE_MARKER,
      reconnectable: 'target',
    });
  });

  it('adds a placeholder and stub edge for each open output', () => {
    const view = buildView(document);
    const placeholders = view.nodes.filter((item) => item.type === 'addNode');
    expect(placeholders.map((item) => item.id)).toEqual(['add:condition:false', 'add:delay:']);
    expect(placeholders[0]?.position).toEqual({ x: 584, y: 34 });
    expect(view.edges.find((item) => item.id === 'add-edge:condition:false')).toMatchObject({
      type: 'addEdge',
      source: 'condition',
      sourceHandle: 'false',
      target: 'add:condition:false',
      data: { target: { sourceId: 'condition', sourceHandle: 'false' }, branchLabel: 'False' },
    });
  });

  it('keeps measurements and selection from the previous view', () => {
    const first = buildView(document);
    const previous = {
      ...first,
      nodes: first.nodes.map((item): EditorFlowNode =>
        item.id === 'delay'
          ? { ...item, selected: true, measured: { width: 228, height: 60 } }
          : item,
      ),
    };
    expect(buildView(document, previous).nodes.find((item) => item.id === 'delay')).toMatchObject({
      selected: true,
      measured: { width: 228, height: 60 },
    });
  });

  it('keeps edge selection from the previous view', () => {
    const first = buildView(document);
    const previous = {
      ...first,
      edges: first.edges.map((item): EditorFlowEdge =>
        item.id === 'condition:true->delay' ? { ...item, selected: true } : item,
      ),
    };
    const edges = buildView(document, previous).edges;
    expect(edges.find((item) => item.id === 'condition:true->delay')?.selected).toBe(true);
    expect(edges.find((item) => item.id === 'trigger->condition')?.selected).toBe(false);
  });

  it('drops removed nodes, their edges and placeholders, and keeps survivors measured', () => {
    const measured = { width: 228, height: 60 };
    const first = buildView(document);
    const previous = {
      ...first,
      nodes: first.nodes.map((item): EditorFlowNode =>
        item.type === 'workflow' ? { ...item, measured } : item,
      ),
    };
    const smaller = doc(
      [node('trigger', 'manual-trigger'), node('condition', 'condition')],
      [edge('trigger', 'condition')],
    );
    const view = buildView(smaller, previous);

    expect(view.nodes.map((item) => item.id).sort()).toEqual(
      ['add:condition:false', 'add:condition:true', 'condition', 'trigger'].sort(),
    );
    expect(view.edges.map((item) => item.id).sort()).toEqual(
      ['add-edge:condition:false', 'add-edge:condition:true', 'trigger->condition'].sort(),
    );
    for (const id of ['trigger', 'condition']) {
      expect(view.nodes.find((item) => item.id === id)?.measured).toEqual(measured);
    }
    expect(view.nodes.some((item) => item.id === 'delay' || item.id === 'add:delay:')).toBe(false);
    expect(view.edges.some((item) => item.id === 'condition:true->delay')).toBe(false);
  });
});

describe('movePlaceholders', () => {
  it('moves only the placeholders of the dragged node', () => {
    const { nodes } = buildView(document);
    const moved = movePlaceholders(nodes, 'condition', { x: 0, y: 120 });
    const placeholder = (id: string) =>
      moved.find((item): item is AddFlowNode => item.id === id && item.type === 'addNode');
    expect(placeholder('add:condition:false')?.position).toEqual({ x: 284, y: 154 });
    expect(placeholder('add:delay:')?.position).toEqual({ x: 884, y: 22 });
  });

  it('moves both placeholders of a condition and leaves other nodes untouched', () => {
    const twoOutputs = doc(
      [node('trigger', 'manual-trigger'), node('condition', 'condition'), node('delay', 'delay')],
      [edge('trigger', 'condition')],
    );
    const { nodes } = buildView(twoOutputs);
    const moved = movePlaceholders(nodes, 'condition', { x: 48, y: 120 });

    // top-left = source + (228 + 56 + 8 - 8, 60 * fraction - 8)
    const position = (id: string) => moved.find((item) => item.id === id)?.position;
    expect(position('add:condition:true')).toEqual({ x: 48 + 284, y: 120 + 60 * 0.3 - 8 });
    expect(position('add:condition:false')).toEqual({ x: 48 + 284, y: 120 + 60 * 0.7 - 8 });

    const dragged = new Set(['add:condition:true', 'add:condition:false']);
    expect(moved).toHaveLength(nodes.length);
    nodes.forEach((original, index) => {
      if (dragged.has(original.id)) expect(moved[index]).not.toBe(original);
      else expect(moved[index]).toBe(original);
    });
  });
});

describe('buildView issues', () => {
  it('marks nodes with their worst level and count, and edges with issues', () => {
    const document = doc(
      [
        node('trigger', 'manual-trigger'),
        { ...node('wait', 'delay'), parameters: { amount: 0, unit: 'seconds' } },
      ],
      [edge('trigger', 'wait')],
    );
    const view = buildView(document, undefined, editorIssues(document));
    const wait = view.nodes.find((item) => item.id === 'wait');
    expect(wait?.type === 'workflow' && wait.data).toMatchObject({
      issueLevel: 'error',
      issueCount: 1,
    });
    const trigger = view.nodes.find((item) => item.id === 'trigger');
    expect(trigger?.type === 'workflow' && trigger.data).not.toHaveProperty('issueLevel');
  });

  it('draws an edge with an issue as invalid', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('wait', 'delay')],
      [edge('trigger', 'wait', 'true')],
    );
    const view = buildView(document, undefined, editorIssues(document));
    const drawn = view.edges.find((item) => item.type === 'workflow');
    expect(drawn?.type === 'workflow' && drawn.data).toMatchObject({ invalid: true });
    expect(drawn?.markerEnd).toBe(INVALID_EDGE_MARKER_ID);
  });

  it('keeps the default arrowhead on an edge without issues', () => {
    const document = doc(
      [node('trigger', 'manual-trigger'), node('wait', 'delay')],
      [edge('trigger', 'wait')],
    );
    const view = buildView(document, undefined, editorIssues(document));
    const drawn = view.edges.find((item) => item.type === 'workflow');
    expect(drawn?.markerEnd).toEqual(EDGE_MARKER);
  });
});
