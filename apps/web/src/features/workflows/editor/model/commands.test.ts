import { describe, expect, it } from 'vitest';
import { applyCommand, type EditorCommand } from './commands';
import { doc, edge, node } from './test-fixtures';
import type { EditorDocument } from './types';

function run(document: EditorDocument, command: EditorCommand) {
  let next = 0;
  return applyCommand(document, command, () => `id-${++next}`);
}

const trigger = node('trigger', 'manual-trigger');
const condition = node('condition', 'condition');
const delay = node('delay', 'delay');
const origin = { x: 0, y: 0 };

describe('applyCommand addNode', () => {
  it('adds a free node right of the existing ones', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'delay',
    });
    expect(result.graph.nodes.at(-1)).toEqual({
      id: 'delay-id-1',
      type: 'delay',
      typeVersion: 1,
      parameters: { unit: 'seconds' },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 324, y: 0 });
    expect(result.graph.edges).toEqual([]);
  });

  it('snaps an explicit position', () => {
    const result = run(doc([trigger]), {
      type: 'addNode',
      nodeType: 'delay',
      position: { x: 101, y: -5 },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 96, y: 0 });
  });

  it('auto-connects when exactly one output is open', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'delay',
      autoConnect: true,
    });
    expect(result.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'trigger', target: 'delay-id-1' },
    ]);
  });

  it('does not auto-connect when several outputs are open', () => {
    const result = run(doc([condition]), { type: 'addNode', nodeType: 'delay', autoConnect: true });
    expect(result.graph.nodes).toHaveLength(2);
    expect(result.graph.edges).toEqual([]);
  });

  it('attaches to a branch below its source', () => {
    const result = run(doc([condition], [], { condition: origin }), {
      type: 'addNode',
      nodeType: 'delay',
      attachTo: { sourceId: 'condition', sourceHandle: 'false' },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 324, y: 60 });
    expect(result.graph.edges).toEqual([
      { id: 'edge-id-2', source: 'condition', sourceHandle: 'false', target: 'delay-id-1' },
    ]);
  });

  it('rejects a second trigger and a used output', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(run(document, { type: 'addNode', nodeType: 'manual-trigger' })).toBe(document);
    expect(
      run(document, { type: 'addNode', nodeType: 'delay', attachTo: { sourceId: 'trigger' } }),
    ).toBe(document);
  });

  it('ignores an explicit position when attaching', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'delay',
      position: { x: 1000, y: 1000 },
      attachTo: { sourceId: 'trigger' },
    });
    expect(result.positions['delay-id-1']).toEqual({ x: 324, y: 0 });
  });

  it('rejects attaching to an unknown source', () => {
    const document = doc([trigger]);
    expect(
      run(document, { type: 'addNode', nodeType: 'delay', attachTo: { sourceId: 'missing' } }),
    ).toBe(document);
  });
});

describe('applyCommand edges', () => {
  it('connects and rejects invalid connections', () => {
    const document = doc([trigger, delay]);
    const connection = { source: 'trigger', target: 'delay' };
    expect(run(document, { type: 'connect', connection }).graph.edges).toEqual([
      { id: 'edge-id-1', source: 'trigger', target: 'delay' },
    ]);
    expect(
      run(document, { type: 'connect', connection: { source: 'delay', target: 'trigger' } }),
    ).toBe(document);
  });

  it('reconnects an edge to a new target and keeps its id', () => {
    const other = node('other', 'delay');
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')]);
    const result = run(document, {
      type: 'reconnect',
      edgeId: 'trigger->delay',
      connection: { source: 'trigger', target: 'other' },
    });
    expect(result.graph.edges).toEqual([
      { id: 'trigger->delay', source: 'trigger', target: 'other' },
    ]);
    expect(
      run(document, {
        type: 'reconnect',
        edgeId: 'trigger->delay',
        connection: { source: 'trigger', target: 'trigger' },
      }),
    ).toBe(document);
  });

  it('deletes an edge', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(run(document, { type: 'deleteEdge', edgeId: 'trigger->delay' }).graph.edges).toEqual([]);
    expect(run(document, { type: 'deleteEdge', edgeId: 'missing' })).toBe(document);
  });

  it('returns the same document when a reconnect changes nothing', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    expect(
      run(document, {
        type: 'reconnect',
        edgeId: 'trigger->delay',
        connection: { source: 'trigger', target: 'delay' },
      }),
    ).toBe(document);
  });

  it('reconnects to another output of the same source and keeps the edge id', () => {
    const document = doc([condition, delay], [edge('condition', 'delay', 'true')]);
    const result = run(document, {
      type: 'reconnect',
      edgeId: 'condition:true->delay',
      connection: { source: 'condition', sourceHandle: 'false', target: 'delay' },
    });
    expect(result.graph.edges).toEqual([
      { id: 'condition:true->delay', source: 'condition', sourceHandle: 'false', target: 'delay' },
    ]);
  });

  it('rejects a reconnect of an unknown edge', () => {
    const document = doc([trigger, delay]);
    expect(
      run(document, {
        type: 'reconnect',
        edgeId: 'missing',
        connection: { source: 'trigger', target: 'delay' },
      }),
    ).toBe(document);
  });
});

describe('applyCommand deleteNode', () => {
  it('removes the node, its edges and its position', () => {
    const document = doc([trigger, delay], [edge('trigger', 'delay')]);
    const result = run(document, { type: 'deleteNode', nodeId: 'delay' });
    expect(result.graph.nodes.map((item) => item.id)).toEqual(['trigger']);
    expect(result.graph.edges).toEqual([]);
    expect(result.positions.delay).toBeUndefined();
  });

  it('never deletes the trigger', () => {
    const document = doc([trigger]);
    expect(run(document, { type: 'deleteNode', nodeId: 'trigger' })).toBe(document);
  });

  it('ignores an unknown node', () => {
    const document = doc([trigger]);
    expect(run(document, { type: 'deleteNode', nodeId: 'missing' })).toBe(document);
  });
});

describe('applyCommand moveNode', () => {
  it('snaps the new position and ignores a no-op move', () => {
    const document = doc([delay], [], { delay: origin });
    const result = run(document, { type: 'moveNode', nodeId: 'delay', position: { x: 50, y: 7 } });
    expect(result.positions.delay).toEqual({ x: 48, y: 12 });
    expect(run(document, { type: 'moveNode', nodeId: 'delay', position: { x: 2, y: 1 } })).toBe(
      document,
    );
  });

  it('attaches a dropped node to an open output', () => {
    const document = doc([trigger, delay], [], { trigger: origin, delay: { x: 600, y: 240 } });
    const result = run(document, {
      type: 'moveNode',
      nodeId: 'delay',
      position: { x: 290, y: 10 },
      attachTo: { sourceId: 'trigger' },
    });
    expect(result.positions.delay).toEqual({ x: 324, y: 0 });
    expect(result.graph.edges).toEqual([{ id: 'edge-id-1', source: 'trigger', target: 'delay' }]);
  });

  it('ignores an unknown node', () => {
    const document = doc([trigger]);
    expect(run(document, { type: 'moveNode', nodeId: 'missing', position: { x: 50, y: 50 } })).toBe(
      document,
    );
  });

  it('falls back to a plain move when the attach target is already used', () => {
    const other = node('other', 'delay');
    const document = doc([trigger, delay, other], [edge('trigger', 'delay')], {
      trigger: origin,
      delay: { x: 324, y: 0 },
      other: { x: 600, y: 240 },
    });
    const result = run(document, {
      type: 'moveNode',
      nodeId: 'other',
      position: { x: 290, y: 10 },
      attachTo: { sourceId: 'trigger' },
    });
    expect(result.positions.other).toEqual({ x: 288, y: 12 });
    expect(result.graph.edges).toEqual(document.graph.edges);
  });

  it('falls back to a plain move when attaching a node to itself', () => {
    const document = doc([delay], [], { delay: { x: 600, y: 240 } });
    const result = run(document, {
      type: 'moveNode',
      nodeId: 'delay',
      position: { x: 50, y: 7 },
      attachTo: { sourceId: 'delay' },
    });
    expect(result.positions.delay).toEqual({ x: 48, y: 12 });
    expect(result.graph.edges).toEqual([]);
  });
});

describe('applyCommand immutability', () => {
  const commands: [string, () => EditorDocument, EditorCommand][] = [
    [
      'addNode',
      () => doc([trigger], [], { trigger: origin }),
      { type: 'addNode', nodeType: 'delay', autoConnect: true },
    ],
    [
      'connect',
      () => doc([trigger, delay]),
      { type: 'connect', connection: { source: 'trigger', target: 'delay' } },
    ],
    [
      'deleteNode',
      () => doc([trigger, delay], [edge('trigger', 'delay')]),
      { type: 'deleteNode', nodeId: 'delay' },
    ],
    [
      'moveNode',
      () => doc([trigger, delay], [], { delay: origin }),
      {
        type: 'moveNode',
        nodeId: 'delay',
        position: { x: 50, y: 7 },
        attachTo: { sourceId: 'trigger' },
      },
    ],
  ];

  it.each(commands)('does not mutate the input document on %s', (_name, makeDocument, command) => {
    const document = makeDocument();
    const before = structuredClone(document);
    const result = run(document, command);
    expect(result).not.toBe(document);
    expect(document).toEqual(before);
  });
});

describe('applyCommand addNode parameters', () => {
  it('seeds Condition with its combinator and an empty rule list', () => {
    const result = run(doc([trigger], [], { trigger: origin }), {
      type: 'addNode',
      nodeType: 'condition',
    });
    expect(result.graph.nodes.at(-1)?.parameters).toEqual({ combinator: 'all', rules: [] });
  });

  it('seeds Transform with an empty field map and Merge with nothing', () => {
    const withTransform = run(doc([trigger]), { type: 'addNode', nodeType: 'transform' });
    expect(withTransform.graph.nodes.at(-1)?.parameters).toEqual({ fields: {} });
    const withMerge = run(doc([trigger]), { type: 'addNode', nodeType: 'merge' });
    expect(withMerge.graph.nodes.at(-1)?.parameters).toEqual({});
  });

  it('keeps unknown types at version 1 with no parameters', () => {
    const result = run(doc([trigger]), { type: 'addNode', nodeType: 'mystery' });
    expect(result.graph.nodes.at(-1)).toMatchObject({ typeVersion: 1, parameters: {} });
  });
});

describe('applyCommand updateParameters', () => {
  const document = doc([trigger, delay], [edge('trigger', 'delay')]);

  it('replaces the parameters of one node', () => {
    const result = run(document, {
      type: 'updateParameters',
      nodeId: 'delay',
      parameters: { amount: 2, unit: 'seconds' },
      field: 'amount',
    });
    expect(result.graph.nodes.find((item) => item.id === 'delay')?.parameters).toEqual({
      amount: 2,
      unit: 'seconds',
    });
    expect(result.positions).toBe(document.positions);
  });

  it('rejects an unknown node and unchanged parameters', () => {
    expect(
      run(document, { type: 'updateParameters', nodeId: 'ghost', parameters: {}, field: 'x' }),
    ).toBe(document);
    expect(
      run(document, { type: 'updateParameters', nodeId: 'delay', parameters: {}, field: 'x' }),
    ).toBe(document);
  });
});

describe('applyCommand renameNode', () => {
  const document = doc([trigger, delay], [edge('trigger', 'delay')]);

  it('trims the name and removes it when empty', () => {
    const named = run(document, { type: 'renameNode', nodeId: 'delay', name: '  Wait  ' });
    expect(named.graph.nodes.find((item) => item.id === 'delay')?.name).toBe('Wait');
    const cleared = run(named, { type: 'renameNode', nodeId: 'delay', name: '   ' });
    expect(cleared.graph.nodes.find((item) => item.id === 'delay')).not.toHaveProperty('name');
  });

  it('rejects an unknown node and a repeated name', () => {
    expect(run(document, { type: 'renameNode', nodeId: 'ghost', name: 'x' })).toBe(document);
    expect(run(document, { type: 'renameNode', nodeId: 'delay', name: '' })).toBe(document);
  });
});
