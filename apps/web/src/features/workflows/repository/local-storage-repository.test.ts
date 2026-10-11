import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import {
  WORKFLOWS_STORAGE_KEY,
  createLocalStorageWorkflowRepository,
} from './local-storage-repository';

afterEach(() => {
  vi.restoreAllMocks();
});

function clock(...isoTimes: string[]) {
  let index = 0;
  return () => new Date(isoTimes[Math.min(index++, isoTimes.length - 1)] ?? 0);
}

describe('createLocalStorageWorkflowRepository', () => {
  it('creates a workflow with one manual trigger', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z'),
    );

    const created = await repository.create('  Lead pipeline  ');

    expect(created.name).toBe('Lead pipeline');
    expect(created.createdAt).toBe('2026-10-11T10:00:00.000Z');
    expect(created.graph.nodes).toHaveLength(1);
    const [trigger] = created.graph.nodes;
    expect(trigger?.type).toBe('manual-trigger');
    expect(trigger?.id).toMatch(/^manual-trigger-/);
    expect(created.positions).toEqual({ [trigger?.id ?? '']: { x: 0, y: 0 } });
    expect(await repository.get(created.id)).toEqual(created);
  });

  it('lists workflows, most recently updated first', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z', '2026-10-11T11:00:00.000Z', '2026-10-11T12:00:00.000Z'),
    );
    const first = await repository.create('First');
    const second = await repository.create('Second');
    await repository.save({ id: first.id, graph: first.graph, positions: first.positions });

    expect((await repository.list()).map((workflow) => workflow.name)).toEqual(['First', 'Second']);
    expect((await repository.get(second.id))?.updatedAt).toBe('2026-10-11T11:00:00.000Z');
  });

  it('saves the graph and positions and bumps updatedAt', async () => {
    const repository = createLocalStorageWorkflowRepository(
      memoryStorage(),
      clock('2026-10-11T10:00:00.000Z', '2026-10-11T10:05:00.000Z'),
    );
    const created = await repository.create('Lead pipeline');
    const graph = { ...created.graph, nodes: [] };

    const saved = await repository.save({ id: created.id, graph, positions: {} });

    expect(saved.graph.nodes).toEqual([]);
    expect(saved.updatedAt).toBe('2026-10-11T10:05:00.000Z');
    expect(await repository.get(created.id)).toEqual(saved);
  });

  it('rejects saving an unknown workflow', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const graph = { formatVersion: 1 as const, nodes: [], edges: [] };
    await expect(repository.save({ id: 'missing', graph, positions: {} })).rejects.toThrow(
      'Workflow missing not found',
    );
  });

  it('skips a corrupt entry and keeps it in storage', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    storage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify([{ id: 'broken' }]));
    const repository = createLocalStorageWorkflowRepository(storage);

    expect(await repository.list()).toEqual([]);
    await repository.create('Fresh');

    expect(await repository.list()).toHaveLength(1);
    expect(JSON.parse(storage.getItem(WORKFLOWS_STORAGE_KEY) ?? '[]')).toHaveLength(2);
    expect(warn).toHaveBeenCalled();
  });

  it('treats unreadable JSON as empty', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = memoryStorage();
    storage.setItem(WORKFLOWS_STORAGE_KEY, '{not json');
    expect(await createLocalStorageWorkflowRepository(storage).list()).toEqual([]);
  });
});
